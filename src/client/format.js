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

/** Access modes, in the order the form offers them. */
export const PERMISSIONS = Object.freeze(['danger-full-access', 'workspace-write', 'read-only']);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export const ICONS = Object.freeze({
  user: Object.freeze(['👤', '🧑', '🧔', '👩', '😎', '👑', '🥷', '🦸', '🎒', '👶']),
  assistant: Object.freeze(['🤖', '🧠', '⚙️', '👾', '⚡️', '🔮', '🛰', '🛸', '🕹', '🛠'])
});

export function randomIcon(kind = 'assistant') {
  const list = ICONS[kind] ?? ICONS.assistant;
  return list[Math.floor(Math.random() * list.length)];
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Keep prompt text byte-for-byte copyable; Markdown is data here, not markup. */
export function copyPromptText(value) {
  return typeof value === 'string' ? value : String(value ?? '');
}

export function nodeKey(entry) {
  return entry?.options?.key ?? entry?.key ?? entry?.props?.key ?? null;
}

export function personaForKind(session, kind = 'assistant') {
  const persona = kind === 'user' ? session?.user : session?.assistant;
  return persona === null || persona === undefined ? null : persona;
}

/**
 * Every IM channel `@xmanrui/dsh-im` implements, with what a rule can bind on and
 * what the channel's own quirks are.
 *
 * Availability is not declared here: a channel appears in the interface only when
 * the host reports a configured bot of that channel (`/__as/bots` →
 * `dshIm.listBots()`). The table only says what a channel's rules can bind on and
 * which quirks its UI has.
 *
 * `link: true` means "a message link can be parsed into chat_id/thread_id". That is a
 * channel quirk, not a generic ability: Telegram has it, the others have their own
 * ways of naming a conversation and no link format we parse.
 */
export const CHANNELS = Object.freeze([
  {
    // A phone that speaks is not an IM channel, but it is a transport a rule can
    // name, and its device is what `bot_id` carries. The value has no `im:` prefix
    // because a voice session announces itself as `transport: "nodes"`.
    value: 'nodes',
    labelKey: 'transport.nodes',
    fields: ['bot_id'],
    link: false,
    nuance: 'device'
  },
  {
    value: 'im:telegram',
    labelKey: 'transport.telegram',
    fields: ['bot_id', 'group_id', 'chat_id', 'thread_id', 'sender_id'],
    link: true,
    nuance: 'messageLink'
  },
  {
    value: 'im:discord',
    labelKey: 'transport.discord',
    fields: ['bot_id', 'group_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'guildChannel'
  },
  {
    value: 'im:slack',
    labelKey: 'transport.slack',
    fields: ['bot_id', 'group_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'workspaceChannel'
  },
  {
    value: 'im:matrix',
    labelKey: 'transport.matrix',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'roomId'
  },
  {
    value: 'im:whatsapp',
    labelKey: 'transport.whatsapp',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'jid'
  },
  {
    value: 'im:email',
    labelKey: 'transport.email',
    fields: ['sender_id'],
    link: false,
    nuance: 'addressOnly'
  },
  {
    value: 'im:imessage',
    labelKey: 'transport.imessage',
    fields: ['sender_id'],
    link: false,
    nuance: 'addressOnly'
  },
  {
    value: 'im:feishu',
    labelKey: 'transport.feishu',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'chatId'
  },
  {
    value: 'im:dingtalk',
    labelKey: 'transport.dingtalk',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'chatId'
  },
  {
    value: 'im:wecom',
    labelKey: 'transport.wecom',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'chatId'
  },
  {
    value: 'im:wecom-app',
    labelKey: 'transport.wecomApp',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'chatId'
  },
  {
    value: 'im:qq',
    labelKey: 'transport.qq',
    fields: ['bot_id', 'group_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'groupChannel'
  },
  {
    value: 'im:weixin',
    labelKey: 'transport.weixin',
    fields: ['bot_id', 'chat_id', 'sender_id'],
    link: false,
    nuance: 'chatId'
  }
]);

/** The non-IM transports the host can name on its own. */
export const HOST_TRANSPORTS = Object.freeze(['web', 'cron', 'cli', 'unknown']);

/** Channels that actually have a configured bot, in table order. */
export function configuredChannels(bots) {
  const present = new Set();
  for (const bot of Array.isArray(bots) ? bots : []) {
    const channel = typeof bot?.channel === 'string' ? bot.channel : '';
    if (channel !== '') present.add(channel);
  }
  return CHANNELS.filter((channel) => present.has(channel.value.replace(/^im:/, ''))).map(
    (channel) => channel.value
  );
}

/** Every transport the host can produce right now: its own, plus live channels. */
export function transportsFor(bots) {
  return [...HOST_TRANSPORTS, ...configuredChannels(bots)];
}

/** Kept for callers that have no bot list: only the host's own transports. */
export const TRANSPORTS = Object.freeze([...HOST_TRANSPORTS]);

/** The one transport whose sessions carry a message link worth pasting. */
export const TELEGRAM = 'im:telegram';

/** Look a channel up by its transport value. */
export function channelOf(value) {
  return CHANNELS.find((channel) => channel.value === value) ?? null;
}

/**
 * Whether the message-link box belongs on screen for this transport: only when the
 * channel declared that it can parse one.
 */
export function showsMessageLink(transport) {
  return channelOf(transport)?.link === true;
}

/**
 * Which binding conditions make sense for a transport.
 *
 * A web session has no bot, group, chat or sender; a cron task has none either. Only
 * an IM session knows them, and each channel knows its own subset.
 */
export function visibleConditions(transport) {
  return channelOf(transport)?.fields ?? [];
}

/**
 * The options of the transport select, in display order: no transport, the host's
 * own transports, then the IM channels that are available today. Values are unique —
 * a select with three identical "Telegram" entries came from labelling every option
 * with the same string.
 */
export function transportOptions(bots = []) {
  // The empty value means "any transport", not "none": a rule without a transport
  // condition matches every transport.
  const rows = [{ value: '', labelKey: 'transport.any' }];
  for (const value of HOST_TRANSPORTS) rows.push({ value, labelKey: `transport.${value}` });
  for (const value of configuredChannels(bots)) {
    const channel = channelOf(value);
    rows.push({ value, labelKey: channel?.labelKey ?? 'common.none' });
  }
  const seen = new Set();
  return rows.filter((row) => {
    if (seen.has(row.value)) return false;
    seen.add(row.value);
    return true;
  });
}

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
      // Any transport the host can name is valid: its own two, or a channel that the
      // table knows (a rule may be saved before that channel's bot is configured).
      const known = HOST_TRANSPORTS.includes(raw) || channelOf(raw) !== null;
      if (!known) errors.push('rule.transportInvalid');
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

  // Anything that does not belong to the chosen transport is dropped here, not only
  // hidden in the form: a leftover `group_id` on a web rule made the rule miss and
  // nothing said why.
  const allowed = new Set(visibleConditions(rule.transport ?? ''));
  for (const key of CONDITION_FIELDS) {
    if (key === 'transport') continue;
    if (allowed.has(key)) continue;
    if (rule[key] !== undefined) delete rule[key];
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
  if (parts[0] !== 'c') {
    // A public link carries only a username, and a username is not an id.
    return parts.length >= 2 ? { ok: false, reason: 'link.publicChannel' } : { ok: false, reason: 'link.invalid' };
  }
  // `t.me/c/<chat>/<msg>` or `t.me/c/<chat>/<thread>/<msg>`.
  const [, bare, ...rest] = parts;
  if (!/^\d+$/.test(bare ?? '')) return { ok: false, reason: 'link.invalid' };
  if (rest.length === 0 || rest.length > 2 || rest.some((part) => !/^\d+$/.test(part))) {
    return { ok: false, reason: 'link.invalid' };
  }
  // A private link always points at a supergroup, whose id is `-100` + the number
  // from the link. The same id is what `describeConversation` reports as `group_id`.
  const id = `-100${bare}`;
  const thread = rest.length === 2 ? rest[0] : null;
  const messageId = rest.length === 2 ? rest[1] : rest[0];
  // `thread 0` is how Telegram names "no topic": then the id belongs to the chat.
  if (thread === '0') return { ok: true, chatId: id, groupId: null, threadId: null, messageId };
  if (thread === null) return { ok: true, groupId: id, chatId: null, threadId: null, messageId };
  return { ok: true, groupId: id, chatId: null, threadId: thread, messageId };
}

/** Rule keys the form keeps for React; they never leave the browser. */
export function withRuleKeys(rules) {
  return (Array.isArray(rules) ? rules : []).map((rule, index) => {
    if (rule !== null && typeof rule === 'object' && typeof rule.__key === 'string') return rule;
    const seed = JSON.stringify(rule ?? null);
    // Stable per object content plus position: two identical rules still get one key each.
    return { ...(rule ?? {}), __key: `r${index}-${seed.length}-${seed.slice(0, 24)}` };
  });
}

/** Drop the form-only keys before anything is sent to the host. */
export function stripRuleKeys(rules) {
  return (Array.isArray(rules) ? rules : []).map((rule) => {
    if (rule === null || typeof rule !== 'object') return rule;
    const copy = { ...rule };
    delete copy.__key;
    delete copy.__linkError;
    return copy;
  });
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
export function buildSavePayload({ assistants, users, rules, defaults, models } = {}) {
  const payload = {};
  if (Array.isArray(assistants)) {
    payload.assistants = assistants.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      icon: text(entry.icon) || randomIcon('assistant'),
      ...(text(entry.role) === '' ? {} : { role: text(entry.role) }),
      ...(text(entry.aliases) === '' ? {} : { aliases: [...new Set(text(entry.aliases).split(',').map((item) => item.trim()).filter(Boolean))].join(', ') }),
      // "Not assigned" travels as the absence of the field, never as an empty string:
      // the host reads `model` as a tier id.
      ...(text(entry.model) === '' ? {} : { model: text(entry.model) }),
      prompt: typeof entry.prompt === 'string' ? entry.prompt : ''
    }));
  }
  if (Array.isArray(users)) {
    payload.users = users.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      prompt: typeof entry.prompt === 'string' ? entry.prompt : '',
      icon: text(entry.icon) || randomIcon('user'),
      ...(text(entry.role) === '' ? {} : { role: text(entry.role) }),
      ...(text(entry.aliases) === '' ? {} : { aliases: [...new Set(text(entry.aliases).split(',').map((item) => item.trim()).filter(Boolean))].join(', ') }),
      permission: text(entry.permission) === '' ? null : text(entry.permission)
    }));
  }
  if (rules !== undefined && rules !== null && typeof rules === 'object') {
    payload.rules = {
      assistants: stripRuleKeys(rules.assistants),
      users: stripRuleKeys(rules.users)
    };
  }
  if (defaults !== undefined && defaults !== null && typeof defaults === 'object') {
    payload.defaults = {
      assistant: text(defaults.assistant) === '' ? null : text(defaults.assistant),
      user: text(defaults.user) === '' ? null : text(defaults.user)
    };
  }
  if (models !== undefined && models !== null && typeof models === 'object') {
    // Whole object: policy plus both slots. A partial merge would leave a route from an
    // older policy alive in the store.
    const route = (value) => ({
      provider: text(value?.provider),
      model: text(value?.model),
      effort: text(value?.effort)
    });
    payload.models = {
      policy: text(models.policy) || 'inherit',
      advanced: route(models.advanced),
      simple: route(models.simple)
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

/**
 * The bot choices for one transport: the configured bots of that channel.
 *
 * A rule's `bot_id` is an internal dsh-im id, so it can only ever be picked from
 * this list — typing it by hand was the bug this replaces.
 */
export function botOptions(bots, transport) {
  const channel = typeof transport === 'string' ? transport.replace(/^im:/, '') : '';
  if (channel === '') return [];
  return (Array.isArray(bots) ? bots : [])
    .filter((bot) => (typeof bot?.channel === 'string' ? bot.channel : '') === channel)
    .map((bot) => ({ value: bot.id, label: bot.label ?? bot.id }));
}

/**
 * Decide where the bot list comes from.
 *
 * The state route normally carries it; when it does not (an older host, or a state
 * cached before the bots were configured) the page asks `/__as/bots` once.
 *
 * @param {object} stateBots `state.bots` as the host sent it, maybe undefined
 * @param {object} fallback `{bots, available}` from the dedicated route, if any
 * @returns {{bots: object[], available: boolean, needsRequest: boolean}}
 */
export function botsForState(stateBots, fallback = null) {
  const fromState = Array.isArray(stateBots?.bots) ? stateBots.bots : [];
  if (fromState.length > 0) {
    return { bots: fromState, available: stateBots?.available !== false, needsRequest: false };
  }
  const extra = Array.isArray(fallback?.bots) ? fallback.bots : [];
  if (extra.length > 0) {
    return { bots: extra, available: fallback?.available !== false, needsRequest: false };
  }
  return { bots: [], available: false, needsRequest: true };
}

/**
 * Which inner panel an assistant card shows right now.
 *
 * One panel at a time: the inactive one is not rendered at all, so nothing from the
 * details form can stay in the flow under the preview.
 */
export function innerPanel(inner, _isUserScreen = false) {
  if (inner === 'preview') return 'preview';
  return inner === 'memory' ? 'memory' : 'details';
}

/** The memory map as the host stores it: pair key -> ordered rows. */
export function memoryPayload(memory) {
  const source = memory !== null && typeof memory === 'object' ? memory : {};
  const out = {};
  for (const [key, rows] of Object.entries(source)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    out[key] = rows.map((row) => ({
      id: typeof row?.id === 'string' ? row.id : undefined,
      text: typeof row?.text === 'string' ? row.text.trim() : '',
      at: Number.isFinite(row?.at) ? row.at : undefined
    }));
  }
  return out;
}

/** Rows of one pair, or an empty list: the page never handles `undefined` rows. */
export function memoryRows(memory, key) {
  const rows = memory !== null && typeof memory === 'object' ? memory[key] : null;
  return Array.isArray(rows) ? rows : [];
}

/** Replace one row's text, keeping its id and position. */
export function editMemoryRow(rows, index, text) {
  const source = Array.isArray(rows) ? rows : [];
  if (index < 0 || index >= source.length) return source;
  return source.map((row, at) => (at === index ? { ...row, text } : row));
}

/** Remove one row. */
export function removeMemoryRow(rows, index) {
  const source = Array.isArray(rows) ? rows : [];
  if (index < 0 || index >= source.length) return source;
  return source.filter((_row, at) => at !== index);
}

/**
 * How the composer pickers behave: editable before the first message, read-only after.
 *
 * The prompt is assembled once the conversation starts, so switching an assistant in
 * an open chat would change the label and nothing else — honest read-only beats a
 * control that lies.
 */
export function pickerMode({ hasMessages = false, promptAttempted = false, unknown = false } = {}) {
  if (promptAttempted === true || hasMessages === true) return 'read';
  if (unknown === true) return 'edit';
  return 'edit';
}

/** Stable non-empty values used by the menu buttons for an explicit empty choice. */
export const PICKER_NONE = Object.freeze({ assistant: 'a-none', user: 'u-none' });

/**
 * Keep an explicit null session choice instead of falling back to the preset.
 * The sentinel is non-empty so a menu item can be selected and persisted.
 */
export function sessionChoice(session, key, fallback = null) {
  if (session !== null && typeof session === 'object') {
    if (session.none === true || session[`none${key[0].toUpperCase()}${key.slice(1)}`] === true) {
      return PICKER_NONE[key];
    }
    if (Object.prototype.hasOwnProperty.call(session, key)) return session[key] ?? PICKER_NONE[key];
  }
  return fallback ?? '';
}

export function pickerValue(value, _key) {
  return value;
}
