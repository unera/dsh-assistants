// The plugin's HTTP surface: everything the card will need later, and everything a
// person can already drive by hand with curl today.
//
//   GET  /__as/state    personas, rules, defaults, per-session overrides, memory
//   POST /__as/save     replace personas / rules / defaults
//   POST /__as/memory   delete one memory row, or add one
//   POST /__as/session  manual per-session override
//   GET  /__as/diag     what the plugin thinks about a session and why
//
// No authentication of its own: the routes mount on the host's own origin and are
// reachable where the Web GUI is reachable, exactly like the other plugin routes.

import { resolveAxis } from './rules.mjs';
import { modelCacheStatus } from './embedder.mjs';
import { bucketKeyOf } from './buckets.mjs';
import { parseLegacyKey } from './memory-store.mjs';

const PREFIX = '/__as';

const json = (response, status, body) => {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text)
  });
  response.end(text);
};

async function readJson(request, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('request body is too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') return {};
  return JSON.parse(text);
}

/**
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.resolver
 * @param {object} options.memory helpers from `lib/memory.mjs`
 * @param {object} [options.log]
 */
export function createRoutes({
  store,
  resolver,
  memory,
  log = null,
  clientReports = null,
  bots = null,
  summariser = null,
  services = null,
  fullPrompt = null,
  sessionsOf = null,
  promptFn = null,
  lastRenderOf = () => null,
  sectionStatsOf = () => null,
  memoryStore = null,
  embedder = null,
  embedModel = null,
  embedCacheDir = null
} = {}) {
  // `bots` may be a getter: the directory only exists after the host has mounted its
  // services, which happens after the routes are built.
  const botDirectory = () => (typeof bots === 'function' ? bots() : bots);
  const summariserOf = () => (typeof summariser === 'function' ? summariser() : summariser);

  /**
   * How many messages a session already has, when the host can tell us.
   *
   * `unknown: true` (no sessions service, or no such agent) means "assume nothing
   * happened yet": an empty New Session must keep its editable pickers.
   */
  function sessionInfo(sessionId) {
    const sessions = typeof sessionsOf === 'function' ? sessionsOf() : sessionsOf;
    const agent = typeof sessions?.get === 'function' ? sessions.get(sessionId) : null;
    if (agent === null || agent === undefined) return { hasMessages: false, messages: 0, unknown: true };
    let events = [];
    try {
      events = typeof agent.session?.snapshotEvents === 'function'
        ? agent.session.snapshotEvents()
        : agent.session?.events ?? [];
    } catch {
      events = [];
    }
    const messages = (Array.isArray(events) ? events : []).filter((event) => event?.type === 'user/message').length;
    return { hasMessages: messages > 0, messages, unknown: false };
  }

  /** Why a summary call can or cannot run — the answer support needs, not a guess. */
  function summariserDetail() {
    const active = summariserOf();
    if (active === null || active === undefined) return { created: false, service: false, method: null, route: null };
    const report = typeof active.describe === 'function' ? active.describe() : null;
    return {
      created: true,
      available: typeof active.available === 'function' ? active.available() === true : false,
      service: report?.service ?? null,
      method: report?.method ?? null,
      route: report?.route ?? null,
      using: report?.using ?? null,
      last: typeof active.lastAttempt === 'function' ? active.lastAttempt() : null
    };
  }
  async function stateForCard() {
    const state = store.state;
    // Memory's single source of truth is the SQLite store; the JSON store keeps
    // only personas/rules/defaults/summaries now. Rebuild the panel's legacy shape
    // from SQLite so the card and the model can never diverge again.
    const memoryByPair = memoryStore !== null && memoryStore !== undefined && typeof memoryStore.memoryMap === 'function'
      ? memoryStore.memoryMap()
      : {};
    return {
      ok: true,
      version: state.version,
      assistants: state.assistants,
      users: state.users,
      rules: state.rules,
      defaults: state.defaults,
      sessions: state.sessions,
      memory: memoryByPair,
      summaries: state.summaries ?? {},
      problems: store.problems,
      source: store.source,
      file: store.file,
      // The page needs the bot list to build the transport list and to offer
      // `bot_id` values; without it here the card saw `bots: null` while
      // `/__as/bots` answered fine.
      template: typeof store.template === 'function' ? store.template() : null,
      bots: botDirectory() === null ? { available: false, bots: [], error: 'bots-unavailable' } : await botDirectory().list()
    };
  }

  /**
   * Apply a full `memory` patch from the card against SQLite. Only rows that
   * changed are touched: a row id missing from `next` is forgotten (archived), a
   * new id is saved, and a changed text is updated. Rows are keyed by the legacy
   * `au:`/`ua:` keys, parsed the same way the one-time import parses them.
   */
  function reconcileMemory(previous, next) {
    if (memoryStore === null || memoryStore === undefined) return 0;
    const keys = new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})]);
    let touched = 0;
    for (const key of keys) {
      const parsed = parseLegacyKey(key);
      if (parsed === null) continue;
      const before = new Map((Array.isArray(previous?.[key]) ? previous[key] : []).map((row) => [String(row?.id), String(row?.text ?? '')]));
      const after = Array.isArray(next?.[key]) ? next[key] : [];
      const afterIds = new Set(after.map((row) => String(row?.id)));
      for (const [id, text] of before) {
        if (!afterIds.has(id)) {
          if (memoryStore.forget(Number(id), { userId: parsed.userId, assistantId: parsed.assistantId }).ok === true) touched += 1;
        }
      }
      for (const row of after) {
        const id = String(row?.id ?? '');
        const text = String(row?.text ?? '').trim();
        if (id === '' || text === '') continue;
        const previousText = before.get(id);
        if (previousText === undefined) {
          if (memoryStore.save({ bucket: parsed.bucket, assistantId: parsed.assistantId, userId: parsed.userId, text }).ok === true) touched += 1;
        } else if (previousText !== text) {
          if (memoryStore.update(Number(id), text, { userId: parsed.userId, assistantId: parsed.assistantId }).ok === true) touched += 1;
        }
      }
    }
    return touched;
  }

  /**
   * Read-only embedding status. Never imports transformers and never calls
   * `embedder.init()`: it answers from the filesystem and the SQLite census only,
   * so the card can show "not downloaded" instantly on a cold boot.
   */
  function embeddingStatus() {
    const hasMemoryStore = memoryStore !== null && memoryStore !== undefined;
    const memory = hasMemoryStore && typeof memoryStore.memoryStats === 'function' ? memoryStore.memoryStats() : null;
    if (embedder === null || embedder === undefined || !hasMemoryStore) {
      return { ok: true, enabled: false, state: 'disabled', model: embedModel ?? null, cacheDir: embedCacheDir ?? null, memory };
    }
    const cache = modelCacheStatus(embedCacheDir, embedModel);
    const info = typeof memoryStore.vectorInfo === 'function' ? memoryStore.vectorInfo() : { model: embedModel, dimension: null, indexed: 0, total: 0 };
    const lastRun = typeof memoryStore.lastVectorRun === 'function' ? memoryStore.lastVectorRun() : null;
    const running = lastRun !== null && lastRun.status === 'running';
    let state = 'ready';
    if (running) state = lastRun.kind === 'download' ? 'downloading' : 'indexing';
    else if (cache.status === 'unknown') state = 'unknown';
    else if (!cache.present) state = 'not-downloaded';
    return {
      ok: true,
      enabled: true,
      state,
      model: embedModel,
      cacheDir: embedCacheDir,
      downloaded: cache.present,
      sizeBytes: cache.size,
      dimension: info.dimension ?? null,
      indexed: info.indexed ?? 0,
      total: info.total ?? 0,
      lastRun,
      memory
    };
  }

  async function handler(request, response) {
    const url = String(request.url ?? '/');
    const query = url.indexOf('?') === -1 ? '' : url.slice(url.indexOf('?') + 1);
    const route = url.split('?')[0];
    const method = String(request.method ?? 'GET').toUpperCase();

    try {
      if (route === `${PREFIX}/state` && (method === 'GET' || method === 'HEAD')) {
        return json(response, 200, await stateForCard());
      }

      if (route === `${PREFIX}/diag` && (method === 'GET' || method === 'HEAD')) {
        const params = new URLSearchParams(query);
        const sessionId = params.get('session');
        const payload = {
          ok: true,
          client: clientReports?.last ?? null,
          // The last prompt this plugin rendered: which session key matched, and whether
          // the pair came from a binding, the rules, or nowhere.
          lastRender: lastRenderOf(),
          // Registered once, called N times: a section that never runs is invisible
          // otherwise, and that cost a debugging round.
          section: sectionStatsOf(),
          // What the plugin can see on this host, and what the summariser therefore
          // can or cannot do.
          services: typeof services === 'function' ? services() : null,
          summariser: summariserDetail(),
          template: typeof store.template === 'function' ? store.template() : null,
          // The bot list is what makes `bot_id` pickable and the transport list
          // real: a channel exists in the UI only if a bot of that channel does.
          bots: botDirectory() === null ? { available: false, bots: [], error: 'bots-unavailable' } : await botDirectory().list(),
          store: { file: store.file, source: store.source, problems: store.problems },
          counts: {
            assistants: store.state.assistants.length,
            users: store.state.users.length,
            rules: {
              assistants: store.state.rules.assistants.length,
              users: store.state.rules.users.length
            },
            sessions: Object.keys(store.state.sessions).length,
            memoryKeys: Object.keys(store.state.memory).length
          }
        };
        if (sessionId !== null && sessionId !== '') {
          const resolved = resolver.forSession(sessionId);
          payload.session = {
            id: resolved.sessionId,
            transport: resolved.transport,
            context: resolved.context,
            assistant: resolved.assistant === null ? null : {
              id: resolved.assistant.id,
              name: resolved.assistant.name,
              icon: resolved.assistant.icon ?? ''
            },
            user: resolved.user === null ? null : {
              id: resolved.user.id,
              name: resolved.user.name,
              icon: resolved.user.icon ?? ''
            },
            assistantRule: resolved.assistantAxis,
            userRule: resolved.userAxis
          };
        }
        return json(response, 200, payload);
      }

      if (route === `${PREFIX}/client-report` && method === 'POST') {
        const body = await readJson(request, 64 * 1024);
        const mounted = Array.isArray(body.mounted) ? body.mounted.map(String).slice(0, 20) : [];
        // Kept structured for `/__as/diag` and flattened only for the log line:
        // support reads the journal, the card reads JSON.
        const failed = Array.isArray(body.failed)
          ? body.failed.slice(0, 20).map((entry) => ({
              slot: String(entry?.slot ?? '?'),
              kind: String(entry?.kind ?? 'error'),
              message: String(entry?.message ?? '?'),
              stack: String(entry?.stack ?? '').slice(0, 400)
            }))
          : [];
        const context = Array.isArray(body.context) ? body.context.map(String).slice(0, 40) : [];
        const report = { at: Date.now(), ok: body.ok !== false, mounted, failed, context };
        if (clientReports !== null) clientReports.last = report;
        // One line, because the client's own console is not where support looks.
        log?.info?.(
          `[dsh-assistants] client mounted=${mounted.join(',') || '-'} failed=${
            failed.map((entry) => `${entry.slot}[${entry.kind}]: ${entry.message}`).join(' | ') || '-'
          } context=${context.join(',') || '-'}`
        );
        return json(response, 200, { ok: true, received: report });
      }

      if (route === `${PREFIX}/preview` && (method === 'GET' || method === 'POST')) {
        // Read-only: builds exactly what the prompt section would render for the pair,
        // through the same render function, and writes nothing to the store.
        const params = method === 'POST' ? await readJson(request, 64 * 1024) : Object.fromEntries(new URLSearchParams(query));
        const assistantId = typeof params.assistant === 'string' ? params.assistant : '';
        const userId = typeof params.user === 'string' ? params.user : '';
        const assistant = assistantId === '' ? null : store.state.assistants.find((entry) => entry.id === assistantId) ?? null;
        if (assistantId !== '' && assistant === null) return json(response, 404, { ok: false, error: 'unknown-assistant' });
        const user = userId === '' ? null : store.state.users.find((entry) => entry.id === userId) ?? null;
        if (assistant === null && user === null) return json(response, 404, { ok: false, error: 'unknown-user' });
        // The preview must match what the model actually receives: read the same
        // SQLite rows the prompt section reads, not the legacy JSON memory.
        const aboutUser = memoryStore === null || memoryStore === undefined || userId === ''
          ? []
          : memoryStore.list({ userId, bucket: 'au' }).map((row) => ({ id: row.id, text: row.body }));
        const forUser = memoryStore === null || memoryStore === undefined || assistantId === '' || userId === ''
          ? []
          : memoryStore.list({ userId, assistantId, bucket: 'ua' }).map((row) => ({ id: row.id, text: row.body }));
        const rendered = memory.renderPair({
          assistant,
          user,
          aboutUser,
          forUser,
          limit: typeof store.state.limit === 'number' ? store.state.limit : undefined
        });
        // The whole system prompt as well, when the host lets us assemble it.
        const provider = typeof fullPrompt === 'function' ? fullPrompt() : fullPrompt;
        // Our own render goes along: the host cannot build it without an agent, and
        // without it the card would show a prompt that is missing our personas.
        const whole =
          provider !== null && provider !== undefined && typeof provider.build === 'function'
            ? await provider.build({}, { text: rendered.text, name: 'dsh-assistants:personas', order: 120 })
            : { available: false, error: 'system-prompt-unavailable' };
        return json(response, 200, {
          ok: true,
          text: rendered.text,
          full: whole,
          parts: rendered.parts,
          truncated: rendered.truncated,
          droppedSections: rendered.droppedSections,
          assistant: assistant === null ? null : { id: assistant.id, name: assistant.name },
          user: user === null ? null : { id: user.id, name: user.name }
        });
      }


      if (route === `${PREFIX}/summary` && method === 'POST') {
        return json(response, 410, { ok: false, error: 'summary-disabled' });
      }

      if (route === `${PREFIX}/prompt` && (method === 'GET' || method === 'HEAD')) {
        // What the model would receive for this session, through the very function the
        // section uses — the answer to "why does the assistant not know my name".
        const params = new URLSearchParams(query);
        const sessionId = params.get('session') ?? '';
        if (sessionId === '') return json(response, 400, { ok: false, error: 'session is required' });
        const rendered = promptFn(sessionId, null);
        return json(response, 200, {
          ok: true,
          session: sessionId,
          text: rendered.text,
          chars: rendered.text.length,
          parts: rendered.parts,
          droppedSections: rendered.droppedSections,
          budget: rendered.budget,
          render: lastRenderOf()
        });
      }

      if (route === `${PREFIX}/resolve` && (method === 'GET' || method === 'HEAD')) {
        // First-match-wins lives in the host: the card asks, it does not re-implement
        // the rules. A session that is already bound answers from its own state.
        const params = new URLSearchParams(query);
        const sessionId = params.get('session') ?? '';
        if (sessionId !== '') {
          const stored = store.state.sessions[sessionId] ?? null;
          if (stored !== null && (stored.assistant !== undefined || stored.user !== undefined || stored.none === true || stored.noneAssistant === true || stored.noneUser === true)) {
            const bound = resolver.forSession(sessionId);
            return json(response, 200, {
              ok: true,
              bound: true,
              source: stored.source ?? 'manual',
              transport: bound.transport,
              assistant: bound.assistant === null ? null : bound.assistant.id,
              user: bound.user === null ? null : bound.user.id,
              axes: { assistant: bound.assistantAxis ?? null, user: bound.userAxis ?? null }
            });
          }
          // Not bound yet: answer with what the rules would give, and say so, so the
          // pickers can pre-select and the binding can be created from that answer.
        }
        const pick = (name) => {
          const value = params.get(name);
          return value === null || value === '' ? null : value;
        };
        // An explicit query parameter wins; otherwise the answer comes from the same
        // resolver the prompt uses, so the pickers and the log can never disagree.
        const actual = sessionId === '' ? null : resolver.contextOf(sessionId);
        const context = {
          transport: pick('transport') ?? actual?.transport ?? null,
          botId: pick('bot_id') ?? pick('botId') ?? actual?.botId ?? null,
          groupId: pick('group_id') ?? pick('groupId') ?? actual?.groupId ?? null,
          chatId: pick('chat_id') ?? pick('chatId') ?? actual?.chatId ?? null,
          threadId: pick('thread_id') ?? pick('threadId') ?? actual?.threadId ?? null,
          senderId: pick('sender_id') ?? pick('senderId') ?? actual?.senderId ?? null,
          conversation: pick('conversation') ?? actual?.conversation ?? null
        };
        const rules = store.state.rules;
        // The same two independent axes the resolver uses, evaluated for a hypothetical
        // session: first match wins, no match falls back to the axis default.
        const assistantAxis = resolveAxis(rules.assistants, context, store.state.defaults.assistant);
        const userAxis = resolveAxis(rules.users, context, store.state.defaults.user);
        const persona = (list, id) => {
          const found = list.find((entry) => entry.id === id) ?? null;
          return found === null ? null : { id: found.id, name: found.name };
        };
        return json(response, 200, {
          ok: true,
          // `bound: false` is the signal the pickers act on: this session has no stored
          // pair yet, so one may be created from the rules.
          bound: false,
          source: 'rules',
          transport: context.transport,
          assistant: assistantAxis.assign,
          user: userAxis.assign,
          assistantPersona: persona(store.state.assistants, assistantAxis.assign),
          userPersona: persona(store.state.users, userAxis.assign),
          axes: { assistant: assistantAxis, user: userAxis }
        });
      }

      if (route === `${PREFIX}/session-info` && (method === 'GET' || method === 'HEAD')) {
        // Whether the conversation has started: the composer pickers are editable only
        // before the first message, and read-only afterwards.
        const params = new URLSearchParams(query);
        const sessionId = params.get('session') ?? '';
        if (sessionId === '') return json(response, 400, { ok: false, error: 'session is required' });
        const answer = sessionInfo(sessionId);
        const binding = store.state.sessions[sessionId] ?? null;
        return json(response, 200, {
          ok: true,
          session: sessionId,
          ...answer,
          binding: binding === null ? null : { ...binding },
          source: binding?.source ?? null
        });
      }

      if (route === `${PREFIX}/bots` && method === 'GET') {
        const directory = botDirectory();
        const answer = directory === null ? { available: false, bots: [], error: 'bots-unavailable' } : await directory.list();
        return json(response, 200, { ok: true, ...answer });
      }

      if (route === `${PREFIX}/save` && method === 'POST') {
        const body = await readJson(request);
        const patch = {};
        for (const key of ['assistants', 'users', 'rules', 'defaults', 'memory', 'summaries']) {
          if (body[key] !== undefined) patch[key] = body[key];
        }
        if (Object.keys(patch).length === 0) {
          return json(response, 400, {
            ok: false,
            error: 'nothing to save: expected assistants, users, rules, defaults or memory'
          });
        }
        // Memory lives in SQLite; the JSON store must not be rewritten with it. Reconcile
        // the card's full memory patch against the current SQLite rows.
        if (patch.memory !== undefined) {
          const previous = memoryStore !== null && memoryStore !== undefined && typeof memoryStore.memoryMap === 'function'
            ? memoryStore.memoryMap()
            : {};
          reconcileMemory(previous, patch.memory);
          delete patch.memory;
        }
        if (Object.keys(patch).length > 0) {
          store.save(patch);
          resolver.invalidate();
        }
        const problems = store.problems;
        return json(response, problems.length === 0 ? 200 : 200, {
          ok: true,
          saved: body.memory !== undefined ? [...Object.keys(patch), 'memory'] : Object.keys(patch),
          problems
        });
      }

      if (route === `${PREFIX}/session` && method === 'POST') {
        const body = await readJson(request);
        const sessionId = typeof body.session === 'string' ? body.session : '';
        if (sessionId === '') return json(response, 400, { ok: false, error: 'session is required' });
        const override = {};
        for (const key of ['assistant', 'user']) {
          if (body[key] !== undefined) override[key] = body[key];
        }
        // Once the conversation has started the prompt is assembled; a second write
        // would only change a label. Changing it is allowed only explicitly.
        const existing = store.state.sessions[sessionId] ?? null;
        if (body.force !== true && existing !== null && sessionInfo(sessionId).hasMessages === true) {
          return json(response, 409, {
            ok: false,
            error: 'session-already-started',
            session: sessionId,
            binding: { ...existing }
          });
        }
        if (Object.keys(override).length === 0) {
          return json(response, 400, { ok: false, error: 'expected assistant and/or user (null clears)' });
        }
        const source = ['picker', 'rules', 'manual'].includes(body.source) ? body.source : 'manual';
        if (override.assistant === 'a-none') {
          override.assistant = null;
          override.noneAssistant = true;
        }
        if (override.user === 'u-none') {
          override.user = null;
          override.noneUser = true;
        }
        // The pickers can say "none": that clears the pair and records the decision.
        if (body.none === true) {
          override.assistant = null;
          override.user = null;
          override.none = true;
        }
        // The source is recorded only when something is actually bound.
        const binds =
          override.none === true ||
          override.noneAssistant === true ||
          override.noneUser === true ||
          (override.assistant !== undefined && override.assistant !== null) ||
          (override.user !== undefined && override.user !== null);
        store.setSession(sessionId, { ...override, ...(binds ? { source } : {}) });
        resolver.invalidate(sessionId);
        if (override.user !== undefined && override.user !== null) {
          const resolved = resolver.forSession(sessionId);
          if (resolved.user?.permission) {
            resolver.contextOf(sessionId);
          }
        }
        return json(response, 200, { ok: true, session: store.state.sessions[sessionId] ?? null });
      }

      if (route === `${PREFIX}/memory` && method === 'POST') {
        if (memoryStore === null || memoryStore === undefined) return json(response, 409, { ok: false, error: 'memory-store-missing' });
        const body = await readJson(request);
        const action = typeof body.action === 'string' ? body.action : 'add';
        const sessionId = typeof body.session === 'string' ? body.session : '';
        const resolved = sessionId === '' ? null : resolver.forSession(sessionId);
        const assistantId = typeof body.assistant === 'string' ? body.assistant : resolved?.assistant?.id ?? null;
        const userId = typeof body.user === 'string' ? body.user : resolved?.user?.id ?? null;
        if (assistantId === null || userId === null) {
          return json(response, 400, { ok: false, error: 'no assistant/user pair for this session; pass assistant and user explicitly' });
        }
        const target = typeof body.target === 'string' ? body.target : 'about-user';
        const kind = memory.kindOfTarget(target);
        // Only the two pair buckets are editable here; the search-only banks are
        // read-only lists and go through dsha_save.
        if (kind !== 'au' && kind !== 'ua') {
          return json(response, 400, { ok: false, error: 'target must be about-user or for-this-user' });
        }
        if (action === 'delete') {
          const id = typeof body.id === 'string' ? body.id : '';
          if (id === '') return json(response, 400, { ok: false, error: 'id is required' });
          const removed = memoryStore.forget(Number(id), { userId, assistantId });
          return json(response, removed.ok === true ? 200 : 404, { ok: removed.ok === true, id });
        }
        const added = memoryStore.save({ bucket: kind, assistantId, userId, text: body.text });
        return json(response, added.ok === true ? 200 : 400, { ...added, bucket: memory.bucketNameOf(kind) });
      }

      if (route === `${PREFIX}/memory/embedding` && (method === 'GET' || method === 'HEAD')) {
        return json(response, 200, embeddingStatus());
      }

      if (route === `${PREFIX}/memory/embedding/download` && method === 'POST') {
        if (memoryStore === null || memoryStore === undefined) return json(response, 409, { ok: false, error: 'memory-store-missing' });
        // If the model is already on disk there is nothing to download: do not start
        // a fresh run that would just no-op through init.
        if (modelCacheStatus(embedCacheDir, embedModel).present === true) {
          return json(response, 202, { ok: true, runId: null, alreadyDone: true });
        }
        const started = typeof memoryStore.startDownload === 'function'
          ? memoryStore.startDownload()
          : { ok: false, error: 'download-unavailable' };
        return json(response, started.ok === false ? 409 : 202, started);
      }

      if (route === `${PREFIX}/memory/embedding/reindex` && method === 'POST') {
        if (memoryStore === null || memoryStore === undefined) return json(response, 409, { ok: false, error: 'memory-store-missing' });
        const body = await readJson(request, 16 * 1024);
        const batch = Number(body?.batch);
        const started = typeof memoryStore.startReindex === 'function'
          ? memoryStore.startReindex({ batch: Number.isFinite(batch) && batch > 0 ? Math.floor(batch) : 25 })
          : { ok: false, error: 'reindex-unavailable' };
        return json(response, started.ok === false ? 409 : 202, started);
      }

      if (route === `${PREFIX}/memory/rows` && (method === 'GET' || method === 'HEAD')) {
        if (memoryStore === null || memoryStore === undefined) return json(response, 409, { ok: false, error: 'memory-store-missing' });
        const params = new URLSearchParams(query);
        const bank = bucketKeyOf(params.get('bank') ?? '');
        if (bank !== 'mem' && bank !== 'an') {
          return json(response, 400, { ok: false, error: 'bank must be memory or assistant-notes' });
        }
        // An empty identity is not an error: it simply yields no rows, so the card
        // can show its empty-bank line when no pair is chosen.
        const userId = params.get('user') ?? '';
        const assistantId = params.get('assistant') ?? '';
        const limit = Math.min(100, Math.max(1, Math.floor(Number(params.get('limit')) || 25)));
        const page = typeof memoryStore.listBankRows === 'function'
          ? memoryStore.listBankRows({
              bank,
              after: params.get('after'),
              limit,
              userId: bank === 'mem' ? (userId === '' ? null : userId) : null,
              assistantId: bank === 'an' ? (assistantId === '' ? null : assistantId) : null
            })
          : { rows: [], hasMore: false };
        const rows = page.rows.map((row) => ({ id: row.id, createdAt: row.createdAt, ttlClass: row.ttlClass, text: row.body, bank: row.bucket }));
        return json(response, 200, { ok: true, rows, hasMore: page.hasMore });
      }

      log?.warn?.(`[dsh-assistants] no route for ${method} ${route}`);
      return json(response, 404, { ok: false, error: `no route for ${method} ${route}` });
    } catch (error) {
      log?.warn?.(`[dsh-assistants] ${method} ${route} failed: ${error.message}`);
      return json(response, 400, { ok: false, error: error.message });
    }
  }

  return { prefix: PREFIX, handler };
}
