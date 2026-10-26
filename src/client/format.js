// Pure helpers for the client half: no React, no DOM, no fetch.
//
// Everything here is imported by the components and by the unit tests, which is
// the point: rule validation, payload assembly and link parsing are exactly the
// parts that break silently in a browser, so they live where `node --test` can
// reach them.

/** Condition fields the form shows. `regexp` is deliberately absent: the engine
 * still supports it, but the interface has no field for it until we decide how it
 * should read. */
export const CONDITION_FIELDS = Object.freeze(['transport', 'bot_id', 'group_id', 'chat_id', 'thread_id', 'sender_id']);

/** Transports the host can actually identify a session by (`describeConversation`,
 * the schedule store, the web shell). Slack, Discord, Matrix and the rest are not
 * here because nothing in the host reports them yet — the engine may learn them
 * later, the form should not offer a guess. */
export const TRANSPORTS = Object.freeze(['im:telegram', 'web', 'cron']);

/** The one transport whose sessions carry a message link worth pasting. */
export const TELEGRAM = 'im:telegram';

/** Whether the message-link box belongs on screen for this transport. */
export function showsMessageLink(transport) {
  return transport === TELEGRAM;
}

/**
 * Which binding conditions make sense for a transport.
 *
 * A web session has no bot, group, chat or sender; a cron task has none either. Only
 * an IM session knows all of them, so showing those fields for `web` would invite
 * people to write conditions that can never match.
 */
export function visibleConditions(transport) {
  if (transport === TELEGRAM) return ['bot_id', 'group_id', 'chat_id', 'thread_id', 'sender_id'];
  return [];
}

/** Access modes, in the order the form offers them. */
export const PERMISSIONS = Object.freeze(['danger-full-access', 'workspace-write', 'read-only']);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Validate one rule as the form holds it.
 *
 * The form keeps conditions as strings because inputs produce strings; this turns
 * them into the shape `POST /__as/save` expects and reports what is wrong in words
 * a person can act on.
 *
 * @param {object} draft `{assign, transport, bot_id, …, regexp}`
 * @returns {{ok: boolean, rule: ?object, errors: string[]}}
 */
export function validateRuleDraft(draft) {
  const value_ = draft !== null && typeof draft === 'object' ? draft : {};
  const value = value_;
  const errors = [];
  const rule = {};

  const assign = text(value.assign);
  if (assign === '') errors.push('rule.assignRequired');
  else if (!ID_PATTERN.test(assign)) errors.push('rule.assignInvalid');
  else rule.assign = assign;

  for (const field of CONDITION_FIELDS) {
    const raw = text(value[field]);
    if (raw === '') continue;
    if (field === 'transport') {
      if (!TRANSPORTS.includes(raw)) errors.push('rule.transportInvalid');
      else rule.transport = raw;
      continue;
    }
    if (field === 'regexp') {
      try {
        // eslint-disable-next-line no-new
        new RegExp(raw);
        rule.regexp = raw;
      } catch {
        errors.push('rule.regexpInvalid');
      }
      continue;
    }
    rule[field] = raw;
  }

  // Fields the form does not show (today: `regexp`) are carried through untouched,
  // so opening a rule in the UI and saving it does not silently drop a condition
  // that somebody wrote earlier. The interface has no field for them yet, but the
  // engine still understands them.
  for (const [key, value] of Object.entries(value_)) {
    if (key === 'assign' || key.startsWith('__')) continue;
    if (CONDITION_FIELDS.includes(key)) continue;
    const raw = text(value);
    if (raw === '') continue;
    if (key === 'regexp') {
      try {
        // eslint-disable-next-line no-new
        new RegExp(raw);
        rule.regexp = raw;
      } catch {
        errors.push('rule.regexpInvalid');
      }
      continue;
    }
    rule[key] = raw;
  }

  return { ok: errors.length === 0, rule: errors.length === 0 ? rule : null, errors };
}

/** Move one entry inside a list; returns a new array, or the same one when it cannot move. */
export function moveItem(list, from, to) {
  const source = Array.isArray(list) ? list : [];
  if (from < 0 || from >= source.length || to < 0 || to >= source.length || from === to) return source;
  const next = source.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Remove one entry by index. */
export function removeItem(list, index) {
  const source = Array.isArray(list) ? list : [];
  if (index < 0 || index >= source.length) return source;
  return source.filter((_entry, at) => at !== index);
}

/** Insert an empty draft rule at the end of the list. */
export function appendRule(list, draft) {
  const source = Array.isArray(list) ? list : [];
  return [...source, draft];
}

/**
 * Read a Telegram message link and pull the chat id out of it.
 *
 * `https://t.me/c/4337494578/1973/1975` is the internal form for a supergroup: the
 * number after `/c/` is the bare id, and the chat id is `-100` + that number.
 * A public link (`t.me/somechannel/12`) carries only a username, which is not a
 * chat id, so it is refused rather than guessed.
 *
 * @param {string} link
 * @returns {{ok: boolean, chatId?: string, threadId?: string, reason?: string}}
 */
export function parseChatLink(link) {
  const raw = text(link);
  if (raw === '') return { ok: false, reason: 'link.empty' };
  let url;
  try {
    url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return { ok: false, reason: 'link.invalid' };
  }
  const host = url.hostname.replace(/^www\./, '');
  if (host !== 't.me' && host !== 'telegram.me') return { ok: false, reason: 'link.notTelegram' };
  const parts = url.pathname.split('/').filter((part) => part !== '');
  if (parts[0] === 'c' && parts.length >= 3) {
    const bare = parts[1];
    if (!/^\d+$/.test(bare)) return { ok: false, reason: 'link.invalid' };
    const chatId = `-100${bare}`;
    const threadId = parts[2];
    return {
      ok: true,
      chatId,
      threadId: /^\d+$/.test(threadId) ? threadId : undefined
    };
  }
  if (parts.length >= 2) return { ok: false, reason: 'link.publicChannel' };
  return { ok: false, reason: 'link.invalid' };
}

/** Human-readable label for a persona in pickers and tables. */
export function personaLabel(persona) {
  if (persona === null || persona === undefined) return '';
  const icon = text(persona.icon);
  const name = text(persona.name) || text(persona.id);
  return icon === '' ? name : `${icon} ${name}`;
}

/**
 * The payload `POST /__as/save` expects, built from the editor state.
 * Only the slices a screen actually owns are sent, so two screens saving at once
 * do not overwrite each other's work.
 */
export function buildSavePayload({ assistants, users, rules, defaults } = {}) {
  const payload = {};
  if (Array.isArray(assistants)) {
    payload.assistants = assistants.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      icon: text(entry.icon),
      prompt: typeof entry.prompt === 'string' ? entry.prompt : ''
    }));
  }
  if (Array.isArray(users)) {
    payload.users = users.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      prompt: typeof entry.prompt === 'string' ? entry.prompt : '',
      permission: text(entry.permission) === '' ? null : text(entry.permission)
    }));
  }
  if (rules !== undefined && rules !== null && typeof rules === 'object') {
    payload.rules = {
      assistants: Array.isArray(rules.assistants) ? rules.assistants : [],
      users: Array.isArray(rules.users) ? rules.users : []
    };
  }
  if (defaults !== undefined && defaults !== null && typeof defaults === 'object') {
    payload.defaults = {
      assistant: text(defaults.assistant) === '' ? null : text(defaults.assistant),
      user: text(defaults.user) === '' ? null : text(defaults.user)
    };
  }
  return payload;
}

/** New persona id: readable prefix plus a short random tail. */
export function newPersonaId(prefix, taken = []) {
  const used = new Set(Array.isArray(taken) ? taken : []);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}

/**
 * Copy a persona under a fresh id. The copy keeps everything a person would want
 * (prompt, facts, access mode) and only changes the identity.
 */
export function duplicatePersona(persona, taken = [], suffix = 'copy') {
  const source = persona ?? {};
  const prefix = (text(source.id) || 'x').replace(/[^A-Za-z0-9_-].*$/, '').slice(0, 40) || 'x';
  const base = `${prefix}-copy`;
  const used = new Set(Array.isArray(taken) ? taken : []);
  let id = base;
  for (let attempt = 1; used.has(id) && attempt < 100; attempt += 1) id = `${base}-${attempt}`;
  return {
    ...source,
    id,
    name: `${text(source.name) || prefix} (${suffix})`
  };
}

/** Fill one persona from the template, keeping its id (and nothing else). */
export function restoreFromTemplate(persona, template) {
  const current = persona ?? {};
  const source = template ?? {};
  return {
    id: current.id,
    name: text(source.name),
    ...(source.icon !== undefined ? { icon: text(source.icon) } : {}),
    prompt: typeof source.prompt === 'string' ? source.prompt : '',
    ...(source.permission !== undefined ? { permission: text(source.permission) || null } : {})
  };
}

/**
 * What an export file contains: personas and the rules that place them. Sessions,
 * overrides and memory stay on the host — an export is configuration, not state.
 */
export function exportPayload(state) {
  const value = state ?? {};
  return {
    format: 'dsh-assistants',
    version: 1,
    exportedAt: new Date().toISOString(),
    assistants: Array.isArray(value.assistants) ? value.assistants : [],
    users: Array.isArray(value.users) ? value.users : [],
    rules: {
      assistants: Array.isArray(value.rules?.assistants) ? value.rules.assistants : [],
      users: Array.isArray(value.rules?.users) ? value.rules.users : []
    },
    defaults: {
      assistant: value.defaults?.assistant ?? null,
      user: value.defaults?.user ?? null
    }
  };
}

/**
 * Read an export file back. Anything that is not this plugin's configuration is
 * refused with a reason instead of being half-applied.
 */
export function parseImport(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, reason: 'import.empty' };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'import.notJson' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'import.notObject' };
  }
  if (parsed.format !== undefined && parsed.format !== 'dsh-assistants') {
    return { ok: false, reason: 'import.foreign' };
  }
  const assistants = Array.isArray(parsed.assistants) ? parsed.assistants : null;
  const users = Array.isArray(parsed.users) ? parsed.users : null;
  if (assistants === null && users === null) return { ok: false, reason: 'import.nothing' };
  return {
    ok: true,
    value: {
      assistants: assistants ?? undefined,
      users: users ?? undefined,
      rules:
        parsed.rules !== undefined && parsed.rules !== null
          ? {
              assistants: Array.isArray(parsed.rules.assistants) ? parsed.rules.assistants : [],
              users: Array.isArray(parsed.rules.users) ? parsed.rules.users : []
            }
          : undefined,
      defaults:
        parsed.defaults !== undefined && parsed.defaults !== null
          ? { assistant: parsed.defaults.assistant ?? null, user: parsed.defaults.user ?? null }
          : undefined
    }
  };
}
