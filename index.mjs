// @dr-co/dsh-assistants — host part.
//
// What this plugin owns:
//   • two persona lists (assistants and virtual users) and the rules that bind a
//     session to one of each;
//   • the single prompt section built from those two personas and the pair memory;
//   • pair memory itself, with one tool for the model and a small HTTP surface;
//   • the virtual user's access mode, applied to the session before the first step.
//
// What it deliberately does not own: the agent preset (fixed at session creation by
// the session's creator) and the runtime wiring (tools, compaction, delegation) —
// those belong to presets and to the host.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStore } from './lib/store.mjs';
import { createMemoryStore, NO_USER, NO_ASSISTANT } from './lib/memory-store.mjs';
import { createIdentityStore, createSessionFileCheck } from './lib/identity-store.mjs';
import { createIdentityResolver } from './lib/identity.mjs';
import { createResolver } from './lib/resolve.mjs';
import { createPersonaService } from './lib/persona-service.mjs';
import { createPermissionApplier } from './lib/permission.mjs';
import { createRoutes, registerRoutes } from './lib/routes.mjs';
import { createBotDirectory } from './lib/bots.mjs';
import { createSummariser } from './lib/summary.mjs';
import { probeServices } from './lib/services.mjs';
import { resolveAxis as rulesResolve } from './lib/rules.mjs';
import { findById } from './lib/model.mjs';
import { forkDeltaSections } from './lib/assistantsPrompt.mjs';
import { createSummaryQueue } from './lib/summaryQueue.mjs';
import { createFullPromptPreview } from './lib/fullPrompt.mjs';
import { DEFAULT_LIMIT } from './lib/prompt.mjs';
import * as memory from './lib/memory.mjs';
import {
  createDelegationExecutor,
  delegationToolDefinitions
} from './lib/delegation.mjs'
import { forkWithoutHistoryNote, wrapPersonaSwitch } from './lib/prompt.mjs'
import { createSubagentPersonaResolver, SUBAGENT_PERSONA_SERVICE } from './lib/personaService.mjs';
import { assistantsPrompt } from './lib/assistantsPrompt.mjs';
import { LocalEmbedder } from './lib/embedder.mjs';

export const name = 'dsh-assistants';

/** No hard dependencies: every host service is looked up lazily and is optional. */
// Declared, not grabbed: sections and model-facing tools are registered through
// contexts that must request their host services explicitly.
export const inject = ['systemPrompt', 'tools'];

export const PLUGIN_NAME = 'dsh-assistants';
export const SECTION_NAME = 'dsh-assistants:personas';
export const SECTION_ORDER = 120;
// Every model-facing tool is prefixed `dsha_` so it can never collide with the
// `memory_*` tools registered by dsh-mneme on the same host.
export const TOOL_NAME = 'dsha_save';

const PACKAGE_DEFAULTS = new URL('./defaults.json', import.meta.url);

/** Where the store lives: `$DSH_HOME/storages/dsh-assistants.json`. */
export function resolveHome(env = process.env) {
  const fromEnv = env.DSH_HOME;
  if (typeof fromEnv === 'string' && fromEnv !== '') return path.resolve(fromEnv);
  return path.join(os.homedir(), '.dsh');
}

const asPositiveInt = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
};

/** Configuration, validated permissively: a typo must not stop the plugin. */
export function normalizeConfig(raw = {}, env = process.env) {
  const value = raw !== null && typeof raw === 'object' ? raw : {};
  const home = typeof value.home === 'string' && value.home !== '' ? path.resolve(value.home) : resolveHome(env);
  return {
    home,
    promptLimit: asPositiveInt(value.promptLimit, DEFAULT_LIMIT),
    // Delegated children get the persona card plus pair memory, never the directory
    // or the launch rules, so their budget is separate and tighter.
    childPromptLimit: asPositiveInt(value.childPromptLimit, Math.min(DEFAULT_LIMIT, 4000)),
    summaryDebounceMs: asPositiveInt(value.summaryDebounceMs, 8000),
    // The wording of the name lines in the prompt: ru, en or zh.
    promptLanguage: typeof value.promptLanguage === 'string' && value.promptLanguage !== '' ? value.promptLanguage : 'ru',
    storeFile: typeof value.storeFile === 'string' && value.storeFile !== ''
      ? path.resolve(value.storeFile)
      : path.join(home, 'storages', 'dsh-assistants.json'),
    // The SQLite memory lives beside the other plugin storages, like the identity
    // cache; the path is configurable so a host can put it anywhere.
    memoryFile: typeof value.memoryFile === 'string' && value.memoryFile !== ''
      ? path.resolve(value.memoryFile)
      : path.join(home, 'storages', 'dsh-assistants-memory.sqlite'),
    // Local ONNX embedding (vector search). Fully optional: disabled means search
    // stays FTS-only and nothing downloads. The model id and cache dir are
    // configurable; unset values keep the embedder defaults.
    embedDisabled: value.embedDisabled === true || value.embed?.disabled === true || ['1', 'true', 'yes', 'on'].includes(String(env.DSH_ASSISTANTS_EMBED_DISABLED ?? '').toLowerCase()),
    embedModel: typeof value.embedModel === 'string' && value.embedModel !== ''
      ? value.embedModel
      : (typeof env.DSH_ASSISTANTS_EMBED_MODEL === 'string' && env.DSH_ASSISTANTS_EMBED_MODEL !== '' ? env.DSH_ASSISTANTS_EMBED_MODEL : null),
    embedCacheDir: typeof value.embedCacheDir === 'string' && value.embedCacheDir !== ''
      ? path.resolve(value.embedCacheDir)
      : (typeof env.DSH_ASSISTANTS_EMBED_CACHE_DIR === 'string' && env.DSH_ASSISTANTS_EMBED_CACHE_DIR !== '' ? path.resolve(env.DSH_ASSISTANTS_EMBED_CACHE_DIR) : null),
    // The two search-only banks (`memory`, `assistant-notes`). Off means the write
    // targets are refused and their rule blocks never render; au/ua are unaffected.
    memoryBanks: value.memoryBanks !== false && value.memoryBanks !== 'false' && env.DSH_ASSISTANTS_MEMORY_BANKS !== '0'
  };
}

/** Every id a context may carry for its session, in the order worth trying. */
const sessionCandidatesOf = (agent, extra = null) => {
  const keys = [];
  const push = (value) => {
    if (typeof value === 'string' && value !== '' && !keys.includes(value)) keys.push(value);
  };
  try {
    push(agent?.session?.id);
    push(agent?.id);
    push(agent?.sessionId);
    push(agent?.session?.sessionId);
    push(extra?.sessionId);
    push(extra?.session?.id);
  } catch {
    // a getter that throws just yields fewer candidates
  }
  // `session-<uuid>` and `<uuid>` are the same conversation under two spellings.
  for (const key of [...keys]) {
    const match = /^session-(.+)$/.exec(key);
    if (match !== null) push(match[1]);
    else push(`session-${key}`);
  }
  return keys;
};

const sessionIdOf = (agent) => sessionCandidatesOf(agent)[0] ?? null;

const parentIdOf = (agent) => {
  try {
    // The live Session keeps header fields under `session.header`.
    const parent = agent?.session?.header?.parentSession ?? agent?.session?.parentSession ?? agent?.parentSession ?? null;
    return typeof parent === 'string' && parent !== '' ? parent : null;
  } catch {
    return null;
  }
};

/** A delegated agent (fork, spawn, team, workflow child) rather than a top-level session. */
const isChildAgent = (agent) => depthOf(agent) > 0 || parentIdOf(agent) !== null;

const depthOf = (agent) => {
  try {
    const depth = agent?.session?.header?.delegationDepth ?? agent?.session?.delegationDepth ?? agent?.delegationDepth ?? 0;
    return Number.isFinite(depth) ? Number(depth) : 0;
  } catch {
    return 0;
  }
};

/**
 * Build the plugin without mounting it.
 *
 * `deps` exists for tests: `store`, `identity`, `permission`, `log`.
 */
export function createPlugin(config = {}, deps = {}) {
  const settings = normalizeConfig(config, deps.env ?? process.env);
  // The host logger only exists after `mount`, and production passed no logger at
  // all: every `log?.info` was a no-op, which is why the journal stayed empty while
  // the plugin was clearly running. This proxy forwards to the host logger once it
  // is known, and stays quiet before that.
  // `resolve` is filled in by `mount` with a getter, not a value: this host assigns
  // `ctx.logger` after the plugin has mounted, so a value read once stayed null and
  // every line — including "which rule assigned which assistant" — went nowhere.
  // The host console is the sink that actually reaches the journal of this
  // deployment: a `ctx.logger` scoped logger swallowed every line, which left the
  // resolution log — the only place that says which rule assigned whom — empty.
  const CONSOLE_LOG = Object.freeze({
    info: (message) => console.info(message),
    warn: (message) => console.warn(message),
    debug: () => {},
    error: (message) => console.error(message)
  });
  const logRef = { current: deps.log ?? CONSOLE_LOG };
  const loggerOfHost = () => logRef.current;
  const log = {
    info: (message) => loggerOfHost()?.info?.(message),
    warn: (message) => loggerOfHost()?.warn?.(message),
    debug: (message) => loggerOfHost()?.debug?.(message),
    error: (message) => loggerOfHost()?.error?.(message)
  };
  const store = deps.store ?? createStore({
    file: settings.storeFile,
    defaultsFile: fileURLToPath(PACKAGE_DEFAULTS),
    log
  });
  // Durable memory of announced session identities. Created here, not in `mount`,
  // so the resolver below can read it from the very first prompt.
  const identityStore = deps.identityStore
    ?? createIdentityStore({
      file: path.join(settings.home, 'storages', 'dsh-assistants-identity.sqlite'),
      log
    });
  // Only at startup: drop rows whose Session is gone from disk. A row younger than
  // the grace window is kept, because the Session it describes may not exist yet.
  try {
    identityStore.prune(createSessionFileCheck({ home: settings.home }));
  } catch {
    // best effort; a stale row is harmless
  }
  // Pair memory now lives in SQLite; the JSON store keeps its `memory` field only as
  // the legacy source the one-time migration below reads from. Created before the
  // prompt path so the very first render already answers from the new store.
  // The embedder is a lazy config holder: no model is imported or downloaded here.
  const embedCacheDir = settings.embedCacheDir ?? path.join(settings.home, 'dsh-assistants', 'models');
  const embedModel = settings.embedModel ?? 'Xenova/multilingual-e5-small';
  const embedder = settings.embedDisabled
    ? null
    : new LocalEmbedder({
        model: embedModel,
        cacheDir: embedCacheDir,
        log
      });
  const memoryStore = deps.memoryStore ?? createMemoryStore({ file: settings.memoryFile, log, embedder });
  try {
    const migration = memoryStore.migrateFromJson(store.state.memory);
    if (migration.migrated > 0) {
      log?.info?.(`[dsh-assistants] migrated ${migration.migrated} JSON memory rows into SQLite`);
    }
  } catch (error) {
    log?.warn?.(`[dsh-assistants] JSON memory migration failed: ${error.message}`);
  }
  // Services are looked up lazily, on every use: at plugin apply time the host has
  // usually not mounted them yet, and a value captured then would be null forever.
  // `identityRef` / `permissionRef` are filled in by `mount`, which is the first
  // moment a `ctx` exists at all.
  let identity = deps.identity ?? null;
  let permission = deps.permission ?? null;

  const webOnly = { transport: 'web', botId: null, groupId: null, chatId: null, senderId: null, conversation: null };
  const identityProxy = {
    resolveSync(sessionId) {
      return identity === null ? { ...webOnly } : identity.resolveSync(sessionId);
    },
    remember(sessionId, payload) {
      return identity?.remember?.(sessionId, payload) ?? false;
    },
    forget(sessionId) {
      identity?.forget?.(sessionId);
    },
    supersede(sessionId, conversationKey) {
      return identity?.supersede?.(sessionId, conversationKey) ?? false;
    },
    ownerOf(conversationKey) {
      return identity?.ownerOf?.(conversationKey) ?? null;
    },
    stop() {
      identity?.stop?.();
    }
  };
  const permissionProxy = {
    available: () => (permission === null ? false : permission.available()),
    catalogue: () => (permission === null ? [] : permission.catalogue()),
    apply: (sessionId, preset) => (permission === null ? { result: 'error', reason: 'permission-applier-missing' } : permission.apply(sessionId, preset)),
    defaultForUser: (user) => {
      if (permission === null) return 'read-only';
      return typeof permission.defaultForUser === 'function'
        ? permission.defaultForUser(user)
        : (typeof user?.permission === 'string' && user.permission !== '' ? user.permission : 'read-only');
    },
    forget: (sessionId) => permission?.forget?.(sessionId)
  };
  const activeSessions = new Set();

  const resolver = createResolver({ store, identity: identityProxy, log });
  // Fork with `assistant`: the chosen assistant, the user of the parent session.
  const subagentPersona = createSubagentPersonaResolver({
    userOfParent: (parent) => {
      const sessionId = sessionIdOf(parent);
      return sessionId === null ? null : pairFor(sessionId, parent).resolved.user?.id ?? null;
    },
    bindChild: ({ child, parent, assistantId, userId }) => {
      const childSessionId = sessionIdOf(child);
      if (childSessionId === null) return;
      const parentSession = sessionIdOf(parent);
      store.setSession(childSessionId, {
        assistant: assistantId,
        ...(userId === null ? {} : { user: userId }),
        ...(parentSession === null ? {} : {
          parent: parentSession,
          root: store.state.sessions[parentSession]?.root ?? parentSession,
          kind: 'fork',
          // The persona service exists for forks only: the child inherits context.
          needContext: true
        }),
        source: 'subagent'
      });
    },
    promptFor: ({ assistantId, userId }) => {
      const rendered = assistantsPrompt({
        store,
        memoryStore,
        assistantId,
        userId,
        language: settings.promptLanguage,
        limit: settings.promptLimit,
        memoryBanks: settings.memoryBanks
      });
      // An unknown assistant (deleted mid-flight, bad id) is an empty prompt:
      // the host reports PERSONA_UNAVAILABLE instead of forking a user-only persona.
      return rendered.assistant === null ? '' : rendered.text;
    }
  });
  // Delegation bridge: our own subagent tools that know which assistant the child
  // plays. The child id is generated by us and the (assistant, user) binding is in the
  // store before the host creates the session — the first prompt already resolves the
  // persona. `subagents` appears later than this plugin, so it is looked up lazily.
  const delegation = createDelegationExecutor({
    // The agent is passed on purpose: transport lives on it, and without it a web
    // session resolves as `unknown`, which is how a delegated child lost its user.
    pairFor: (sessionId, agent) => pairFor(sessionId, agent),
    stateOf: () => store.state,
    // Written BEFORE the host creates the child session, keyed by the id we generated:
    // no queue and no "oldest delegation of this parent" guess, so two parallel
    // delegations cannot swap personas.
    bindChild: (childId, binding) => store.setSession(childId, binding),
    dropChild: (childId) => store.setSession(childId, null),
    // The host seam that replaces the stock tool: `startActivation` accepts our childId.
    subagents: () => captured.subagents ?? liveServiceOf('subagents'),
    // The root decides the shared system prompt; a session that is nobody's child is
    // its own root.
    // A session id can be spelled with or without the `session-` prefix: the child's
    // header carries one form while our bindings may key the other. Reading the store by
    // a single spelling silently returned the session itself, which made a grandchild
    // inherit its father instead of the root.
    rootOf: rootOfSession,
    // `rootSession` lets the block notice that the prompt the child inherited has no person
    // card (the root's user did not resolve). Then the person is repeated here — a child
    // that knows neither name is worse than a slightly longer block.
    personaFor: ({ assistantId, userId, rootSession, launcher, person }) => wrapPersonaSwitch(assistantsPrompt({
      store,
      memoryStore,
      assistantId,
      userId,
      limit: settings.childPromptLimit,
      language: settings.promptLanguage,
      memoryBanks: settings.memoryBanks,
      // The fork block is the DELTA: name, id, aliases and the admin persona text. The
      // person card, memory rules and launch instructions are already in the inherited
      // system prompt, and repeating them taxes every turn of the child — UNLESS that
      // prompt has no person at all, and then the delta has to carry it.
      sections: forkDeltaSections({
        rootHasUser: rootSession !== null && rootSession !== undefined && (pairFor(rootSession)?.resolved?.user ?? null) !== null
      })
    }).text, settings.promptLanguage, {
      name: findById(store.state.assistants, assistantId)?.name ?? '',
      launcher,
      person
    }),
    noHistoryNote: forkWithoutHistoryNote(settings.promptLanguage),
    // Only a soft check that the panel's route is known to the host; the choice itself
    // stays the admin's.
    llm: () => captured.llm ?? liveServiceOf('llm'),
    log
  });

  const clientReports = { last: null };
  let bots = deps.bots ?? null;
  // The live host context, filled in by `mount`. Everything that resolves a host
  // service reads it through here, so a value captured too early cannot go stale.
  const hostCtx = { current: null };
  // Services provided by other plugins, filled in by `mount`'s `ctx.inject` handlers.
  // Declared here, not inside `mount`: the routes and the summariser are built first
  // and read it through closures — that is what `captured is not defined` was.
  const captured = { dshIm: null, permissionPresets: null, sessions: null, llm: null, agentDefaultModel: null, subagents: null, sessionController: null };
  // Created here, not in `mount`: the routes are built before `mount` runs, and a
  // summariser that appears later is a summariser the route never sees. The service
  // lookups inside it go through `hostCtx`, which `mount` fills in.
  const liveServiceOf = (name) => {
    try {
      const ctx = hostCtx.current;
      return ctx !== null && typeof ctx.get === 'function' ? ctx.get(name) ?? null : null;
    } catch {
      return null;
    }
  };
  const fullPrompt = deps.fullPrompt ?? createFullPromptPreview({
    log,
    resolveService: () => liveServiceOf('systemPrompt')
  });
  const summaryQueue = deps.summaryQueue ?? createSummaryQueue({ delayMs: settings.summaryDebounceMs });
  const summariser = deps.summariser ?? createSummariser({
    log,
    resolveService: () => liveServiceOf('llm'),
    resolveModel: () => liveServiceOf('agentDefaultModel')
  });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    clientReports,
    memoryStore,
    embedder,
    embedModel: settings.embedDisabled ? null : embedModel,
    embedCacheDir: settings.embedDisabled ? null : embedCacheDir,
    // Functions, not values: both are created later, inside `mount`.
    bots: () => bots,
    fullPrompt: () => fullPrompt,
    sessionsOf: () => captured.sessions,
    // The host's own model control, the same entry its picker uses: a session's model is
    // the host's to change, and this is the supported lever for it.
    modelControlOf: () => captured.sessionController,
    defaultModelOf: () => captured.agentDefaultModel,
    llmOf: () => captured.llm ?? liveServiceOf('llm'),
    promptFn: (sessionId, agent) => promptFor(sessionId, agent),
    sectionStatsOf: () => ({ ...sectionStats }),
    lastRenderOf: () => lastRender.current,
    summariser,
    fullPrompt,
    services: () => (hostCtx.current === null ? null : probeServices(hostCtx.current))
  });

  /** Summary key of one bucket, or null when the pair is incomplete. */
  function summaryKeyOf(kind, assistantId, userId) {
    if (typeof assistantId !== 'string' || typeof userId !== 'string') return null;
    return kind === 'ua' ? `rua:${userId}:${assistantId}` : `rau:${assistantId}:${userId}`;
  }

  /**
   * Mark one bucket's summary stale and rebuild it soon.
   *
   * A failure leaves the flag on: the card's refresh button and the next memory write
   * both try again, so nothing is lost when the model is unavailable.
   */
  function scheduleSummary(kind, assistantId, userId) {
    const key = summaryKeyOf(kind, assistantId, userId);
    if (key === null) return;
    store.markSummaryStale(key);
    const rebuild = async () => {
      const active = summariser;
      if (typeof active?.summarise !== 'function') return;
      const aboutRows = store.memoryOf(memory.aboutUserKey(assistantId, userId));
      const forRows = store.memoryOf(memory.forUserKey(assistantId, userId));
      if (aboutRows.length === 0 && forRows.length === 0) return;
      const summaryKey = kind === 'ua' ? `rua:${userId}:${assistantId}` : `rau:${assistantId}:${userId}`;
      const answer = await active.summarise({
        forUser: forRows,
        aboutUser: aboutRows,
        previous: store.summaryOf(summaryKey)
      });
      if (answer.ok !== true) {
        log?.warn?.(`[dsh-assistants] summary for ${key} stays stale: ${answer.error ?? 'llm-error'}`);
        return;
      }
      const count = kind === 'ua' ? forRows.length : aboutRows.length;
      const currentRows = kind === 'ua'
        ? store.memoryOf(memory.forUserKey(assistantId, userId))
        : store.memoryOf(memory.aboutUserKey(assistantId, userId));
      if (currentRows.length !== count) {
        // A write landed while the model was working; never let its stale answer
        // replace the newer bucket. The queue serializes the retry after this job.
        store.markSummaryStale(key);
        summaryQueue.schedule(key, rebuild);
        return;
      }
      store.setSummary(key, answer.text, count);
      log?.info?.(`[dsh-assistants] summary for ${key} rebuilt from ${count} rows`);
    };
    summaryQueue.schedule(key, rebuild);
  }

  /** Parent pair of a subagent session, or null. */
  /** The prompt text for one session id. Pure read; never throws. */
  /** Last render, so `/api/assistants/diag` and `/api/assistants/prompt` can show what the model got. */
  const lastRender = { current: null };
  /** Whether the section is registered, and how often its text() ran. */
  const sectionStats = { registered: false, calls: 0, chars: 0, lastCall: null };

  /**
   * Session keys a context may be bound under.
   *
   * Bindings are stored by session id, while `context.agent.id` can be the agent id —
   * different strings for the same conversation. Both are tried, and the sessions
   * service maps one to the other when it knows the agent.
   */
  function sessionKeysOf(sessionId, agent) {
    const keys = [...sessionCandidatesOf(agent, null)];
    const push = (value) => {
      if (typeof value === 'string' && value !== '' && !keys.includes(value)) keys.unshift(value);
    };
    if (sessionId !== null && sessionId !== undefined) push(sessionId);
    const sessions = captured.sessions;
    if (typeof sessions?.get === 'function') {
      for (const candidate of [...keys]) {
        try {
          const found = sessions.get(candidate);
          // 0.2.2 returns the Session itself, 0.2.1 an Agent wrapping one
          push(found?.id);
          push(found?.session?.id);
        } catch {
          // the registry does not know this id; the others still count
        }
      }
    }
    return keys;
  }

  /**
   * Root session of a delegation tree.
   *
   * A session id arrives as either `<uuid>` or `session-<uuid>`, and the binding may be
   * keyed by either spelling. Both directions are tried: the first version only produced
   * the prefixed form, so for an already-prefixed id it looked up the same key twice, missed
   * the binding, and answered "this session is its own root" — a nested fork then compared
   * its persona with itself and rendered no role switch.
   *
   * @param {string} sessionId
   * @returns {string} the root session id, or the input when nothing is recorded
   */
  function rootOfSession(sessionId) {
    const raw = String(sessionId ?? '');
    const bare = raw.replace(/^session-/, '');
    for (const key of [raw, bare, `session-${bare}`]) {
      const entry = store.state.sessions[key];
      if (entry?.root !== undefined && entry.root !== null && entry.root !== '') return entry.root;
    }
    return sessionId;
  }

  /** Rules answer for a session that has no binding: web, no bot, no group. */
  function rulesPair() {
    const context = { transport: 'web', botId: null, groupId: null, chatId: null, threadId: null, senderId: null };
    const assistantAxis = rulesResolve(store.state.rules.assistants, context, store.state.defaults.assistant);
    const userAxis = rulesResolve(store.state.rules.users, context, store.state.defaults.user);
    return {
      assistant: findById(store.state.assistants, assistantAxis.assign),
      user: findById(store.state.users, userAxis.assign)
    };
  }

  /** Which (assistant, user) pair a session runs under: binding, picker or rules. */
  function pairFor(sessionId, agent = null) {
    const keys = sessionKeysOf(sessionId, agent);
    const hasBinding = (entry) =>
      entry !== undefined &&
      (entry.assistant !== undefined ||
        entry.user !== undefined ||
        entry.none === true ||
        entry.noneAssistant === true ||
        entry.noneUser === true);
    const boundKey = keys.find((key) => hasBinding(store.state.sessions[key]));

    let resolved = null;
    let source = 'none';
    // The resolver already knows bindings, identity and rules; give it every spelling
    // of the session id before falling back to the rules for a plain web session.
    // A stored binding always wins over a rule: the rule would answer for the web in
    // general, and we would never reach the second spelling of the same id.
    const isBinding = hasBinding;
    // A picker choice of "<нет>" is a decision: the section stays empty, rules do not
    // apply, and there is no fallback.
    const explicitNoneKey = keys.find((key) => store.state.sessions[key]?.none === true);
    const bindingKey = boundKey ?? keys.find((key) => isBinding(store.state.sessions[key]));
    if (explicitNoneKey !== undefined) {
      resolved = { assistant: null, user: null, transport: 'web' };
      source = 'picker';
    } else if (bindingKey !== undefined) {
      resolved = resolver.forSession(bindingKey);
      source = store.state.sessions[bindingKey]?.source ?? 'binding';
    } else {
      for (const key of keys.length === 0 ? [''] : keys) {
        const candidate = resolver.forSession(key);
        // `transport=unknown` is not a transport, it means "this session is not in
        // the identity store" — every plain web session. Accepting that answer stops
        // the search at the assistant rule for `unknown` and leaves the user null, so
        // such a candidate is skipped and the web fallback below answers both axes.
        if (candidate.transport === 'unknown') continue;
        if (candidate.assistant !== null || candidate.user !== null) {
          resolved = candidate;
          source = 'rules';
          break;
        }
      }
    }
    if (resolved === null) {
      const pair = rulesPair();
      resolved = { assistant: pair.assistant, user: pair.user, transport: 'web' };
      source = pair.assistant === null && pair.user === null ? 'none' : 'rules';
      // Deliberately NOT persisted: a rule-resolved pair is re-derived on every
      // assembly, so editing a rule takes effect on the next turn. Persisting it here
      // froze the first answer into a session binding and made rule edits invisible.
    }

    return { keys, boundKey, resolved, source };
  }

  /**
   * Whether a session carries an EXPLICIT pair binding (picker choice, rule write,
   * or the binding our delegation tools write before a child starts).
   *
   * Rules must never speak for a delegated child: they would hand it the default
   * assistant, which is how a review subagent once introduced itself as the parent.
   */
  function hasExplicitBinding(sessionId, agent = null) {
    for (const key of sessionKeysOf(sessionId, agent)) {
      const entry = store.state.sessions[key];
      if (entry === undefined || entry === null) continue;
      if (entry.assistant !== undefined || entry.user !== undefined) return true;
    }
    return false;
  }

  function promptFor(sessionId, agent = null, options = {}) {
    const child = options.child === true;
    const { keys, boundKey, resolved, source } = pairFor(sessionId, agent);
    const rendered = assistantsPrompt({
      store,
      memoryStore,
      assistantId: resolved.assistant?.id ?? null,
      userId: resolved.user?.id ?? null,
      limit: child ? settings.childPromptLimit : settings.promptLimit,
      language: settings.promptLanguage,
      memoryBanks: settings.memoryBanks,
      child
    });

    lastRender.current = {
      at: Date.now(),
      agent: agent?.id ?? null,
      session: boundKey ?? keys[0] ?? null,
      keys,
      chars: rendered.text.length,
      source,
      pair: {
        assistant: resolved.assistant === null ? null : resolved.assistant.id,
        user: resolved.user === null ? null : resolved.user.id
      }
    };
    log?.info?.(
      `[dsh-assistants] assistant-section: agent=${lastRender.current.agent ?? '-'} chars=${rendered.text.length} ` +
        // `source` is where the PAIR came from; `section` is which branch of the renderer ran.
        // Without the second one a `child-root` line reads like "the rules answered for a child".
        `source=${source} section=${sectionStats.lastCall?.source ?? '-'} key=${lastRender.current.session ?? '-'}`
    );
    return rendered;
  }

  /** Apply the virtual user's default access mode to a session, once it is known. */
  function applyPermission(sessionId) {
    const resolved = resolver.forSession(sessionId);
    if (resolved.user === null || resolved.user === undefined) {
      // No user resolved: the identity is not known yet (or no rule matched). The
      // default for that is read-only, but applying it here would clobber an access
      // the host or the person set by hand — including a session that is only
      // transiently unbound. Leave it untouched until a user actually resolves.
      return { result: 'skipped', reason: 'identity-unknown' };
    }
    const preset = permissionProxy.defaultForUser(resolved.user);
    const outcome = permissionProxy.apply(sessionId, preset);
    if (outcome.result === 'applied' || outcome.result === 'error' || outcome.result === 'manual-override') {
      log?.info?.(
        `[dsh-assistants] session=${sessionId} permission=${preset} result=${outcome.result}` +
          (outcome.reason ? ` reason=${outcome.reason}` : '')
      );
    }
    return outcome;
  }

  /** The (assistant, user) owner of a tool call; a missing identity is a fact, not NULL. */
  function ownerOf(agent) {
    const sessionId = sessionIdOf(agent);
    if (sessionId === null) return { sessionId: null, assistantId: null, userId: null, project: null, seq: null };
    const resolved = resolver.forSession(sessionId);
    return {
      sessionId,
      assistantId: resolved.assistant?.id ?? NO_ASSISTANT,
      userId: resolved.user?.id ?? NO_USER,
      project: projectOf(agent),
      seq: seqOf(agent)
    };
  }

  // The Session object's exact field names for the working directory and the turn
  // pointer vary between hosts, so each is read defensively and left null when the
  // host does not expose it. `project`/`seq` are metadata on `memory` rows only.
  const projectOf = (agent) => {
    const candidates = [
      agent?.session?.cwd,
      agent?.session?.project,
      agent?.session?.workdir,
      agent?.session?.header?.cwd,
      agent?.session?.header?.project
    ];
    for (const value of candidates) {
      if (typeof value === 'string' && value.trim() !== '') return value.trim();
    }
    return null;
  };
  const seqOf = (agent) => {
    const candidates = [
      agent?.session?.seq,
      agent?.session?.turn,
      agent?.session?.header?.seq,
      agent?.session?.header?.turn
    ];
    for (const value of candidates) {
      if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
      if (typeof value === 'string' && value.trim() !== '') return value.trim();
    }
    return null;
  };

  /** `bucket` argument: empty means all buckets; the old au/ua are deprecated aliases. */
  const bucketArgOf = (value) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text === '') return null;
    return memory.bucketKeyOf(text);
  };

  const limitArgOf = (value, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.min(200, Math.floor(number)) : fallback;
  };

  const integerIdOf = (value) => {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
  };

  // A tool result reaches the model only through `output.render`; the value itself
  // stays inside the host. Rendering a count therefore answers "how many" and hides
  // the rows, so every row tool prints its rows: id (for dsha_update/dsha_forget),
  // bank, ttl where it exists, and the text.
  const renderMemoryRow = (row) => {
    const head = [`#${row?.id ?? '?'}`, String(row?.bucket ?? '?')];
    if (typeof row?.ttlClass === 'string' && row.ttlClass !== '') head.push(`ttl ${row.ttlClass}`);
    const body = typeof row?.body === 'string' && row.body !== ''
      ? row.body
      : (typeof row?.title === 'string' ? row.title : '');
    return `${head.join(' · ')} — ${body === '' ? '(empty)' : body}`;
  };

  const renderMemoryRows = (value, { failure, empty }) => {
    if (value?.ok !== true) return [{ type: 'text', text: `${failure}: ${value?.error ?? 'unknown'}` }];
    const rows = Array.isArray(value.rows) ? value.rows : [];
    if (rows.length === 0) return [{ type: 'text', text: empty }];
    return [{ type: 'text', text: rows.map(renderMemoryRow).join('\n') }];
  };

  const NO_SESSION = { ok: false, error: 'no session on this call' };
  const SUBAGENT_REFUSAL = { ok: false, error: 'subagents cannot write memory: only the main session does' };

  /** The model-facing tools: dsha_save plus the SQLite read/write tools. */
  function memoryToolDefinition() {
    return {
      name: TOOL_NAME,
      description:
        'Remember one durable item. ' +
        'target=about-user (default) stores something about the person you talk to; ' +
        'target=for-this-user stores how this person wants you to answer; ' +
        'target=memory stores a one- or two-sentence episode summary for later search (give ttl=long|medium|short); ' +
        'target=assistant-notes stores your own note to your future self. ' +
        'Never store facts about yourself in about-user/for-this-user — your own persona is edited by the human in settings. ' +
        'Subagents cannot write memory.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', description: 'The content, one line, no preamble' },
          target: {
            type: 'string',
            enum: [...memory.MEMORY_TARGETS],
            description: 'about-user = about the person; for-this-user = how to answer this person; memory = a searchable episode summary; assistant-notes = your own note'
          },
          ttl: {
            type: 'string',
            enum: ['long', 'medium', 'short'],
            description: 'How long the memory matters; only used with target=memory (default long)'
          }
        },
        required: ['text']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            id: { type: 'integer' },
            bucket: { type: 'string' },
            deduped: { type: 'boolean' },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => [
          { type: 'text', text: value?.ok !== true ? `not saved: ${value?.error ?? 'unknown'}` : value?.deduped === true ? `already stored, unchanged (${value.bucket})` : `saved (${value.bucket})` }
        ]
      },
      async execute(args, exec) {
        const agent = exec?.agent ?? null;
        if (depthOf(agent) > 0 || parentIdOf(agent) !== null) return SUBAGENT_REFUSAL;
        const owner = ownerOf(agent);
        if (owner.sessionId === null) return NO_SESSION;
        const kind = memory.kindOfTarget(args?.target);
        if (kind === null) return { ok: false, error: 'target must be about-user, for-this-user, memory or assistant-notes' };
        // The two search-only banks are behind one flag; when off they are refused.
        if ((kind === 'mem' || kind === 'an') && settings.memoryBanks !== true) {
          return { ok: false, error: 'memory and assistant-notes are disabled on this host' };
        }
        // `memory` requires a ttl class; missing or invalid falls back to long.
        const ttl = typeof args?.ttl === 'string' && ['long', 'medium', 'short'].includes(args.ttl.trim().toLowerCase())
          ? args.ttl.trim().toLowerCase()
          : null;
        if (kind === 'mem' && ttl === null && typeof args?.ttl === 'string' && args.ttl.trim() !== '') {
          return { ok: false, error: 'ttl must be long, medium or short' };
        }
        const added = memoryStore.save({
          bucket: kind,
          assistantId: owner.assistantId,
          userId: owner.userId,
          text: args?.text,
          ttlClass: kind === 'mem' ? (ttl ?? 'long') : null,
          sessionId: kind === 'mem' ? owner.sessionId : null,
          seq: kind === 'mem' ? owner.seq : null,
          project: kind === 'mem' ? owner.project : null
        });
        if (added.ok !== true) return { ok: false, error: added.error ?? 'not saved' };
        resolver.invalidate(owner.sessionId);
        return { ok: true, id: added.id, bucket: memory.bucketNameOf(kind), deduped: added.deduped === true };
      }
    };
  }

  function memorySearchDefinition() {
    return {
      name: 'dsha_search',
      description:
        'Search this user\'s memory. ' +
        'mode=auto (default) ranks exact-token matches first and fills the rest semantically; ' +
        'mode=keyword is lexical only and never uses the vector index; ' +
        'mode=vector is semantic first and falls back to keyword when no vector is available; ' +
        'mode=hybrid puts semantic matches first and fills the remaining slots with keyword matches. ' +
        'Without bucket it searches all four: about-user, for-this-user, memory and assistant-notes. ' +
        'Use bucket to narrow to one; every result says which bucket it came from.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: 'Search text' },
          mode: {
            type: 'string',
            enum: ['auto', 'keyword', 'vector', 'hybrid'],
            description: 'auto = lexical first then semantic; keyword = lexical only; vector = semantic first with lexical fallback; hybrid = semantic first then lexical'
          },
          bucket: {
            type: 'string',
            enum: ['about-user', 'for-this-user', 'memory', 'assistant-notes', 'au', 'ua'],
            description: 'Limit to one bucket; the full names are preferred'
          },
          limit: { type: 'integer', description: 'Max rows (default 10)' }
        },
        required: ['query']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            rows: { type: 'array', items: { type: 'object', additionalProperties: true } },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => renderMemoryRows(value, {
          failure: 'search failed',
          empty: 'no rows match this query'
        })
      },
      async execute(args, exec) {
        const owner = ownerOf(exec?.agent);
        if (owner.sessionId === null) return NO_SESSION;
        const bucket = bucketArgOf(args?.bucket);
        if (bucket === undefined) return { ok: false, error: 'bucket must be au or ua' };
        const rows = await memoryStore.search(String(args?.query ?? ''), {
          userId: owner.userId,
          assistantId: owner.assistantId,
          bucket,
          limit: limitArgOf(args?.limit, 10),
          mode: typeof args?.mode === 'string' ? args.mode : 'auto'
        });
        return { ok: true, rows };
      }
    };
  }

  function memoryUpdateDefinition() {
    return {
      name: 'dsha_update',
      description: 'Replace the body of one memory row you own, keeping its id and history.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Row id from dsha_list or dsha_search' },
          text: { type: 'string', description: 'The new text' }
        },
        required: ['id', 'text']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            id: { type: 'integer' },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => [
          { type: 'text', text: value?.ok === true ? 'updated' : `not updated: ${value?.error ?? 'unknown'}` }
        ]
      },
      async execute(args, exec) {
        const agent = exec?.agent ?? null;
        if (depthOf(agent) > 0 || parentIdOf(agent) !== null) return SUBAGENT_REFUSAL;
        const owner = ownerOf(agent);
        if (owner.sessionId === null) return NO_SESSION;
        const id = integerIdOf(args?.id);
        if (id === null) return { ok: false, error: 'id must be a positive integer' };
        return memoryStore.update(id, String(args?.text ?? ''), { userId: owner.userId, assistantId: owner.assistantId });
      }
    };
  }

  function memoryForgetDefinition() {
    return {
      name: 'dsha_forget',
      description: 'Archive one memory row you own (reversible: it stops being injected but is not deleted).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Row id from dsha_list or dsha_search' }
        },
        required: ['id']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            id: { type: 'integer' },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => [
          { type: 'text', text: value?.ok === true ? 'forgotten' : `not forgotten: ${value?.error ?? 'unknown'}` }
        ]
      },
      async execute(args, exec) {
        const agent = exec?.agent ?? null;
        if (depthOf(agent) > 0 || parentIdOf(agent) !== null) return SUBAGENT_REFUSAL;
        const owner = ownerOf(agent);
        if (owner.sessionId === null) return NO_SESSION;
        const id = integerIdOf(args?.id);
        if (id === null) return { ok: false, error: 'id must be a positive integer' };
        return memoryStore.forget(id, { userId: owner.userId, assistantId: owner.assistantId });
      }
    };
  }

  function memoryListDefinition() {
    return {
      name: 'dsha_list',
      description:
        'List this user\'s memory rows. Without bucket it lists all four: about-user, for-this-user, memory and assistant-notes. ' +
        'Use bucket to narrow to one.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          bucket: {
            type: 'string',
            enum: ['about-user', 'for-this-user', 'memory', 'assistant-notes', 'au', 'ua'],
            description: 'Limit to one bucket; the full names are preferred'
          },
          limit: { type: 'integer', description: 'Max rows (default 50)' }
        }
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            rows: { type: 'array', items: { type: 'object', additionalProperties: true } },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => renderMemoryRows(value, {
          failure: 'list failed',
          empty: 'no rows in this bank'
        })
      },
      async execute(args, exec) {
        const owner = ownerOf(exec?.agent);
        if (owner.sessionId === null) return NO_SESSION;
        const bucket = bucketArgOf(args?.bucket);
        if (bucket === undefined) return { ok: false, error: 'bucket must be au or ua' };
        const rows = memoryStore.list({
          userId: owner.userId,
          assistantId: owner.assistantId,
          bucket,
          limit: limitArgOf(args?.limit, 50)
        });
        return { ok: true, rows };
      }
    };
  }

  function memoryMoveDefinition() {
    return {
      name: 'dsha_move',
      description: 'Move rows out of the unassigned-user bucket (u-nouser) into a real user, merging hash duplicates.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ids: { type: 'array', items: { type: 'integer' }, description: 'Row ids to move' },
          user_id: { type: 'string', description: 'Target user id' }
        },
        required: ['ids', 'user_id']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            moved: { type: 'integer' },
            merged: { type: 'integer' },
            error: { type: 'string' }
          }
        },
        render: (_args, value) => [
          { type: 'text', text: value?.ok === true ? `moved ${value.moved}, merged ${value.merged}` : `not moved: ${value?.error ?? 'unknown'}` }
        ]
      },
      async execute(args, exec) {
        const agent = exec?.agent ?? null;
        if (depthOf(agent) > 0 || parentIdOf(agent) !== null) return SUBAGENT_REFUSAL;
        if (sessionIdOf(agent) === null) return NO_SESSION;
        return memoryStore.move(args?.ids, { toUserId: args?.user_id });
      }
    };
  }

  /** Every memory tool, in registration order. */
  function memoryToolDefinitions() {
    return [
      memoryToolDefinition(),
      memorySearchDefinition(),
      memoryUpdateDefinition(),
      memoryForgetDefinition(),
      memoryListDefinition(),
      memoryMoveDefinition()
    ];
  }

  const plugin = {
    name,
    settings,
    store,
    memoryStore,
    // Exposed for tests and for diagnostics: which root a session belongs to is the one
    // fact the child prompt depends on.
    rootOf: rootOfSession,
    get identity() {
      return identityProxy;
    },
    resolver,
    subagentPersona,
    get permission() {
      return permissionProxy;
    },
    summariser,
    fullPrompt,
    sectionStatsOf: () => ({ ...sectionStats }),
    summaryQueue,
    scheduleSummary,
    routes,
    promptFor,
    applyPermission,
    memoryToolDefinition,
    memoryToolDefinitions,

    /** Wire everything into the host. */
    mount(ctx) {
      const disposals = [];
      hostCtx.current = ctx;

      // The assistant's name for other plugins (the voice screen shows it). A plain object
      // through `provide`: the framework class from a plugin is not resolvable in a profile.
      try {
        const persona = createPersonaService({ resolver, log });
        const registerPersona = typeof ctx?.provide === 'function'
          ? (name, value) => ctx.provide(name, value)
          : typeof ctx?.reflect?.provide === 'function'
            ? (name, value) => ctx.reflect.provide(name, value)
            : null;
        const unregister = registerPersona?.('assistants', persona);
        if (typeof unregister === 'function') disposals.push(unregister);
      } catch (error) {
        log?.warn?.(`[dsh-assistants] cannot provide the assistants service: ${error?.message ?? error}`);
      }

      // Optional host hook used by patched subagent_fork. On older hosts there is
      // no provider API, so delegation keeps its inherited assistant unchanged.
      if (typeof ctx?.provide === 'function') {
        try {
          const unregister = ctx.provide(SUBAGENT_PERSONA_SERVICE, subagentPersona);
          if (typeof unregister === 'function') disposals.push(unregister);
        } catch (error) {
          log?.warn?.(`[dsh-assistants] cannot provide ${SUBAGENT_PERSONA_SERVICE}: ${error.message}`);
        }
      }

      // `ctx.logger` is a factory in this host (`ctx.logger('dsh-im:…')`), not an
      // object: checking only for an object left every log line silent.
      const loggerOf = (value) => {
        if (value === null || value === undefined) return null;
        if (typeof value === 'object') return value;
        if (typeof value === 'function') {
          try {
            const scoped = value(PLUGIN_NAME);
            return scoped !== null && typeof scoped === 'object' ? scoped : null;
          } catch {
            return null;
          }
        }
        return null;
      };
      const liveService = (name) => {
        try {
          return typeof ctx?.get === 'function' ? ctx.get(name) ?? null : null;
        } catch {
          return null;
        }
      };

      // Services provided by *other* plugins are only visible to a context that has
      // declared them, exactly like `webServer` earlier: `ctx.get('dshIm')` returns
      // undefined, while `ctx.inject(['dshIm'], …)` fires when the provider mounts.
      const capture = (names) => {
        if (typeof ctx?.inject !== 'function') return;
        ctx.inject(names, (scoped) => {
          for (const name of names) {
            captured[name] = (typeof scoped?.get === 'function' ? scoped.get(name) : null) ?? scoped?.[name] ?? null;
          }
          const release = () => {
            for (const name of names) captured[name] = null;
          };
          if (typeof scoped?.effect === 'function') scoped.effect(() => release, `dsh-assistants: ${names.join(',')}`);
          else disposals.push(release);
        });
      };
      capture(['dshIm']);
      capture(['permissionPresets']);
      capture(['sessions']);
      capture(['llm', 'agentDefaultModel']);
      // The delegation tools start children through this service instead of the stock
      // `subagent`/`subagent_fork` tools.
      capture(['subagents']);
      capture(['sessionController']);

      // Bind the services to this host's context now that one exists. All are
      // optional: a host without them keeps working on defaults.
      if (identity === null) {
        identity = createIdentityResolver({
          home: settings.home,
          log,
          identityStore,
          onResolved: (sessionId) => {
            resolver.invalidate(sessionId);
            if (activeSessions.has(sessionId)) applyPermission(sessionId);
          }
        });
      }
      if (bots === null) {
        bots = createBotDirectory({
          log,
          home: settings.home,
          resolveService: () => captured.dshIm,
          // Devices are not chatbots, but a rule that names one phone must be
          // pickable: the node roster joins the list as `nodes_<id>`.
          resolveNodes: () => liveServiceOf('nodes')
        });
      }
      if (permission === null) {
        permission = createPermissionApplier({
          log,
          resolveService: () => captured.permissionPresets,
          resolveSession: (sessionId) => {
            const sessions = captured.sessions;
            return typeof sessions?.get === 'function' ? sessions.get(sessionId) ?? null : null;
          }
        });
      }
      const systemPrompt = typeof ctx?.get === 'function' ? ctx.get('systemPrompt') ?? null : null;

      if (systemPrompt !== null && typeof systemPrompt.section === 'function') {
        const dispose = systemPrompt.section({
          name: SECTION_NAME,
          order: SECTION_ORDER,
          text: (context) => {
            // Counted, not just logged: "zero calls" is the difference between a broken
            // render and a section that never reaches the prompt at all.
            sectionStats.calls += 1;
            const sessionId = sessionIdOf(context?.agent);
            sectionStats.lastCall = {
              agent: context?.agent?.id ?? null,
              session: sessionId,
              chars: 0,
              source: null
            };
            if (sessionId === null) return '';
            // A delegated child carries its own binding: `dsha_subagent` /
            // `dsha_subagent_fork` write (assistant, user) for the child session id
            // before the host creates it. So a child with a binding renders the
            // persona card; a child without one stays empty, as before.
            if (isChildAgent(context?.agent)) {
              // `assistant: null` asked for a child with NO persona: no card, no person,
              // nothing. A row that says `none` is the only thing that expresses it, and
              // it must be checked before the inherit-below fallback.
              const childRow = sessionKeysOf(sessionId, context?.agent)
                .map((key) => store.state.sessions[key])
                .find((entry) => entry !== undefined && entry !== null);
              if (childRow?.none === true) {
                sectionStats.lastCall = { ...sectionStats.lastCall, source: 'child-none', chars: 0 };
                return '';
              }
              // A child gets a persona only from an explicit binding. `dsha_subagent` /
              // `dsha_subagent_fork` write (assistant, user, lineage) under the child id
              // THEY generated, before the host creates the session — so a child of ours
              // always has one here, and no queue or call-order guess is involved.
              // The rule engine stays out of it — it would hand the child the default
              // assistant, which is how a review subagent once called itself the parent.
              if (!hasExplicitBinding(sessionId, context?.agent)) {
                // A child started through the STOCK delegation tools carries no assistant:
                // those tools cannot say who the child is. Leaving it with no persona at
                // all is what invites a model to invent a name, so it inherits the prompt
                // of the session that started it instead.
                const parentSession = parentIdOf(context?.agent);
                const inherited = parentSession === null ? null : promptFor(parentSession, null);
                sectionStats.lastCall = {
                  ...sectionStats.lastCall,
                  source: inherited === null ? 'child-unbound' : 'child-inherited',
                  chars: inherited?.text.length ?? 0
                };
                return inherited?.text ?? '';
              }
              // A child must render EXACTLY what its root renders: the prompt prefix is
              // the cache key, and one differing character there throws away the whole
              // cached conversation. The child's own persona travels in the task text
              // (written by the delegation tool), not here.
              const binding = store.state.sessions[sessionId] ?? {};
              // ONE source of truth: the binding's `root`.
              //   root present  → the child inherits a conversation; render exactly the
              //                   root's prompt so the whole tree shares one cache prefix;
              //   root absent   → nothing is inherited; the child renders its OWN persona,
              //                   and the task carries no block (written by the tool).
              // A binding from an older build has no root, so its parent stands in.
              const storedRoot = typeof binding.root === 'string' && binding.root !== '' ? binding.root : null;
              const rootSession = storedRoot ?? (binding.needContext === true ? parentIdOf(context?.agent) : null);
              const ownPair = rootSession === null;
              const childRendered = ownPair
                ? promptFor(sessionId, context?.agent, { child: true })
                : promptFor(rootSession, null);
              sectionStats.lastCall = {
                ...sectionStats.lastCall,
                source: childRendered === null ? 'child-unbound' : 'child-root',
                chars: childRendered?.text.length ?? 0
              };
              return childRendered?.text ?? '';
            }
            const rendered = promptFor(sessionId, context?.agent);
            sectionStats.lastCall = { ...sectionStats.lastCall, ...(lastRender.current ?? {}), chars: rendered.text.length };
            sectionStats.chars = rendered.text.length;
            if (rendered.droppedSections.length > 0) {
              log?.warn?.(
                `[dsh-assistants] session=${sessionId} prompt over ${settings.promptLimit} chars, dropped: ${rendered.droppedSections.join(', ')}`
              );
            }
            return rendered.text;
          }
        });
        sectionStats.registered = true;
        disposals.push(() => {
          sectionStats.registered = false;
          try {
            dispose?.();
          } catch {
            // already disposed
          }
        });
      } else {
        log?.warn?.('[dsh-assistants] no systemPrompt service: the persona section is not rendered on this host');
      }

      // Session created: warm the identity up and pin the access mode before the
      // first step, so the very first reply already runs under the right persona.
      if (typeof ctx?.on === 'function') {
        ctx.on('agent/created', ({ agent } = {}) => {
          const sessionId = sessionIdOf(agent);
          if (sessionId === null) return;
          try {
            activeSessions.add(sessionId);
            resolver.invalidate(sessionId);
            applyPermission(sessionId);
          } catch (error) {
            log?.warn?.(`[dsh-assistants] agent/created handling failed: ${error.message}`);
          }
        });
        // The messenger announces a conversation binding before the Session exists:
        // push it into the durable store, no lookup needed. Synchronous, so by the
        // time the prompt is assembled the identity is already known.
        ctx.on('dsh-im/session-pre-bind', (payload) => {
          if (payload === null || typeof payload !== 'object' || typeof payload.sessionId !== 'string') return;
          try {
            identityProxy.remember(payload.sessionId, payload);
          } catch (error) {
            log?.warn?.(`[dsh-assistants] dsh-im/session-pre-bind handling failed: ${error.message}`);
          }
        });
        // The CLI (dshcli plugin) announces sessions it creates: transport 'cli',
        // so rules with `transport: cli` choose the persona pair for command-line runs.
        ctx.on('dshcli/session-bind', (payload) => {
          if (payload === null || typeof payload !== 'object' || typeof payload.sessionId !== 'string') return;
          try {
            identityProxy.remember(payload.sessionId, {
              ...payload,
              transport: typeof payload.transport === 'string' && payload.transport !== '' ? payload.transport : 'cli'
            });
          } catch (error) {
            log?.warn?.(`[dsh-assistants] dshcli/session-bind handling failed: ${error.message}`);
          }
        });
        // The conversation moved to another session, or its binding was cleared.
        // The binding is kept — a scheduled task owning that session still delivers
        // where it always did — but this pair stops claiming the conversation, and
        // the same session in another conversation is left alone.
        ctx.on('dsh-im/session-unbind', (payload) => {
          if (payload === null || typeof payload !== 'object' || typeof payload.sessionId !== 'string') return;
          try {
            identityProxy.supersede(payload.sessionId, payload.conversationKey);
          } catch (error) {
            log?.warn?.(`[dsh-assistants] dsh-im/session-unbind handling failed: ${error.message}`);
          }
        });
        ctx.on('session/disposed', (session) => {
          const sessionId = sessionIdOf(session);
          if (sessionId !== null) {
            activeSessions.delete(sessionId);
            permissionProxy.forget(sessionId);
            resolver.invalidate(sessionId);
            identityProxy.forget(sessionId);
          }
        });
      }

      // Store changes apply immediately: drop the resolution cache and recompute the
      // user-derived default for live sessions. The permission applier preserves a
      // host manual override once it observes one.
      disposals.push(store.onChange(() => {
        resolver.invalidate();
        for (const sessionId of activeSessions) applyPermission(sessionId);
      }));

      disposals.push(() => {
        activeSessions.clear();
        resolver.invalidate();
      });

      // The model-facing tool. `inject` waits for the service instead of asking for
      // it once at apply time, when the host has not mounted its tools yet.
      if (deps.tools === undefined && typeof ctx?.inject === 'function') {
        ctx.inject(['tools'], (toolCtx) => {
          const toolsService = toolCtx?.tools ?? toolCtx?.get?.('tools') ?? null;
          if (toolsService === null || typeof toolsService.register !== 'function') {
            log?.warn?.(`[dsh-assistants] tools service resolved without register(): ${TOOL_NAME} is not available`);
            return;
          }
          const register = () => {
             // Each tool registers on its own: one rejected definition must not
             // take the other tool down with it.
             const unregister = [];
             const definitions = [
               ...memoryToolDefinitions(),
               // Registered even when the host contract is not satisfied yet: the
               // providers appear after this plugin, and the executor re-probes on
               // every call, so the tools answer with a clear error instead of
               // disappearing from the model's list.
               ...delegationToolDefinitions({ execute: delegation })
             ];
             for (const definition of definitions) {
               try {
                 unregister.push(toolsService.register(definition));
               } catch (error) {
                 log?.warn?.(`[dsh-assistants] cannot register ${definition.name}: ${error.message}`);
               }
             }
             return () => {
               for (const dispose of unregister) dispose?.();
             };
           };
          try {
            // Register synchronously when the tools service appears. Some hosts defer
            // effect factories until after the current session assembles its tools;
            // putting registration inside effect() makes the model tools invisible to
            // that first model turn.
            const unregister = register();
            if (typeof toolCtx?.effect === 'function') {
              toolCtx.effect(() => unregister);
            } else {
              disposals.push(unregister);
            }
          } catch (error) {
            log?.warn?.(`[dsh-assistants] cannot register model tools: ${error.message}`);
          }
        });
      } else {
        log?.warn?.(`[dsh-assistants] cannot wait for the tools service: ${TOOL_NAME} is not available`);
      }

      // The HTTP surface rides the host's own /api channel, which admits only an
      // authenticated owner — the same gate /api/settings sits behind. A bare prefix
      // on the web server would answer the whole internet, and that is not a decision
      // a persona plugin gets to make. The connection service appears after the
      // plugin, so waiting for it is the only way the routes exist at all.
      if (deps.connection === undefined && typeof ctx?.inject === 'function') {
        ctx.inject(['connection'], (connCtx) => {
          const connection = connCtx?.connection ?? connCtx?.get?.('connection') ?? null;
          if (connection === null || typeof connection.fetch?.register !== 'function') {
            log?.warn?.('[dsh-assistants] connection resolved without fetch.register(): the HTTP routes are not served');
            return;
          }
          const register = () => registerRoutes(connection, routes);
          if (typeof connCtx?.effect === 'function') {
            connCtx.effect(() => {
              const disposers = register();
              return () => {
                for (const dispose of disposers) {
                  try {
                    dispose?.();
                  } catch {
                    // already unregistered
                  }
                }
              };
            });
          } else {
            const disposers = register();
            disposals.push(() => {
              for (const dispose of disposers) {
                try {
                  dispose?.();
                } catch {
                  // already unregistered
                }
              }
            });
          }
        });
      } else {
        log?.warn?.('[dsh-assistants] no connection service: the HTTP routes are not served on this host');
      }

      return () => {
        for (const dispose of disposals.reverse()) {
          try {
            dispose();
          } catch {
            // keep tearing down
          }
        }
        summaryQueue.stop?.();
        store.stop();
        identity.stop();
      };
    },

    /** Detach watchers (tests, profile reload). */
    stop() {
      store.stop();
      identityProxy.stop();
    }
  };

  return plugin;
}

/** Cordis entry point. */
export function apply(ctx, config = {}) {
  return createPlugin(config).mount(ctx);
}


