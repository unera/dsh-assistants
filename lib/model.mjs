// Shape of the plugin state and the validation applied to everything that comes
// from disk, from the HTTP routes or from a hand-edited file.
//
// The rule of this module: never throw on bad input. Callers get a normalized
// value plus a list of human-readable problems, and decide what to skip. A typo
// in one persona must not take the whole plugin down.

export const STATE_VERSION = 1;

export const PERMISSIONS = Object.freeze(['danger-full-access', 'workspace-write', 'read-only']);

export const TRANSPORTS = Object.freeze(['web', 'im', 'cron', 'cli', 'unknown']);

/** Condition keys a rule may carry, in the order they are documented. */
export const CONDITION_KEYS = Object.freeze([
  'transport',
  'bot_id',
  'group_id',
  'chat_id',
  'thread_id',
  'sender_id',
  'regexp'
]);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** What decides a delegated child's model: the panel policy. */
export const MODEL_POLICIES = Object.freeze(['inherit', 'card', 'advanced', 'simple']);

/** The two model slots an assistant can be assigned. */
export const MODEL_TIERS = Object.freeze(['advanced', 'simple']);

/**
 * Coerce one assistant's `model` field: a tier, or null for "not assigned".
 *
 * @param {unknown} value raw field from disk or from the card
 * @returns {?string} the tier, or null
 */
export function normalizeModelTier(value) {
  return typeof value === 'string' && MODEL_TIERS.includes(value) ? value : null;
}

/**
 * One (provider, model, effort) slot. Empty strings mean "not chosen yet": a
 * half-filled panel is a blank slot, not an error, so delegation keeps working.
 *
 * @param {unknown} raw
 * @returns {{provider: string, model: string, effort: string}} the route
 */
export function normalizeModelRoute(raw) {
  const value = isObject(raw) ? raw : {};
  return {
    provider: text(value.provider, 120).trim(),
    model: text(value.model, 200).trim(),
    effort: text(value.effort, 120).trim()
  };
}

/**
 * The panel's model settings: which policy picks a child's model, and the two slots
 * the policies can point at.
 *
 * @param {unknown} raw
 * @returns {{policy: string, advanced: object, simple: object}} normalized settings
 */
export function normalizeModelSettings(raw) {
  const value = isObject(raw) ? raw : {};
  const policy = MODEL_POLICIES.includes(value.policy) ? value.policy : 'inherit';
  return {
    policy,
    advanced: normalizeModelRoute(value.advanced),
    simple: normalizeModelRoute(value.simple)
  };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const text = (value, max = 20000) => (typeof value === 'string' ? value.slice(0, max) : '');

/** Normalize one optional role and a comma-separated alias line. */
export function normalizeAliases(value) {
  const seen = new Set();
  return text(value, 1000)
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .filter((part) => {
      const key = part.toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(', ');
}

export function effectiveRole(persona) {
  const role = text(persona?.role, 120).trim();
  return role !== '' ? role : text(persona?.name, 120).trim();
}

export function effectiveAliases(persona) {
  const aliases = normalizeAliases(persona?.aliases);
  return aliases !== '' ? aliases : text(persona?.name, 120).trim();
}

function optionalPersonaFields(value) {
  const role = text(value.role, 120).trim();
  const aliases = normalizeAliases(value.aliases);
  return {
    ...(role === '' ? {} : { role }),
    ...(aliases === '' ? {} : { aliases })
  };
}

/** Fold a legacy second text field (`notes`, `facts`) into the prompt. */
function mergeNotes(prompt, notes) {
  const head = prompt.trimEnd();
  const tail = notes.trim();
  if (tail === '') return prompt;
  if (head === '') return tail;
  return `${head}\n\n${tail}`;
}

/** One assistant persona: a single block of text, plus its icon.
 *
 * `notes` used to be a second field next to `prompt`; two fields about the same
 * thing only made people guess which one to fill. Old files still carry it, so the
 * reader folds it into the prompt and the writer never emits it again. */
export function normalizeAssistant(raw, where = 'assistant') {
  const problems = [];
  const value = isObject(raw) ? raw : {};
  const id = text(value.id, 64).trim();
  if (!ID_PATTERN.test(id)) problems.push(`${where}.id is not a valid id`);
  const name = text(value.name, 120).trim() || id || 'assistant';
  const icon = text(value.icon, 16).trim();
  // The model slot is the ASSISTANT's own choice; the panel policy decides whether it
  // is used. "Not assigned" is the absence of the field, not a value.
  const model = normalizeModelTier(value.model);
  return {
    value: {
      id,
      name,
      icon,
      ...(model === null ? {} : { model }),
      ...optionalPersonaFields(value),
      prompt: mergeNotes(text(value.prompt), text(value.notes))
    },
    problems
  };
}

/** One virtual user: one block of text, plus the access mode.
 *
 * `facts` used to be a separate structured field; it is now folded into the prompt
 * on read for the same reason `notes` was: two fields about the same person only
 * made people guess which one to fill. */
export function normalizeUser(raw, where = 'user') {
  const problems = [];
  const warnings = [];
  const value = isObject(raw) ? raw : {};
  const id = text(value.id, 64).trim();
  if (!ID_PATTERN.test(id)) problems.push(`${where}.id is not a valid id`);
  const name = text(value.name, 120).trim() || id || 'user';
  const icon = text(value.icon, 16).trim();
  let permission = null;
  if (value.permission !== undefined && value.permission !== null && value.permission !== '') {
    if (!PERMISSIONS.includes(value.permission)) {
      // A bad preset is a typo in one field, not a reason to lose the persona:
      // the user stays, the mode falls back to "leave the session alone".
      warnings.push(`${where}.permission "${String(value.permission)}" is not one of ${PERMISSIONS.join(', ')}`);
    } else {
      permission = value.permission;
    }
  }
  return {
    value: {
      id,
      name,
      icon,
      ...optionalPersonaFields(value),
      prompt: mergeNotes(text(value.prompt), text(value.facts)),
      permission
    },
    problems,
    warnings
  };
}

/**
 * One matching rule: a set of conditions plus `assign`.
 *
 * Every condition that is present must hold. A condition whose value the session
 * does not carry (say `bot_id` on a web session) makes the rule not match — that
 * is the whole point of "the session has no such field".
 */
export function normalizeRule(raw, where = 'rule') {
  const problems = [];
  const value = isObject(raw) ? raw : {};
  const assign = text(value.assign, 64).trim();
  if (assign === '') problems.push(`${where}.assign is required`);
  const conditions = {};
  for (const key of CONDITION_KEYS) {
    const given = value[key];
    if (given === undefined || given === null) continue;
    if (key === 'regexp') {
      const source = text(given, 400).trim();
      if (source === '') {
        problems.push(`${where}.regexp is empty`);
        continue;
      }
      try {
        conditions.regexp = new RegExp(source);
      } catch (error) {
        problems.push(`${where}.regexp is not a valid regular expression: ${error.message}`);
      }
      continue;
    }
    const scalar = typeof given === 'number' ? String(given) : text(given, 200).trim();
    if (scalar === '') {
      problems.push(`${where}.${key} is empty`);
      continue;
    }
    conditions[key] = scalar;
  }
  const conditionCount = Object.keys(conditions).length;
  // The normalized rule keeps its conditions twice: `conditions` for matching and
  // the flat fields for the file. Without the flat copy a re-normalization (every
  // save does one) would read a rule with no conditions and silently turn it into
  // the axis default.
  const flat = {};
  for (const key of CONDITION_KEYS) {
    const given = value[key];
    if (given === undefined || given === null) continue;
    if (key === 'regexp') {
      const source = text(given, 400).trim();
      if (conditions.regexp !== undefined && source !== '') flat.regexp = source;
      continue;
    }
    const scalar = typeof given === 'number' ? String(given) : text(given, 200).trim();
    if (scalar === '') continue;
    flat[key] = scalar;
  }
  return {
    value: {
      ...flat,
      assign,
      conditions,
      /** A rule with no conditions is the axis default. */
      isDefault: conditionCount === 0,
      /** Kept for the log line and for the card: which conditions decided it. */
      description: conditionCount === 0 ? 'default' : describeConditions(value, conditions)
    },
    problems
  };
}

function describeConditions(raw, normalized) {
  const parts = [];
  for (const key of CONDITION_KEYS) {
    if (key === 'regexp' && normalized.regexp) parts.push(`regexp=${normalized.regexp.source}`);
    else if (normalized[key] !== undefined) parts.push(`${key}=${normalized[key]}`);
    else if (key === 'regexp' && typeof raw.regexp === 'string') parts.push(`regexp=${raw.regexp}`);
  }
  return parts.join(' ');
}

/**
 * Which (provider, model, effort) a delegated child should run on.
 *
 * The panel decides: `inherit` says nothing at all (the child keeps the caller's
 * route, which is the host default), `card` reads the assistant's own `model` field,
 * and the two explicit policies apply one tier to every assistant. A tier whose route
 * is not filled in is "not assigned" rather than an error — a half-configured panel
 * must not break delegation.
 *
 * @param {object} options
 * @param {object} [options.models] the panel's `models` settings
 * @param {?object} [options.assistant] the assistant the child plays
 * @returns {?{ tier: string, provider: string, model: string, reasoningEffort: ?string }} the route
 */
export function resolveAssistantModel({ models, assistant } = {}) {
  const settings = models !== null && typeof models === 'object' ? models : {}
  const policy = MODEL_POLICIES.includes(settings.policy) ? settings.policy : 'inherit'
  if (policy === 'inherit') return null
  // No assistant, no assignment: the panel assigns models TO assistants, and a session
  // that deliberately runs without a persona is not one. Without this the explicit
  // policies would hand a model to a child launched with `assistant: null`.
  if (assistant === null || assistant === undefined) return null
  const tier = policy === 'card' ? normalizeModelTier(assistant.model) : policy
  if (tier === null) return null
  const route = settings[tier] !== null && typeof settings[tier] === 'object' ? settings[tier] : {}
  const provider = typeof route.provider === 'string' ? route.provider.trim() : ''
  const model = typeof route.model === 'string' ? route.model.trim() : ''
  if (provider === '' || model === '') return null
  const effort = typeof route.effort === 'string' ? route.effort.trim() : ''
  return {
    tier,
    provider,
    model,
    ...effort === '' ? {} : { reasoningEffort: effort }
  }
}

/** Whole-state normalization: what the store keeps and what the prompt reads. */
export function normalizeState(raw) {
  const problems = [];
  const value = isObject(raw) ? raw : {};

  const assistants = [];
  const assistantIds = new Set();
  for (const [index, entry] of (Array.isArray(value.assistants) ? value.assistants : []).entries()) {
    const { value: assistant, problems: entryProblems } = normalizeAssistant(entry, `assistants[${index}]`);
    problems.push(...entryProblems);
    if (entryProblems.length > 0) continue;
    if (assistantIds.has(assistant.id)) {
      problems.push(`assistants[${index}].id "${assistant.id}" is duplicated`);
      continue;
    }
    assistantIds.add(assistant.id);
    assistants.push(assistant);
  }

  const users = [];
  const userIds = new Set();
  for (const [index, entry] of (Array.isArray(value.users) ? value.users : []).entries()) {
    const { value: user, problems: entryProblems, warnings } = normalizeUser(entry, `users[${index}]`);
    problems.push(...warnings, ...entryProblems);
    if (entryProblems.length > 0) continue;
    if (userIds.has(user.id)) {
      problems.push(`users[${index}].id "${user.id}" is duplicated`);
      continue;
    }
    userIds.add(user.id);
    users.push(user);
  }

  const rules = { assistants: [], users: [] };
  for (const axis of ['assistants', 'users']) {
    const source = isObject(value.rules) && Array.isArray(value.rules[axis]) ? value.rules[axis] : [];
    for (const [index, entry] of source.entries()) {
      const { value: rule, problems: ruleProblems } = normalizeRule(entry, `rules.${axis}[${index}]`);
      problems.push(...ruleProblems);
      if (ruleProblems.length > 0) continue;
      const known = axis === 'assistants' ? assistantIds : userIds;
      if (!known.has(rule.assign)) {
        problems.push(`rules.${axis}[${index}].assign "${rule.assign}" does not exist`);
        continue;
      }
      rules[axis].push(rule);
    }
  }

  const defaults = isObject(value.defaults) ? value.defaults : {};
  const defaultAssistant = text(defaults.assistant, 64).trim() || null;
  const defaultUser = text(defaults.user, 64).trim() || null;
  if (defaultAssistant !== null && !assistantIds.has(defaultAssistant)) {
    problems.push(`defaults.assistant "${defaultAssistant}" does not exist`);
  }
  if (defaultUser !== null && !userIds.has(defaultUser)) {
    problems.push(`defaults.user "${defaultUser}" does not exist`);
  }

  const sessions = {};
  if (isObject(value.sessions)) {
    for (const [sessionId, entry] of Object.entries(value.sessions)) {
      if (!isObject(entry)) continue;
      const picked = {};
      const assistant = text(entry.assistant, 64).trim();
      const user = text(entry.user, 64).trim();
      if (assistant !== '' && assistantIds.has(assistant)) picked.assistant = assistant;
      if (user !== '' && userIds.has(user)) picked.user = user;
      // Where the binding came from: chosen in the pickers, taken from the rules, set
      // by hand, inherited by a selected subagent, or written by an older build.
      const source = text(entry.source, 16).trim();
      picked.source = ['picker', 'rules', 'manual', 'subagent'].includes(source) ? source : 'manual';
      // Delegation lineage: the session that started this child and the ROOT of the
      // tree it belongs to. The root decides the child's system prompt, and keeping it
      // on the row means no walk up the chain on every prompt assembly.
      const parent = text(entry.parent, 128).trim();
      const root = text(entry.root, 128).trim();
      if (parent !== '') picked.parent = parent;
      if (root !== '') picked.root = root;
      const kind = text(entry.kind, 16).trim();
      if (kind === 'fork' || kind === 'spawn') picked.kind = kind;
      if (entry.needContext === true) picked.needContext = true;
      // "Chosen: none" is a decision that has to survive a round trip.
      if (entry.none === true) picked.none = true;
       if (entry.noneAssistant === true) picked.noneAssistant = true;
       if (entry.noneUser === true) picked.noneUser = true;
      const hasPair = picked.assistant !== undefined || picked.user !== undefined;
       const hasNone = picked.none === true || picked.noneAssistant === true || picked.noneUser === true;
      if (hasPair || hasNone) sessions[String(sessionId)] = picked;
    }
  }

  const memory = {};
  if (isObject(value.memory)) {
    for (const [key, entries] of Object.entries(value.memory)) {
      if (!Array.isArray(entries)) continue;
      const rows = [];
      for (const row of entries) {
        if (!isObject(row)) continue;
        const body = text(row.text, 8000).trim();
        if (body === '') continue;
        rows.push({
          id: text(row.id, 40) || `m-${Math.random().toString(16).slice(2, 10)}`,
          text: body,
          at: Number(row.at) || Date.now()
        });
      }
      if (rows.length > 0) memory[String(key)] = rows;
    }
  }

  // Summaries live beside the raw rows: `rau:` summarises `au:`, `rua:` summarises
  // `ua:`. They carry the count they were built from, so "stale" is a comparison.
  const summaries = {};
  if (isObject(value.summaries)) {
    for (const [key, entry] of Object.entries(value.summaries)) {
      if (!isObject(entry)) continue;
      const body = text(entry.text, 8000).trim();
      if (body === '') continue;
      summaries[String(key)] = {
        text: body,
        at: Number(entry.at) || Date.now(),
        count: Number.isFinite(Number(entry.count)) ? Number(entry.count) : 0,
        // Set when the bucket changed after the summary was written, so the card can
        // show "needs a refresh" without comparing counts in three places.
        stale: entry.stale === true
      };
    }
  }

  return {
    value: {
      version: STATE_VERSION,
      models: normalizeModelSettings(value.models),
      assistants,
      users,
      rules,
      defaults: {
        assistant: defaultAssistant !== null && assistantIds.has(defaultAssistant) ? defaultAssistant : null,
        user: defaultUser !== null && userIds.has(defaultUser) ? defaultUser : null
      },
      sessions,
      memory,
      summaries
    },
    problems
  };
}

/** Find a persona by id, or null. */
export function findById(list, id) {
  if (typeof id !== 'string' || id === '') return null;
  return list.find((entry) => entry.id === id) ?? null;
}
