// The plugin's HTTP surface, as a set of plain operations and the host-channel
// routes that expose them.
//
// Every operation is a function returning `{ status, body }`, so it can be driven
// from a test without a server. The HTTP transport is the host's business:
// `registerRoutes` mounts each operation on an exact `/api/assistants/...` route
// through `ctx.connection.fetch.register`, which the host admits only for an owner
// peer — the same gate `/api/settings` sits behind. No `/__as` prefix and no
// `:id`/`*` paths: identifiers travel in the JSON body.

import { resolveAssistantModel } from './model.mjs';
import { resolveAxis } from './rules.mjs';
import { modelCacheStatus } from './embedder.mjs';
import { bucketKeyOf } from './buckets.mjs';
import { parseLegacyKey } from './memory-store.mjs';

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
  llmOf = null,
  modelControlOf = null,
  defaultModelOf = null,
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
  /**
   * The live session behind an id, in whatever shape this host hands out.
   *
   * 0.2.1 returned an Agent (`{ id, session }`), 0.2.2 returns the Session itself —
   * `SessionStore.get(id) => Session | undefined`, with `snapshotEvents()` on it. Reading
   * `agent.session?.snapshotEvents()` on 0.2.2 therefore found nothing and silently made
   * every session look empty: the "already started" guard never fired.
   */
  function sessionOf(sessionId) {
    const sessions = typeof sessionsOf === 'function' ? sessionsOf() : sessionsOf;
    if (typeof sessions?.get !== 'function') return null;
    let found;
    try {
      found = sessions.get(sessionId);
    } catch {
      return null;
    }
    if (found === null || found === undefined) return null;
    // both shapes: the Session itself, or an Agent carrying one
    if (typeof found.snapshotEvents === 'function') return found;
    const inner = found.session ?? null;
    return inner !== null && typeof inner === 'object' ? inner : null;
  }

  /** Events of a live session, or null when the host cannot say. */
  function sessionEventsOf(sessionId) {
    const session = sessionOf(sessionId);
    if (session === null) return null;
    try {
      const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : session.events;
      return Array.isArray(events) ? events : null;
    } catch {
      return null;
    }
  }

  /** How many human messages a session already carries, or null when unknown. */
  function userMessagesOf(sessionId) {
    const events = sessionEventsOf(sessionId);
    if (events === null) return null;
    return events.filter((event) => event?.type === 'user/message').length;
  }

  function sessionInfoOf(sessionId) {
    const messages = userMessagesOf(sessionId);
    if (messages === null) return { hasMessages: false, messages: 0, unknown: true };
    return { hasMessages: messages > 0, messages, unknown: false };
  }

  /**
   * Apply the model the panel assigns to a session's assistant.
   *
   * The host owns a Session's model: the only supported lever is the same one its own
   * picker uses, `sessionController.selectModel`, which validates the route through the
   * LLM service and records `model/selection` on the session. Two consequences are
   * handled here:
   *
   * - a session that already started keeps its model (the picker is editable only before
   *   the first message, and silently retargeting a running conversation is worse);
   * - `selectModel` also persists the route as the DEFAULT for new sessions. Our choice
   *   is per-session, so the previous default is written back.
   *
   * @param {string} sessionId session whose assistant was just chosen
   * @returns {Promise<{applied: boolean, reason?: string, tier?: string, selected?: ?object, error?: string}>}
   */
  async function applyAssistantModel(sessionId) {
    if (sessionOf(sessionId) === null) return { applied: false, reason: 'no-live-session' };
    const resolved = resolver.forSession(sessionId);
    const route = resolveAssistantModel({ models: store.state.models, assistant: resolved.assistant });
    if (route === null) return { applied: false, reason: 'no-model-assigned' };
    const control = typeof modelControlOf === 'function' ? modelControlOf() : modelControlOf;
    if (control === null || control === undefined || typeof control.selectModel !== 'function') {
      return { applied: false, reason: 'host-without-model-control', tier: route.tier };
    }
    // "Nothing has been sent yet" comes from whatever this host can offer. 0.2.1 answered
    // with `getSnapshot().blank`; 0.2.2 dropped that and answers only through the events, so
    // reading the missing field made every conversation look fresh and a model could be
    // retargeted in the middle of it. Both signals are asked for, and either one that says
    // "started" wins; a host that cannot answer keeps the old behaviour and applies.
    let started = false;
    try {
      const snapshot = sessionOf(sessionId)?.getSnapshot?.();
      if (snapshot !== null && snapshot !== undefined && snapshot.blank === false) started = true;
    } catch {
      started = false;
    }
    const messages = userMessagesOf(sessionId);
    if (messages !== null && messages > 0) started = true;
    if (started) return { applied: false, reason: 'session-started', tier: route.tier };
    const defaultModel = typeof defaultModelOf === 'function' ? defaultModelOf() : defaultModelOf;
    let previous = null;
    try {
      previous = typeof defaultModel?.currentSelection === 'function' ? defaultModel.currentSelection() : null;
    } catch {
      previous = null;
    }
    try {
      const answer = await control.selectModel({
        sessionId,
        provider: route.provider,
        model: route.model,
        ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }
      });
      if (previous !== null && typeof defaultModel?.saveSelection === 'function') {
        try {
          await defaultModel.saveSelection(previous);
        } catch (error) {
          log?.warn?.(`[dsh-assistants] session=${sessionId} model applied, but the host default could not be put back: ${error?.message ?? error}`);
        }
      }
      log?.info?.(`[dsh-assistants] session=${sessionId} model=${route.provider}/${route.model}${route.reasoningEffort === undefined ? '' : ` effort=${route.reasoningEffort}`} tier=${route.tier}`);
      return { applied: true, tier: route.tier, selected: answer?.selected ?? null };
    } catch (error) {
      return { applied: false, reason: 'select-failed', tier: route.tier, error: String(error?.message ?? error) };
    }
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
      models: state.models,
      sessions: state.sessions,
      memory: memoryByPair,
      summaries: state.summaries ?? {},
      problems: store.problems,
      source: store.source,
      file: store.file,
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
  function embeddingStatusOf() {
    const hasMemoryStore = memoryStore !== null && memoryStore !== undefined;
    const memoryStatus = hasMemoryStore && typeof memoryStore.memoryStats === 'function' ? memoryStore.memoryStats() : null;
    if (embedder === null || embedder === undefined || !hasMemoryStore) {
      return { ok: true, enabled: false, state: 'disabled', model: embedModel ?? null, cacheDir: embedCacheDir ?? null, memory: memoryStatus };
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
      memory: memoryStatus
    };
  }

  const api = {
    async state() {
      return { status: 200, body: await stateForCard() };
    },

    async diag(body = {}) {
      const sessionId = typeof body?.session === 'string' ? body.session : '';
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
      if (sessionId !== '') {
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
      return { status: 200, body: payload };
    },

    clientReport(body = {}) {
      const mounted = Array.isArray(body.mounted) ? body.mounted.map(String).slice(0, 20) : [];
      // Kept structured for the diag route and flattened only for the log line:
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
      return { status: 200, body: { ok: true, received: report } };
    },

    async preview(body = {}) {
      // Read-only: builds exactly what the prompt section would render for the pair,
      // through the same render function, and writes nothing to the store.
      const assistantId = typeof body?.assistant === 'string' ? body.assistant : '';
      const userId = typeof body?.user === 'string' ? body.user : '';
      const assistant = assistantId === '' ? null : store.state.assistants.find((entry) => entry.id === assistantId) ?? null;
      if (assistantId !== '' && assistant === null) return { status: 404, body: { ok: false, error: 'unknown-assistant' } };
      const user = userId === '' ? null : store.state.users.find((entry) => entry.id === userId) ?? null;
      if (assistant === null && user === null) return { status: 404, body: { ok: false, error: 'unknown-user' } };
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
      return {
        status: 200,
        body: {
          ok: true,
          text: rendered.text,
          full: whole,
          parts: rendered.parts,
          truncated: rendered.truncated,
          droppedSections: rendered.droppedSections,
          assistant: assistant === null ? null : { id: assistant.id, name: assistant.name },
          user: user === null ? null : { id: user.id, name: user.name }
        }
      };
    },

    summary() {
      return { status: 410, body: { ok: false, error: 'summary-disabled' } };
    },

    prompt(body = {}) {
      // What the model would receive for this session, through the very function the
      // section uses — the answer to "why does the assistant not know my name".
      const sessionId = typeof body?.session === 'string' ? body.session : '';
      if (sessionId === '') return { status: 400, body: { ok: false, error: 'session is required' } };
      const rendered = promptFn(sessionId, null);
      return {
        status: 200,
        body: {
          ok: true,
          session: sessionId,
          text: rendered.text,
          chars: rendered.text.length,
          parts: rendered.parts,
          droppedSections: rendered.droppedSections,
          budget: rendered.budget,
          render: lastRenderOf()
        }
      };
    },

    resolve(body = {}) {
      // First-match-wins lives in the host: the card asks, it does not re-implement
      // the rules. A session that is already bound answers from its own state.
      const sessionId = typeof body?.session === 'string' ? body.session : '';
      if (sessionId !== '') {
        const stored = store.state.sessions[sessionId] ?? null;
        if (stored !== null && (stored.assistant !== undefined || stored.user !== undefined || stored.none === true || stored.noneAssistant === true || stored.noneUser === true)) {
          const bound = resolver.forSession(sessionId);
          return {
            status: 200,
            body: {
              ok: true,
              bound: true,
              source: stored.source ?? 'manual',
              transport: bound.transport,
              assistant: bound.assistant === null ? null : bound.assistant.id,
              user: bound.user === null ? null : bound.user.id,
              axes: { assistant: bound.assistantAxis ?? null, user: bound.userAxis ?? null }
            }
          };
        }
        // Not bound yet: answer with what the rules would give, and say so, so the
        // pickers can pre-select and the binding can be created from that answer.
      }
      const pick = (name) => {
        const value = body?.[name];
        return value === null || value === undefined || value === '' ? null : value;
      };
      // An explicit body field wins; otherwise the answer comes from the same
      // resolver the prompt uses, so the pickers and the log can never disagree.
      const actual = sessionId === '' ? null : resolver.contextOf(sessionId);
      // `unknown` is not a transport, it means "this session is not in the identity
      // store yet" — precisely the state of a session that was just created. Trusting it
      // over the caller's own transport resolved a fresh web session as `unknown`, where
      // the assistant rule exists but no user rule does: the pickers then showed the
      // default assistant and "нет" instead of the pair the web rule gives. A KNOWN
      // identity still wins, so an IM session is never re-labelled as web.
      const declaredTransport = pick('transport');
      const knownTransport =
        typeof actual?.transport === 'string' && actual.transport !== '' && actual.transport !== 'unknown'
          ? actual.transport
          : null;
      const context = {
        transport: knownTransport ?? declaredTransport ?? actual?.transport ?? null,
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
      return {
        status: 200,
        body: {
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
        }
      };
    },

    sessionInfo(body = {}) {
      // Whether the conversation has started: the composer pickers are editable only
      // before the first message, and read-only afterwards.
      const sessionId = typeof body?.session === 'string' ? body.session : '';
      if (sessionId === '') return { status: 400, body: { ok: false, error: 'session is required' } };
      const answer = sessionInfoOf(sessionId);
      const binding = store.state.sessions[sessionId] ?? null;
      return {
        status: 200,
        body: {
          ok: true,
          session: sessionId,
          ...answer,
          binding: binding === null ? null : { ...binding },
          source: binding?.source ?? null
        }
      };
    },

    /**
     * Which LLM routes the panel can offer: providers, their advertised models, and
     * each model's reasoning efforts. Read-only and defensive — a host without the
     * `llm` service answers `available: false` instead of failing the page.
     */
    async models() {
      const llm = typeof llmOf === 'function' ? llmOf() : llmOf;
      if (llm === null || llm === undefined || typeof llm.listProviders !== 'function') {
        return { status: 200, body: { ok: false, available: false, providers: [], error: 'llm-unavailable' } };
      }
      const providers = [];
      let list = [];
      try {
        list = llm.listProviders();
      } catch (error) {
        return { status: 200, body: { ok: false, available: false, providers: [], error: String(error?.message ?? error) } };
      }
      for (const provider of list) {
        const id = typeof provider?.id === 'string' ? provider.id : '';
        if (id === '') continue;
        const models = [];
        let advertised = [];
        try {
          advertised = typeof llm.listModels === 'function' ? await llm.listModels(id) : [];
        } catch {
          advertised = [];
        }
        for (const model of Array.isArray(advertised) ? advertised : []) {
          const modelId = typeof model?.id === 'string' ? model.id : '';
          if (modelId === '') continue;
          let efforts = [];
          let defaultEffort = null;
          try {
            const info = typeof llm.resolveModelInfo === 'function' ? await llm.resolveModelInfo(id, modelId) : null;
            efforts = (info?.reasoning?.efforts ?? []).map((effort) => ({
              id: String(effort?.id ?? ''),
              name: String(effort?.name ?? effort?.id ?? '')
            })).filter((effort) => effort.id !== '');
            defaultEffort = info?.reasoning?.defaultEffort ?? null;
          } catch {
            efforts = [];
          }
          models.push({ id: modelId, name: String(model?.name ?? modelId), efforts, defaultEffort });
        }
        providers.push({ id, name: String(provider?.name ?? id), models });
      }
      return { status: 200, body: { ok: true, available: true, providers } };
    },

    async bots() {
      const directory = botDirectory();
      const answer = directory === null ? { available: false, bots: [], error: 'bots-unavailable' } : await directory.list();
      return { status: 200, body: { ok: true, ...answer } };
    },

    save(body = {}) {
      const patch = {};
      for (const key of ['assistants', 'users', 'rules', 'defaults', 'memory', 'summaries', 'models']) {
        if (body[key] !== undefined) patch[key] = body[key];
      }
      if (Object.keys(patch).length === 0) {
        return {
          status: 400,
          body: {
            ok: false,
            error: 'nothing to save: expected assistants, users, rules, defaults, models or memory'
          }
        };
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
      return {
        status: 200,
        body: {
          ok: true,
          saved: body.memory !== undefined ? [...Object.keys(patch), 'memory'] : Object.keys(patch),
          problems
        }
      };
    },

    async session(body = {}) {
      const sessionId = typeof body.session === 'string' ? body.session : '';
      if (sessionId === '') return { status: 400, body: { ok: false, error: 'session is required' } };
      const override = {};
      for (const key of ['assistant', 'user']) {
        if (body[key] !== undefined) override[key] = body[key];
      }
      // Once the conversation has started the prompt is assembled; a second write
      // would only change a label. Changing it is allowed only explicitly.
      // The protection is about the conversation, not about how the current pair got
      // there: a session whose persona comes from the rules has no stored binding, and the
      // old `existing !== null` test let exactly those sessions be reassigned mid-talk.
      const existing = store.state.sessions[sessionId] ?? null;
      if (body.force !== true && sessionInfoOf(sessionId).hasMessages === true) {
        return {
          status: 409,
          body: {
            ok: false,
            error: 'session-already-started',
            session: sessionId,
            binding: { ...existing }
          }
        };
      }
      if (Object.keys(override).length === 0) {
        return { status: 400, body: { ok: false, error: 'expected assistant and/or user (null clears)' } };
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
      // The assistant just changed, and with it the model the panel assigns to it.
      const model = binds ? await applyAssistantModel(sessionId) : { applied: false, reason: 'nothing-bound' };
      if (override.user !== undefined && override.user !== null) {
        const resolved = resolver.forSession(sessionId);
        if (resolved.user?.permission) {
          resolver.contextOf(sessionId);
        }
      }
      return { status: 200, body: { ok: true, session: store.state.sessions[sessionId] ?? null, model } };
    },

    memory(body = {}) {
      if (memoryStore === null || memoryStore === undefined) return { status: 409, body: { ok: false, error: 'memory-store-missing' } };
      const action = typeof body.action === 'string' ? body.action : 'add';
      const sessionId = typeof body.session === 'string' ? body.session : '';
      const resolved = sessionId === '' ? null : resolver.forSession(sessionId);
      const assistantId = typeof body.assistant === 'string' ? body.assistant : resolved?.assistant?.id ?? null;
      const userId = typeof body.user === 'string' ? body.user : resolved?.user?.id ?? null;
      if (assistantId === null || userId === null) {
        return { status: 400, body: { ok: false, error: 'no assistant/user pair for this session; pass assistant and user explicitly' } };
      }
      const target = typeof body.target === 'string' ? body.target : 'about-user';
      const kind = memory.kindOfTarget(target);
      // Only the two pair buckets are editable here; the search-only banks are
      // read-only lists and go through dsha_save.
      if (kind !== 'au' && kind !== 'ua') {
        return { status: 400, body: { ok: false, error: 'target must be about-user or for-this-user' } };
      }
      if (action === 'delete') {
        const id = typeof body.id === 'string' ? body.id : '';
        if (id === '') return { status: 400, body: { ok: false, error: 'id is required' } };
        const removed = memoryStore.forget(Number(id), { userId, assistantId });
        return { status: removed.ok === true ? 200 : 404, body: { ok: removed.ok === true, id } };
      }
      const added = memoryStore.save({ bucket: kind, assistantId, userId, text: body.text });
      return { status: added.ok === true ? 200 : 400, body: { ...added, bucket: memory.bucketNameOf(kind) } };
    },

    embedding() {
      return { status: 200, body: embeddingStatusOf() };
    },

    embeddingDownload() {
      if (memoryStore === null || memoryStore === undefined) return { status: 409, body: { ok: false, error: 'memory-store-missing' } };
      // If the model is already on disk there is nothing to download: do not start
      // a fresh run that would just no-op through init.
      if (modelCacheStatus(embedCacheDir, embedModel).present === true) {
        return { status: 202, body: { ok: true, runId: null, alreadyDone: true } };
      }
      const started = typeof memoryStore.startDownload === 'function'
        ? memoryStore.startDownload()
        : { ok: false, error: 'download-unavailable' };
      return { status: started.ok === false ? 409 : 202, body: started };
    },

    embeddingReindex(body = {}) {
      if (memoryStore === null || memoryStore === undefined) return { status: 409, body: { ok: false, error: 'memory-store-missing' } };
      const batch = Number(body?.batch);
      const started = typeof memoryStore.startReindex === 'function'
        ? memoryStore.startReindex({ batch: Number.isFinite(batch) && batch > 0 ? Math.floor(batch) : 25 })
        : { ok: false, error: 'reindex-unavailable' };
      return { status: started.ok === false ? 409 : 202, body: started };
    },

    memoryRows(body = {}) {
      if (memoryStore === null || memoryStore === undefined) return { status: 409, body: { ok: false, error: 'memory-store-missing' } };
      const bank = bucketKeyOf(String(body?.bank ?? ''));
      if (bank !== 'mem' && bank !== 'an') {
        return { status: 400, body: { ok: false, error: 'bank must be memory or assistant-notes' } };
      }
      // An empty identity is not an error: it simply yields no rows, so the card
      // can show its empty-bank line when no pair is chosen.
      const userId = String(body?.user ?? '');
      const assistantId = String(body?.assistant ?? '');
      const limit = Math.min(100, Math.max(1, Math.floor(Number(body?.limit) || 25)));
      const page = typeof memoryStore.listBankRows === 'function'
        ? memoryStore.listBankRows({
            bank,
            after: body?.after ?? null,
            limit,
            userId: bank === 'mem' ? (userId === '' ? null : userId) : null,
            assistantId: bank === 'an' ? (assistantId === '' ? null : assistantId) : null
          })
        : { rows: [], hasMore: false };
      const rows = page.rows.map((row) => ({ id: row.id, createdAt: row.createdAt, ttlClass: row.ttlClass, text: row.body, bank: row.bucket }));
      return { status: 200, body: { ok: true, rows, hasMore: page.hasMore } };
    }
  };

  return api;
}

/**
 * Exact routes under `/api`, which the host admits only for an authenticated owner
 * — the same gate `/api/settings` sits behind. A bare prefix registered on the web
 * server would answer the whole internet, and that is not a decision a persona
 * plugin gets to make.
 *
 * @param {object} connection - `ctx.connection`.
 * @param {object} api - operations from {@link createRoutes}.
 * @returns {Array<Function>} the disposers of every registered route.
 */
export function registerRoutes(connection, api) {
  if (typeof connection?.fetch?.register !== 'function') return [];
  const reply = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
  const readJson = async (request) => {
    const text = await request.text().catch(() => '');
    if (text.length > 1024 * 1024) throw new Error('request body is too large');
    return text.trim() === '' ? {} : JSON.parse(text);
  };
  const route = (path, methods, run) => connection.fetch.register({
    path,
    methods,
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const body = methods.includes('POST') && request.method === 'POST' ? await readJson(request) : {};
        const result = await run(body);
        return reply(result.status, result.body);
      } catch (error) {
        return reply(400, { ok: false, error: String(error?.message ?? error) });
      }
    }
  });
  return [
    route('/api/assistants/state', ['GET'], () => api.state()),
    route('/api/assistants/diag', ['POST'], (body) => api.diag(body)),
    route('/api/assistants/client-report', ['POST'], (body) => api.clientReport(body)),
    route('/api/assistants/preview', ['POST'], (body) => api.preview(body)),
    route('/api/assistants/summary', ['POST'], () => api.summary()),
    route('/api/assistants/prompt', ['POST'], (body) => api.prompt(body)),
    route('/api/assistants/resolve', ['POST'], (body) => api.resolve(body)),
    route('/api/assistants/session-info', ['POST'], (body) => api.sessionInfo(body)),
    route('/api/assistants/bots', ['GET'], () => api.bots()),
    route('/api/assistants/models', ['GET'], () => api.models()),
    route('/api/assistants/save', ['POST'], (body) => api.save(body)),
    route('/api/assistants/session', ['POST'], (body) => api.session(body)),
    route('/api/assistants/memory', ['POST'], (body) => api.memory(body)),
    route('/api/assistants/memory/embedding', ['GET'], () => api.embedding()),
    route('/api/assistants/memory/embedding/download', ['POST'], () => api.embeddingDownload()),
    route('/api/assistants/memory/embedding/reindex', ['POST'], (body) => api.embeddingReindex(body)),
    route('/api/assistants/memory/rows', ['POST'], (body) => api.memoryRows(body))
  ];
}
