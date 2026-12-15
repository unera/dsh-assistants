// What this plugin can actually see on the host.
//
// Guessing service names wasted two rounds: `dshIm` and `webServer` are only visible
// to a context that declared them, and `llm` may not exist in this build at all. The
// answer belongs in `/__as/diag`, not in a hypothesis.

/** Names worth probing: the ones this plugin wants, and the ones it already uses. */
export const SERVICE_CANDIDATES = Object.freeze([
  'llm',
  'model',
  'modelCatalog',
  'agentRuntime',
  'agentDefaultModel',
  'agentLoop',
  'tools',
  'systemPrompt',
  'subagents',
  'sessions',
  'webServer',
  'permissionPresets',
  'dshIm',
  'schedule',
  'settings',
  'logger'
]);

function describe(value) {
  if (value === null || value === undefined) return 'absent';
  if (typeof value === 'function') return 'function';
  if (typeof value === 'object') return 'object';
  return typeof value;
}

/**
 * Probe a context for each candidate, without calling anything that might have side
 * effects: only property access and `get()`.
 *
 * @param {object} ctx the context this plugin was mounted with
 * @returns {{candidates: Array<{name, get, property, kind}>, contextKeys: string[], rootKeys: string[]}}
 */
export function probeServices(ctx) {
  const candidates = [];
  for (const name of SERVICE_CANDIDATES) {
    let viaGet = 'absent';
    let viaProperty = 'absent';
    try {
      if (typeof ctx?.get === 'function') viaGet = describe(ctx.get(name));
    } catch {
      viaGet = 'error';
    }
    try {
      viaProperty = describe(ctx?.[name]);
    } catch {
      viaProperty = 'error';
    }
    candidates.push({ name, get: viaGet, property: viaProperty, kind: viaGet !== 'absent' ? viaGet : viaProperty });
  }
  // Reading a service off the context can throw before any guard runs: cordis 0.2.3
  // refuses `ctx.root` and `ctx.fiber` without a matching inject declaration. The
  // getter must sit inside the try, or the whole probe (and `/diag`) becomes a 400 —
  // which is exactly how both message heads lost their persona.
  const safeProp = (name) => {
    try {
      return ctx?.[name];
    } catch {
      return undefined;
    }
  };
  const safeKeys = (value) => {
    try {
      return value !== null && typeof value === 'object' ? Object.keys(value).slice(0, 60) : [];
    } catch {
      return [];
    }
  };
  return {
    candidates,
    // For the two services the summariser needs, the details that decide the call:
    // which methods exist, what the object looks like, and what route it resolves to.
    llm: detailsOf(safeGet(ctx, 'llm')),
    agentDefaultModel: detailsOf(safeGet(ctx, 'agentDefaultModel')),
    contextKeys: safeKeys(ctx),
    rootKeys: safeKeys(safeProp('root')),
    fiberKeys: safeKeys(safeProp('fiber'))
  };
}

function safeGet(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : ctx?.[name];
  } catch {
    return null;
  }
}

/** Methods and keys of a service, and for the model service the current selection. */
export function detailsOf(service) {
  if (service === null || service === undefined) return { present: false };
  const methods = {};
  for (const name of ['stream', 'complete', 'chat', 'run', 'currentSelection', 'current', 'list']) {
    methods[name] = typeof service[name] === 'function';
  }
  let keys = [];
  try {
    keys = Object.keys(service).slice(0, 40);
  } catch {
    keys = [];
  }
  let selection = null;
  try {
    if (typeof service.currentSelection === 'function') {
      const value = service.currentSelection();
      selection = value === null || value === undefined ? null : { ...value };
    }
  } catch (error) {
    selection = { error: String(error?.message ?? error) };
  }
  return { present: true, methods, keys, selection };
}

/** True when some candidate answers with a callable/`object` under any shape. */
export function hasService(probe, name) {
  const entry = (probe?.candidates ?? []).find((row) => row.name === name);
  return entry !== undefined && entry.kind !== 'absent' && entry.kind !== 'error';
}
