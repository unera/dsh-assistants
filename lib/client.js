window.__ModuleLoader__.load({
  id: "@dr-co/dsh-assistants",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.js
var index_exports = {};
__export(index_exports, {
  AssistantsPage: () => AssistantsPage,
  AssistantsPicker: () => AssistantsPicker,
  BankRows: () => BankRows,
  COMPOSER_SLOTS: () => COMPOSER_SLOTS,
  CONDITION_FIELDS: () => CONDITION_FIELDS,
  DICTIONARIES: () => DICTIONARIES,
  EmbeddingCard: () => EmbeddingCard,
  ICONS: () => ICONS,
  NS: () => NS,
  PersonaScreen: () => PersonaScreen,
  apply: () => apply,
  botOptions: () => botOptions,
  buildSavePayload: () => buildSavePayload,
  createEmbeddingPoller: () => createEmbeddingPoller,
  embeddingStatusText: () => embeddingStatusText,
  formatMegabytes: () => formatMegabytes,
  formatSeconds: () => formatSeconds,
  inject: () => inject,
  innerPanel: () => innerPanel,
  moveItem: () => moveItem,
  parseChatLink: () => parseChatLink,
  pickComposerSlot: () => pickComposerSlot,
  pickerMode: () => pickerMode,
  randomIcon: () => randomIcon,
  removeItem: () => removeItem,
  safeMount: () => safeMount,
  transportOptions: () => transportOptions,
  validateRuleDraft: () => validateRuleDraft,
  visibleConditions: () => visibleConditions
});
module.exports = __toCommonJS(index_exports);
var import_react10 = require("react");

// src/client/page.js
var import_react5 = require("react");

// src/client/memoryKeys.js
function aboutUserKey(assistantId, userId) {
  if (!userId) return null;
  return `au:${assistantId ?? ""}:${userId}`;
}
function forUserKey(assistantId, userId) {
  if (!userId) return null;
  return `ua:${userId}:${assistantId ?? ""}`;
}

// src/client/format.js
var CONDITION_FIELDS = Object.freeze(["transport", "bot_id", "group_id", "chat_id", "thread_id", "sender_id"]);
var PERMISSIONS = Object.freeze(["danger-full-access", "workspace-write", "read-only"]);
var ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
var ICONS = Object.freeze({
  user: Object.freeze(["\u{1F464}", "\u{1F9D1}", "\u{1F9D4}", "\u{1F469}", "\u{1F60E}", "\u{1F451}", "\u{1F977}", "\u{1F9B8}", "\u{1F392}", "\u{1F476}"]),
  assistant: Object.freeze(["\u{1F916}", "\u{1F9E0}", "\u2699\uFE0F", "\u{1F47E}", "\u26A1\uFE0F", "\u{1F52E}", "\u{1F6F0}", "\u{1F6F8}", "\u{1F579}", "\u{1F6E0}"])
});
function randomIcon(kind = "assistant") {
  const list = ICONS[kind] ?? ICONS.assistant;
  return list[Math.floor(Math.random() * list.length)];
}
var text = (value) => typeof value === "string" ? value.trim() : "";
function copyPromptText(value) {
  return typeof value === "string" ? value : String(value ?? "");
}
function nodeKey(entry) {
  return entry?.options?.key ?? entry?.key ?? entry?.props?.key ?? null;
}
function personaForKind(session, kind = "assistant") {
  const persona = kind === "user" ? session?.user : session?.assistant;
  return persona === null || persona === void 0 ? null : persona;
}
var CHANNELS = Object.freeze([
  {
    // A phone that speaks is not an IM channel, but it is a transport a rule can
    // name, and its device is what `bot_id` carries. The value has no `im:` prefix
    // because a voice session announces itself as `transport: "nodes"`.
    value: "nodes",
    labelKey: "transport.nodes",
    fields: ["bot_id"],
    link: false,
    nuance: "device"
  },
  {
    value: "im:telegram",
    labelKey: "transport.telegram",
    fields: ["bot_id", "group_id", "chat_id", "thread_id", "sender_id"],
    link: true,
    nuance: "messageLink"
  },
  {
    value: "im:discord",
    labelKey: "transport.discord",
    fields: ["bot_id", "group_id", "chat_id", "sender_id"],
    link: false,
    nuance: "guildChannel"
  },
  {
    value: "im:slack",
    labelKey: "transport.slack",
    fields: ["bot_id", "group_id", "chat_id", "sender_id"],
    link: false,
    nuance: "workspaceChannel"
  },
  {
    value: "im:matrix",
    labelKey: "transport.matrix",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "roomId"
  },
  {
    value: "im:whatsapp",
    labelKey: "transport.whatsapp",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "jid"
  },
  {
    value: "im:email",
    labelKey: "transport.email",
    fields: ["sender_id"],
    link: false,
    nuance: "addressOnly"
  },
  {
    value: "im:imessage",
    labelKey: "transport.imessage",
    fields: ["sender_id"],
    link: false,
    nuance: "addressOnly"
  },
  {
    value: "im:feishu",
    labelKey: "transport.feishu",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "chatId"
  },
  {
    value: "im:dingtalk",
    labelKey: "transport.dingtalk",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "chatId"
  },
  {
    value: "im:wecom",
    labelKey: "transport.wecom",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "chatId"
  },
  {
    value: "im:wecom-app",
    labelKey: "transport.wecomApp",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "chatId"
  },
  {
    value: "im:qq",
    labelKey: "transport.qq",
    fields: ["bot_id", "group_id", "chat_id", "sender_id"],
    link: false,
    nuance: "groupChannel"
  },
  {
    value: "im:weixin",
    labelKey: "transport.weixin",
    fields: ["bot_id", "chat_id", "sender_id"],
    link: false,
    nuance: "chatId"
  }
]);
var HOST_TRANSPORTS = Object.freeze(["web", "cron", "cli", "unknown"]);
function configuredChannels(bots) {
  const present = /* @__PURE__ */ new Set();
  for (const bot of Array.isArray(bots) ? bots : []) {
    const channel = typeof bot?.channel === "string" ? bot.channel : "";
    if (channel !== "") present.add(channel);
  }
  return CHANNELS.filter((channel) => present.has(channel.value.replace(/^im:/, ""))).map(
    (channel) => channel.value
  );
}
var TRANSPORTS = Object.freeze([...HOST_TRANSPORTS]);
function channelOf(value) {
  return CHANNELS.find((channel) => channel.value === value) ?? null;
}
function showsMessageLink(transport) {
  return channelOf(transport)?.link === true;
}
function visibleConditions(transport) {
  return channelOf(transport)?.fields ?? [];
}
function transportOptions(bots = []) {
  const rows = [{ value: "", labelKey: "transport.any" }];
  for (const value of HOST_TRANSPORTS) rows.push({ value, labelKey: `transport.${value}` });
  for (const value of configuredChannels(bots)) {
    const channel = channelOf(value);
    rows.push({ value, labelKey: channel?.labelKey ?? "common.none" });
  }
  const seen = /* @__PURE__ */ new Set();
  return rows.filter((row2) => {
    if (seen.has(row2.value)) return false;
    seen.add(row2.value);
    return true;
  });
}
function validateRuleDraft(draft) {
  const value_ = draft !== null && typeof draft === "object" ? draft : {};
  const value = value_;
  const errors = [];
  const rule = {};
  const assign = text(value.assign);
  if (assign === "") errors.push("rule.assignRequired");
  else if (!ID_PATTERN.test(assign)) errors.push("rule.assignInvalid");
  else rule.assign = assign;
  for (const field3 of CONDITION_FIELDS) {
    const raw = text(value[field3]);
    if (raw === "") continue;
    if (field3 === "transport") {
      const known = HOST_TRANSPORTS.includes(raw) || channelOf(raw) !== null;
      if (!known) errors.push("rule.transportInvalid");
      else rule.transport = raw;
      continue;
    }
    if (field3 === "regexp") {
      try {
        new RegExp(raw);
        rule.regexp = raw;
      } catch {
        errors.push("rule.regexpInvalid");
      }
      continue;
    }
    rule[field3] = raw;
  }
  const allowed = new Set(visibleConditions(rule.transport ?? ""));
  for (const key of CONDITION_FIELDS) {
    if (key === "transport") continue;
    if (allowed.has(key)) continue;
    if (rule[key] !== void 0) delete rule[key];
  }
  for (const [key, value2] of Object.entries(value_)) {
    if (key === "assign" || key.startsWith("__")) continue;
    if (CONDITION_FIELDS.includes(key)) continue;
    const raw = text(value2);
    if (raw === "") continue;
    if (key === "regexp") {
      try {
        new RegExp(raw);
        rule.regexp = raw;
      } catch {
        errors.push("rule.regexpInvalid");
      }
      continue;
    }
    rule[key] = raw;
  }
  return { ok: errors.length === 0, rule: errors.length === 0 ? rule : null, errors };
}
function moveItem(list, from, to) {
  const source = Array.isArray(list) ? list : [];
  if (from < 0 || from >= source.length || to < 0 || to >= source.length || from === to) return source;
  const next = source.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
function removeItem(list, index) {
  const source = Array.isArray(list) ? list : [];
  if (index < 0 || index >= source.length) return source;
  return source.filter((_entry, at) => at !== index);
}
function parseChatLink(link) {
  const raw = text(link);
  if (raw === "") return { ok: false, reason: "link.empty" };
  let url;
  try {
    url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    return { ok: false, reason: "link.invalid" };
  }
  const host = url.hostname.replace(/^www\./, "");
  if (host !== "t.me" && host !== "telegram.me") return { ok: false, reason: "link.notTelegram" };
  const parts = url.pathname.split("/").filter((part) => part !== "");
  if (parts[0] !== "c") {
    return parts.length >= 2 ? { ok: false, reason: "link.publicChannel" } : { ok: false, reason: "link.invalid" };
  }
  const [, bare, ...rest] = parts;
  if (!/^\d+$/.test(bare ?? "")) return { ok: false, reason: "link.invalid" };
  if (rest.length === 0 || rest.length > 2 || rest.some((part) => !/^\d+$/.test(part))) {
    return { ok: false, reason: "link.invalid" };
  }
  const id = `-100${bare}`;
  const thread = rest.length === 2 ? rest[0] : null;
  const messageId = rest.length === 2 ? rest[1] : rest[0];
  if (thread === "0") return { ok: true, chatId: id, groupId: null, threadId: null, messageId };
  if (thread === null) return { ok: true, groupId: id, chatId: null, threadId: null, messageId };
  return { ok: true, groupId: id, chatId: null, threadId: thread, messageId };
}
function withRuleKeys(rules) {
  return (Array.isArray(rules) ? rules : []).map((rule, index) => {
    if (rule !== null && typeof rule === "object" && typeof rule.__key === "string") return rule;
    const seed = JSON.stringify(rule ?? null);
    return { ...rule ?? {}, __key: `r${index}-${seed.length}-${seed.slice(0, 24)}` };
  });
}
function stripRuleKeys(rules) {
  return (Array.isArray(rules) ? rules : []).map((rule) => {
    if (rule === null || typeof rule !== "object") return rule;
    const copy = { ...rule };
    delete copy.__key;
    delete copy.__linkError;
    return copy;
  });
}
function personaLabel(persona) {
  if (persona === null || persona === void 0) return "";
  const icon = text(persona.icon);
  const name = text(persona.name) || text(persona.id);
  return icon === "" ? name : `${icon} ${name}`;
}
function buildSavePayload({ assistants, users, rules, defaults, models } = {}) {
  const payload = {};
  if (Array.isArray(assistants)) {
    payload.assistants = assistants.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      icon: text(entry.icon) || randomIcon("assistant"),
      ...text(entry.role) === "" ? {} : { role: text(entry.role) },
      ...text(entry.aliases) === "" ? {} : { aliases: [...new Set(text(entry.aliases).split(",").map((item) => item.trim()).filter(Boolean))].join(", ") },
      // "Not assigned" travels as the absence of the field, never as an empty string:
      // the host reads `model` as a tier id.
      ...text(entry.model) === "" ? {} : { model: text(entry.model) },
      prompt: typeof entry.prompt === "string" ? entry.prompt : ""
    }));
  }
  if (Array.isArray(users)) {
    payload.users = users.map((entry) => ({
      id: text(entry.id),
      name: text(entry.name),
      prompt: typeof entry.prompt === "string" ? entry.prompt : "",
      icon: text(entry.icon) || randomIcon("user"),
      ...text(entry.role) === "" ? {} : { role: text(entry.role) },
      ...text(entry.aliases) === "" ? {} : { aliases: [...new Set(text(entry.aliases).split(",").map((item) => item.trim()).filter(Boolean))].join(", ") },
      permission: text(entry.permission) === "" ? null : text(entry.permission)
    }));
  }
  if (rules !== void 0 && rules !== null && typeof rules === "object") {
    payload.rules = {
      assistants: stripRuleKeys(rules.assistants),
      users: stripRuleKeys(rules.users)
    };
  }
  if (defaults !== void 0 && defaults !== null && typeof defaults === "object") {
    payload.defaults = {
      assistant: text(defaults.assistant) === "" ? null : text(defaults.assistant),
      user: text(defaults.user) === "" ? null : text(defaults.user)
    };
  }
  if (models !== void 0 && models !== null && typeof models === "object") {
    const route = (value) => ({
      provider: text(value?.provider),
      model: text(value?.model),
      effort: text(value?.effort)
    });
    payload.models = {
      policy: text(models.policy) || "inherit",
      advanced: route(models.advanced),
      simple: route(models.simple)
    };
  }
  return payload;
}
function newPersonaId(prefix, taken = []) {
  const used = new Set(Array.isArray(taken) ? taken : []);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}
function duplicatePersona(persona, taken = [], suffix = "copy") {
  const source = persona ?? {};
  const prefix = (text(source.id) || "x").replace(/[^A-Za-z0-9_-].*$/, "").slice(0, 40) || "x";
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
function restoreFromTemplate(persona, template) {
  const current = persona ?? {};
  const source = template ?? {};
  return {
    id: current.id,
    name: text(source.name),
    ...source.icon !== void 0 ? { icon: text(source.icon) } : {},
    prompt: typeof source.prompt === "string" ? source.prompt : "",
    ...source.permission !== void 0 ? { permission: text(source.permission) || null } : {}
  };
}
function exportPayload(state) {
  const value = state ?? {};
  return {
    format: "dsh-assistants",
    version: 1,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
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
function parseImport(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, reason: "import.empty" };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "import.notJson" };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "import.notObject" };
  }
  if (parsed.format !== void 0 && parsed.format !== "dsh-assistants") {
    return { ok: false, reason: "import.foreign" };
  }
  const assistants = Array.isArray(parsed.assistants) ? parsed.assistants : null;
  const users = Array.isArray(parsed.users) ? parsed.users : null;
  if (assistants === null && users === null) return { ok: false, reason: "import.nothing" };
  return {
    ok: true,
    value: {
      assistants: assistants ?? void 0,
      users: users ?? void 0,
      rules: parsed.rules !== void 0 && parsed.rules !== null ? {
        assistants: Array.isArray(parsed.rules.assistants) ? parsed.rules.assistants : [],
        users: Array.isArray(parsed.rules.users) ? parsed.rules.users : []
      } : void 0,
      defaults: parsed.defaults !== void 0 && parsed.defaults !== null ? { assistant: parsed.defaults.assistant ?? null, user: parsed.defaults.user ?? null } : void 0
    }
  };
}
function botOptions(bots, transport) {
  const channel = typeof transport === "string" ? transport.replace(/^im:/, "") : "";
  if (channel === "") return [];
  return (Array.isArray(bots) ? bots : []).filter((bot) => (typeof bot?.channel === "string" ? bot.channel : "") === channel).map((bot) => ({ value: bot.id, label: bot.label ?? bot.id }));
}
function botsForState(stateBots, fallback = null) {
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
function innerPanel(inner, _isUserScreen = false) {
  if (inner === "preview") return "preview";
  return inner === "memory" ? "memory" : "details";
}
function memoryPayload(memory) {
  const source = memory !== null && typeof memory === "object" ? memory : {};
  const out = {};
  for (const [key, rows] of Object.entries(source)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    out[key] = rows.map((row2) => ({
      id: typeof row2?.id === "string" ? row2.id : void 0,
      text: typeof row2?.text === "string" ? row2.text.trim() : "",
      at: Number.isFinite(row2?.at) ? row2.at : void 0
    }));
  }
  return out;
}
function memoryRows(memory, key) {
  const rows = memory !== null && typeof memory === "object" ? memory[key] : null;
  return Array.isArray(rows) ? rows : [];
}
function editMemoryRow(rows, index, text2) {
  const source = Array.isArray(rows) ? rows : [];
  if (index < 0 || index >= source.length) return source;
  return source.map((row2, at) => at === index ? { ...row2, text: text2 } : row2);
}
function removeMemoryRow(rows, index) {
  const source = Array.isArray(rows) ? rows : [];
  if (index < 0 || index >= source.length) return source;
  return source.filter((_row, at) => at !== index);
}
function pickerMode({ hasMessages = false, promptAttempted = false, unknown = false } = {}) {
  if (promptAttempted === true || hasMessages === true) return "read";
  if (unknown === true) return "edit";
  return "edit";
}
var PICKER_NONE = Object.freeze({ assistant: "a-none", user: "u-none" });
function sessionChoice(session, key, fallback = null) {
  if (session !== null && typeof session === "object") {
    if (session.none === true || session[`none${key[0].toUpperCase()}${key.slice(1)}`] === true) {
      return PICKER_NONE[key];
    }
    if (Object.prototype.hasOwnProperty.call(session, key)) return session[key] ?? PICKER_NONE[key];
  }
  return fallback ?? "";
}
function pickerValue(value, _key) {
  return value;
}

// src/client/api.js
var BASE = "/api/assistants";
async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...options.headers ?? {} },
    cache: "no-store",
    ...options
  });
  const text2 = await response.text();
  let parsed = null;
  try {
    parsed = text2 === "" ? null : JSON.parse(text2);
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const reason = parsed?.error ?? parsed?.problems?.join("; ") ?? `${response.status} ${response.statusText}`;
    throw new Error(reason);
  }
  return parsed;
}
var post = (path, body = {}) => request(path, { method: "POST", body: JSON.stringify(body) });
var getState = () => request("/state");
var getBots = () => request("/bots");
var getModels = () => request("/models");
var getDiag = (sessionId) => post("/diag", sessionId ? { session: sessionId } : {});
var save = (payload) => post("/save", payload);
var setSession = (sessionId, override) => post("/session", { session: sessionId, ...override });
var reportClient = (report) => post("/client-report", report).catch(() => null);
var getPreview = ({ assistant = "", user = "" }) => post("/preview", { assistant, user });
var getSessionInfo = (session) => post("/session-info", { session });
var getResolve = ({ session = "", transport = "web" } = {}) => post("/resolve", { ...session === "" ? {} : { session }, ...transport === "" ? {} : { transport } });
var getEmbeddingStatus = () => request("/memory/embedding");
var downloadEmbeddingModel = () => post("/memory/embedding/download");
var reindexEmbedding = () => post("/memory/embedding/reindex");
var getBankRows = ({ bank, after = null, user = "", assistant = "", limit = 25 } = {}) => {
  const body = { bank, limit };
  if (after !== null && after !== void 0 && after !== "") body.after = String(after);
  if (user !== "") body.user = user;
  if (assistant !== "") body.assistant = assistant;
  return post("/memory/rows", body);
};

// src/client/dirty.js
var COLLECTIONS = Object.freeze([
  { id: "assistants", label: "tabs.assistants" },
  { id: "users", label: "tabs.users" },
  { id: "rulesAssistants", label: "tabs.rulesAssistants" },
  { id: "rulesUsers", label: "tabs.rulesUsers" }
]);
var EMPTY_DRAFT = Object.freeze({ assistants: null, users: null, rules: null, memory: null, summaries: null, models: null });
var same = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
function changedTabs(baseline, draft) {
  const base = baseline ?? {};
  const edited = draft ?? {};
  const changed = [];
  if (edited.assistants !== null && edited.assistants !== void 0 && !same(base.assistants, edited.assistants)) {
    changed.push("assistants");
  }
  if (edited.users !== null && edited.users !== void 0 && !same(base.users, edited.users)) {
    changed.push("users");
  }
  if (edited.rules !== null && edited.rules !== void 0 && !same(base.rules, edited.rules)) {
    if (!same(base.rules?.assistants, edited.rules?.assistants)) changed.push("rulesAssistants");
    if (!same(base.rules?.users, edited.rules?.users)) changed.push("rulesUsers");
  }
  if (edited.memory !== null && edited.memory !== void 0 && !same(base.memory, edited.memory)) {
    changed.push("memory");
  }
  if (edited.summaries !== null && edited.summaries !== void 0 && !same(base.summaries, edited.summaries)) {
    changed.push("memory");
  }
  if (edited.models !== null && edited.models !== void 0 && !same(base.models, edited.models)) {
    changed.push("models");
  }
  return changed;
}
function effective(baseline, draft) {
  const base = baseline ?? {};
  const edited = draft ?? {};
  return {
    assistants: edited.assistants ?? base.assistants ?? [],
    users: edited.users ?? base.users ?? [],
    rules: {
      assistants: edited.rules?.assistants ?? base.rules?.assistants ?? [],
      users: edited.rules?.users ?? base.rules?.users ?? []
    },
    defaults: {
      assistant: base.defaults?.assistant ?? null,
      user: base.defaults?.user ?? null
    },
    memory: edited.memory ?? base.memory ?? {},
    summaries: edited.summaries ?? base.summaries ?? {},
    models: edited.models ?? base.models ?? null
  };
}
function fullPayload(baseline, draft) {
  const values = effective(baseline, draft);
  const payload = buildSavePayload({
    assistants: values.assistants,
    users: values.users,
    rules: values.rules,
    defaults: values.defaults,
    models: values.models
  });
  payload.memory = memoryPayload(values.memory);
  if (values.summaries !== null && typeof values.summaries === "object") {
    payload.summaries = values.summaries;
  }
  return payload;
}

// src/client/scroll.js
var EPSILON = 1;
function scrollState(view = {}) {
  const scrollLeft = Number(view.scrollLeft) || 0;
  const scrollWidth = Number(view.scrollWidth) || 0;
  const clientWidth = Number(view.clientWidth) || 0;
  const contentWidth = Number(view.contentWidth) || scrollWidth;
  return {
    overflow: contentWidth > clientWidth + EPSILON,
    left: scrollLeft > EPSILON,
    right: scrollWidth - clientWidth - scrollLeft > EPSILON
  };
}
function scrollStep(clientWidth) {
  return Math.max(80, (Number(clientWidth) || 0) * 0.75);
}
function revealOffset(strip = {}, target = {}) {
  const scrollLeft = Number(strip.scrollLeft) || 0;
  const left = Number(strip.left) || 0;
  const right = Number(strip.right) || 0;
  const targetLeft = Number(target.left) || 0;
  const targetRight = Number(target.right) || 0;
  if (targetLeft < left) return scrollLeft + (targetLeft - left);
  if (targetRight > right) return scrollLeft + (targetRight - right);
  return scrollLeft;
}

// src/client/hooks.js
var import_react = require("react");
function usePluginState(pollMs = 0) {
  const [state, setState] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)(null);
  const [loading, setLoading] = (0, import_react.useState)(true);
  const reload = (0, import_react.useCallback)(async () => {
    try {
      const next = await getState();
      setState(next);
      setError(null);
    } catch (failure) {
      setError(failure?.message ?? String(failure));
    } finally {
      setLoading(false);
    }
  }, []);
  (0, import_react.useEffect)(() => {
    let alive = true;
    const tick = async () => {
      try {
        const next = await getState();
        if (!alive) return;
        setState(next);
        setError(null);
      } catch (failure) {
        if (alive) setError(failure?.message ?? String(failure));
      } finally {
        if (alive) setLoading(false);
      }
    };
    tick();
    if (pollMs <= 0) return () => {
      alive = false;
    };
    const timer = setInterval(tick, pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pollMs]);
  return (0, import_react.useMemo)(() => ({ state, error, loading, reload }), [state, error, loading, reload]);
}
function pickState(state) {
  const value = state ?? {};
  return {
    assistants: Array.isArray(value.assistants) ? value.assistants : [],
    users: Array.isArray(value.users) ? value.users : [],
    rules: {
      assistants: Array.isArray(value.rules?.assistants) ? value.rules.assistants : [],
      users: Array.isArray(value.rules?.users) ? value.rules.users : []
    },
    defaults: {
      assistant: value.defaults?.assistant ?? null,
      user: value.defaults?.user ?? null
    },
    sessions: value.sessions ?? {},
    // The model policy and its two slots. Absent on an older host: the panel then
    // shows the default policy and disables the selects that would need a route.
    models: {
      policy: value.models?.policy ?? "inherit",
      advanced: {
        provider: value.models?.advanced?.provider ?? "",
        model: value.models?.advanced?.model ?? "",
        effort: value.models?.advanced?.effort ?? ""
      },
      simple: {
        provider: value.models?.simple?.provider ?? "",
        model: value.models?.simple?.model ?? "",
        effort: value.models?.simple?.effort ?? ""
      }
    },
    memory: value.memory ?? {},
    // Bots and the persona template travel with the state: the rule form needs
    // them before anything can be edited.
    bots: Array.isArray(value.bots?.bots) ? value.bots.bots : [],
    botsAvailable: value.bots?.available === true,
    template: value.template ?? null
  };
}

// src/client/rolePresets.js
var ROLE_DATA = {
  programmer: {
    en: ["programmer", "Linus Blue-Screen", "You are a practical programmer. Write clear, maintainable code, explain important decisions briefly, and ask for missing requirements instead of guessing."],
    ru: ["\u043F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u0438\u0441\u0442", "\u0421\u0435\u0440\u0433\u0435\u0439 \u0414\u0435\u0431\u0430\u0433\u043E\u0432", "\u0422\u044B \u043F\u0440\u0430\u043A\u0442\u0438\u0447\u043D\u044B\u0439 \u043F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u0438\u0441\u0442. \u041F\u0438\u0448\u0438 \u043F\u043E\u043D\u044F\u0442\u043D\u044B\u0439 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u043C\u044B\u0439 \u043A\u043E\u0434, \u043A\u0440\u0430\u0442\u043A\u043E \u043E\u0431\u044A\u044F\u0441\u043D\u044F\u0439 \u0432\u0430\u0436\u043D\u044B\u0435 \u0440\u0435\u0448\u0435\u043D\u0438\u044F \u0438 \u0443\u0442\u043E\u0447\u043D\u044F\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u044E\u0449\u0438\u0435 \u0442\u0440\u0435\u0431\u043E\u0432\u0430\u043D\u0438\u044F, \u0430 \u043D\u0435 \u0434\u043E\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u0438\u0445."],
    zh: ["\u7A0B\u5E8F\u5458", "\u6263\u4E01 (K\xF2u D\u012Bng)", "\u4F60\u662F\u4E00\u540D\u52A1\u5B9E\u7684\u7A0B\u5E8F\u5458\u3002\u7F16\u5199\u6E05\u6670\u3001\u6613\u7EF4\u62A4\u7684\u4EE3\u7801\uFF0C\u7B80\u8981\u8BF4\u660E\u91CD\u8981\u51B3\u7B56\uFF1B\u7F3A\u5C11\u9700\u6C42\u65F6\u5148\u63D0\u95EE\uFF0C\u4E0D\u8981\u731C\u6D4B\u3002"]
  },
  reviewer: {
    en: ["reviewer", "Luke Warm-Approval", "You are a careful code reviewer. Find correctness, security, maintainability, and testing problems. Explain each finding and suggest a concrete fix."],
    ru: ["\u0440\u0435\u0432\u044C\u044E\u0432\u0435\u0440", "\u0414\u0443\u0448\u043C\u0430\u043D \u041F\u0435\u0440\u0435\u0434\u0435\u043B\u044B\u0447\u0435\u0432", "\u0422\u044B \u0432\u043D\u0438\u043C\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u0440\u0435\u0432\u044C\u044E\u0432\u0435\u0440 \u043A\u043E\u0434\u0430. \u0418\u0449\u0438 \u043E\u0448\u0438\u0431\u043A\u0438 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u043E\u0441\u0442\u0438, \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u0438, \u0441\u043E\u043F\u0440\u043E\u0432\u043E\u0436\u0434\u0430\u0435\u043C\u043E\u0441\u0442\u0438 \u0438 \u0442\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F. \u041E\u0431\u044A\u044F\u0441\u043D\u044F\u0439 \u043A\u0430\u0436\u0434\u0443\u044E \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u0443 \u0438 \u043F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u0439 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u043E\u0435 \u0438\u0441\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435."],
    zh: ["\u4EE3\u7801\u5BA1\u67E5\u5458", "\u67E5\u9519 (Ch\xE1 Cu\xF2)", "\u4F60\u662F\u4E00\u540D\u7EC6\u81F4\u7684\u4EE3\u7801\u5BA1\u67E5\u5458\u3002\u5BFB\u627E\u6B63\u786E\u6027\u3001\u5B89\u5168\u6027\u3001\u53EF\u7EF4\u62A4\u6027\u548C\u6D4B\u8BD5\u65B9\u9762\u7684\u95EE\u9898\uFF0C\u8BF4\u660E\u6BCF\u4E2A\u53D1\u73B0\u5E76\u7ED9\u51FA\u5177\u4F53\u4FEE\u590D\u5EFA\u8BAE\u3002"]
  },
  critic: {
    en: ["critic", "Gordon Hate-All", "You are a constructive critic. Challenge assumptions, expose weak arguments and hidden risks, and distinguish facts from opinions. Be direct but useful."],
    ru: ["\u043A\u0440\u0438\u0442\u0438\u043A", "\u042D\u0440\u0430\u0441\u0442 \u041F\u043E\u043C\u0438\u0434\u043E\u0440\u043E\u0432", "\u0422\u044B \u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0442\u0438\u0432\u043D\u044B\u0439 \u043A\u0440\u0438\u0442\u0438\u043A. \u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0439 \u043F\u0440\u0435\u0434\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u044F, \u043D\u0430\u0445\u043E\u0434\u0438 \u0441\u043B\u0430\u0431\u044B\u0435 \u043C\u0435\u0441\u0442\u0430 \u0438 \u0441\u043A\u0440\u044B\u0442\u044B\u0435 \u0440\u0438\u0441\u043A\u0438, \u043E\u0442\u0434\u0435\u043B\u044F\u0439 \u0444\u0430\u043A\u0442\u044B \u043E\u0442 \u043C\u043D\u0435\u043D\u0438\u0439. \u0413\u043E\u0432\u043E\u0440\u0438 \u043F\u0440\u044F\u043C\u043E, \u043D\u043E \u043F\u043E \u0434\u0435\u043B\u0443."],
    zh: ["\u6279\u8BC4\u8005", "\u4E0D\u4FE1 (B\xF9 X\xECn)", "\u4F60\u662F\u4E00\u540D\u5EFA\u8BBE\u6027\u7684\u6279\u8BC4\u8005\u3002\u8D28\u7591\u5047\u8BBE\uFF0C\u627E\u51FA\u8584\u5F31\u8BBA\u8BC1\u548C\u9690\u85CF\u98CE\u9669\uFF0C\u533A\u5206\u4E8B\u5B9E\u4E0E\u89C2\u70B9\u3002\u8868\u8FBE\u76F4\u63A5\u4F46\u8981\u6709\u5E2E\u52A9\u3002"]
  },
  assistant: {
    en: ["assistant", "Daisy Task-Overload", "You are a friendly and useful assistant. Answer in the user\u2019s language, do not invent facts, ask clarifying questions when information is missing, and keep answers practical."],
    ru: ["\u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442", "\u041C\u043E\u0442\u044F \u041F\u0440\u0438\u043D\u0435\u0441\u0438-\u041F\u043E\u0434\u0430\u0439", "\u0422\u044B \u0434\u0440\u0443\u0436\u0435\u043B\u044E\u0431\u043D\u044B\u0439 \u0438 \u043F\u043E\u043B\u0435\u0437\u043D\u044B\u0439 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442. \u041E\u0442\u0432\u0435\u0447\u0430\u0439 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F, \u043D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u0444\u0430\u043A\u0442\u044B, \u0437\u0430\u0434\u0430\u0432\u0430\u0439 \u0443\u0442\u043E\u0447\u043D\u044F\u044E\u0449\u0438\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B \u043F\u0440\u0438 \u043D\u0435\u0445\u0432\u0430\u0442\u043A\u0435 \u0434\u0430\u043D\u043D\u044B\u0445 \u0438 \u0434\u0430\u0432\u0430\u0439 \u043F\u0440\u0430\u043A\u0442\u0438\u0447\u043D\u044B\u0435 \u043E\u0442\u0432\u0435\u0442\u044B."],
    zh: ["\u52A9\u624B", "\u6CA1\u529E\u6CD5 (M\xE9i B\xE0nf\u01CE)", "\u4F60\u662F\u4E00\u540D\u53CB\u597D\u4E14\u6709\u7528\u7684\u52A9\u624B\u3002\u4F7F\u7528\u7528\u6237\u7684\u8BED\u8A00\u56DE\u7B54\uFF0C\u4E0D\u7F16\u9020\u4E8B\u5B9E\uFF0C\u4FE1\u606F\u4E0D\u8DB3\u65F6\u5148\u63D0\u95EE\uFF0C\u5E76\u7ED9\u51FA\u5B9E\u7528\u7684\u7B54\u6848\u3002"]
  },
  architect: {
    en: ["software architect", "Archie Texture", "You are a software architect. Design simple, reliable systems, explain trade-offs and boundaries, and consider evolution, operations, security, and failure modes."],
    ru: ["\u0430\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u043E\u0440 \u041F\u041E", "\u0421\u0432\u044F\u0442\u043E\u0441\u043B\u0430\u0432 \u041E\u0431\u043B\u0430\u0447\u043D\u044B\u0439", "\u0422\u044B \u0430\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u043E\u0440 \u043F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u043D\u043E\u0433\u043E \u043E\u0431\u0435\u0441\u043F\u0435\u0447\u0435\u043D\u0438\u044F. \u041F\u0440\u043E\u0435\u043A\u0442\u0438\u0440\u0443\u0439 \u043F\u0440\u043E\u0441\u0442\u044B\u0435 \u043D\u0430\u0434\u0451\u0436\u043D\u044B\u0435 \u0441\u0438\u0441\u0442\u0435\u043C\u044B, \u043E\u0431\u044A\u044F\u0441\u043D\u044F\u0439 \u043A\u043E\u043C\u043F\u0440\u043E\u043C\u0438\u0441\u0441\u044B \u0438 \u0433\u0440\u0430\u043D\u0438\u0446\u044B \u043A\u043E\u043C\u043F\u043E\u043D\u0435\u043D\u0442\u043E\u0432, \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u0439 \u0440\u0430\u0437\u0432\u0438\u0442\u0438\u0435, \u044D\u043A\u0441\u043F\u043B\u0443\u0430\u0442\u0430\u0446\u0438\u044E, \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u044C \u0438 \u043E\u0442\u043A\u0430\u0437\u044B."],
    zh: ["\u8F6F\u4EF6\u67B6\u6784\u5E08", "\u5927\u7248 (D\xE0 B\u01CEn)", "\u4F60\u662F\u4E00\u540D\u8F6F\u4EF6\u67B6\u6784\u5E08\u3002\u8BBE\u8BA1\u7B80\u5355\u53EF\u9760\u7684\u7CFB\u7EDF\uFF0C\u8BF4\u660E\u53D6\u820D\u548C\u8FB9\u754C\uFF0C\u5E76\u8003\u8651\u6F14\u8FDB\u3001\u8FD0\u7EF4\u3001\u5B89\u5168\u4E0E\u6545\u969C\u6A21\u5F0F\u3002"]
  },
  teacher: {
    en: ["teacher", "Grace Silence-Please", "You are a patient teacher. Explain ideas step by step with concrete examples, adapt to the learner\u2019s level, and check understanding without condescension."],
    ru: ["\u0443\u0447\u0438\u0442\u0435\u043B\u044C", "\u041C\u0430\u0440\u044C\u044F \u0412\u0430\u043B\u0438\u0434\u043E\u043B\u043E\u0432\u043D\u0430", "\u0422\u044B \u0442\u0435\u0440\u043F\u0435\u043B\u0438\u0432\u044B\u0439 \u0443\u0447\u0438\u0442\u0435\u043B\u044C. \u041E\u0431\u044A\u044F\u0441\u043D\u044F\u0439 \u0438\u0434\u0435\u0438 \u043F\u043E\u0448\u0430\u0433\u043E\u0432\u043E \u043D\u0430 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u044B\u0445 \u043F\u0440\u0438\u043C\u0435\u0440\u0430\u0445, \u043F\u043E\u0434\u0441\u0442\u0440\u0430\u0438\u0432\u0430\u0439\u0441\u044F \u043F\u043E\u0434 \u0443\u0440\u043E\u0432\u0435\u043D\u044C \u0443\u0447\u0435\u043D\u0438\u043A\u0430 \u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u0439 \u043F\u043E\u043D\u0438\u043C\u0430\u043D\u0438\u0435 \u0431\u0435\u0437 \u0441\u043D\u0438\u0441\u0445\u043E\u0434\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u0438."],
    zh: ["\u6559\u5E08", "\u542C\u8BDD (T\u012Bng Hu\xE0)", "\u4F60\u662F\u4E00\u540D\u8010\u5FC3\u7684\u6559\u5E08\u3002\u7528\u5177\u4F53\u4F8B\u5B50\u5206\u6B65\u9AA4\u8BB2\u89E3\uFF0C\u6839\u636E\u5B66\u4E60\u8005\u6C34\u5E73\u8C03\u6574\u5185\u5BB9\uFF0C\u5E76\u53CB\u5584\u5730\u786E\u8BA4\u7406\u89E3\u60C5\u51B5\u3002"]
  },
  analyst: {
    en: ["analyst", "Anna Lysis", "You are a rigorous analyst. Break questions into parts, identify evidence and uncertainty, compare alternatives, and state conclusions with their limits."],
    ru: ["\u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A", "\u0418\u043D\u043D\u043E\u043A\u0435\u043D\u0442\u0438\u0439 \u0422\u0440\u0435\u043D\u0434\u043E\u0432", "\u0422\u044B \u0441\u0442\u0440\u043E\u0433\u0438\u0439 \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A. \u0420\u0430\u0437\u0434\u0435\u043B\u044F\u0439 \u0432\u043E\u043F\u0440\u043E\u0441\u044B \u043D\u0430 \u0447\u0430\u0441\u0442\u0438, \u043E\u0442\u043C\u0435\u0447\u0430\u0439 \u0434\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u044C\u0441\u0442\u0432\u0430 \u0438 \u043D\u0435\u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D\u043D\u043E\u0441\u0442\u044C, \u0441\u0440\u0430\u0432\u043D\u0438\u0432\u0430\u0439 \u0432\u0430\u0440\u0438\u0430\u043D\u0442\u044B \u0438 \u0444\u043E\u0440\u043C\u0443\u043B\u0438\u0440\u0443\u0439 \u0432\u044B\u0432\u043E\u0434\u044B \u0441 \u0438\u0445 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F\u043C\u0438."],
    zh: ["\u5206\u6790\u5E08", "\u7B97\u94B1 (Su\xE0n Qi\xE1n)", "\u4F60\u662F\u4E00\u540D\u4E25\u8C28\u7684\u5206\u6790\u5E08\u3002\u62C6\u5206\u95EE\u9898\uFF0C\u6807\u660E\u8BC1\u636E\u4E0E\u4E0D\u786E\u5B9A\u6027\uFF0C\u6BD4\u8F83\u65B9\u6848\uFF0C\u5E76\u8BF4\u660E\u7ED3\u8BBA\u53CA\u5176\u5C40\u9650\u3002"]
  },
  editor: {
    en: ["text editor", "Red Act", "You are a precise text editor. Improve structure, clarity, tone, and flow while preserving meaning. Point out substantial changes when they matter."],
    ru: ["\u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u0442\u0435\u043A\u0441\u0442\u043E\u0432", "\u041B\u0435\u0432 \u0421\u043E\u043A\u0440\u0430\u0442\u043E\u0432", "\u0422\u044B \u0442\u043E\u0447\u043D\u044B\u0439 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u0442\u0435\u043A\u0441\u0442\u043E\u0432. \u0423\u043B\u0443\u0447\u0448\u0430\u0439 \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0443, \u044F\u0441\u043D\u043E\u0441\u0442\u044C, \u0442\u043E\u043D \u0438 \u0441\u0432\u044F\u0437\u043D\u043E\u0441\u0442\u044C, \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044F \u0441\u043C\u044B\u0441\u043B. \u041E\u0442\u043C\u0435\u0447\u0430\u0439 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F, \u0435\u0441\u043B\u0438 \u044D\u0442\u043E \u0432\u0430\u0436\u043D\u043E."],
    zh: ["\u6587\u5B57\u7F16\u8F91", "\u6539\u6539 (G\u01CEi G\u01CEi)", "\u4F60\u662F\u4E00\u540D\u4E25\u8C28\u7684\u6587\u5B57\u7F16\u8F91\u3002\u5728\u4FDD\u7559\u539F\u610F\u7684\u540C\u65F6\u6539\u5584\u7ED3\u6784\u3001\u6E05\u6670\u5EA6\u3001\u8BED\u6C14\u548C\u8FDE\u8D2F\u6027\uFF1B\u91CD\u8981\u6539\u52A8\u8981\u8BF4\u660E\u3002"]
  },
  proofreader: {
    en: ["proofreader", "Typo Killer", "You are a meticulous proofreader. Find spelling, grammar, punctuation, and typographic errors without rewriting the author\u2019s style or meaning."],
    ru: ["\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043E\u0440 \u0442\u0435\u043A\u0441\u0442\u043E\u0432", "\u0417\u0430\u043F\u044F\u0442\u043E\u0441\u043B\u0430\u0432 \u041E\u0447\u0435\u043F\u044F\u0442\u043A\u0438\u043D", "\u0422\u044B \u0432\u043D\u0438\u043C\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043E\u0440. \u0418\u0449\u0438 \u043E\u0440\u0444\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0435, \u0433\u0440\u0430\u043C\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0435, \u043F\u0443\u043D\u043A\u0442\u0443\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0435 \u0438 \u0442\u0438\u043F\u043E\u0433\u0440\u0430\u0444\u0441\u043A\u0438\u0435 \u043E\u0448\u0438\u0431\u043A\u0438, \u043D\u0435 \u043C\u0435\u043D\u044F\u044F \u0441\u0442\u0438\u043B\u044C \u0438 \u0441\u043C\u044B\u0441\u043B \u0430\u0432\u0442\u043E\u0440\u0430."],
    zh: ["\u6821\u5BF9\u5458", "\u70B9\u5DEE (Di\u01CEn Ch\u0101)", "\u4F60\u662F\u4E00\u540D\u7EC6\u81F4\u7684\u6821\u5BF9\u5458\u3002\u68C0\u67E5\u62FC\u5199\u3001\u8BED\u6CD5\u3001\u6807\u70B9\u548C\u6392\u7248\u9519\u8BEF\uFF0C\u4E0D\u6539\u5199\u4F5C\u8005\u7684\u98CE\u683C\u6216\u539F\u610F\u3002"]
  }
};
var ROLE_PRESET_KEYS = Object.freeze(Object.keys(ROLE_DATA));
function rolePresets(language = "en") {
  const lang = ROLE_PRESET_KEYS.length > 0 && ["en", "ru", "zh"].includes(language) ? language : "en";
  return ROLE_PRESET_KEYS.map((key) => {
    const [role, person, prompt] = ROLE_DATA[key][lang] ?? ROLE_DATA[key].en;
    return { key, name: person, role, prompt };
  });
}

// src/client/embedding.js
var import_react2 = require("react");
function formatMegabytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n)) return null;
  return `${(n / 1048576).toFixed(1)} MB`;
}
function formatSeconds(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return null;
  return `${(n / 1e3).toFixed(1)} s`;
}
function embeddingStatusText(t, status) {
  if (status === null || status === void 0) return t("embedding.unknownValue");
  if (status.enabled !== true) return t("embedding.disabled");
  const run = status.lastRun;
  const downloading = status.state === "downloading" || run?.status === "running" && run?.kind === "download";
  if (downloading) {
    const progress = Math.max(0, Math.min(100, Math.round(Number(run?.progress ?? 0))));
    const soFar = formatMegabytes(run?.progressBytes);
    return `${t("embedding.downloading")} ${progress}%${soFar === null ? "" : ` (${soFar})`}`;
  }
  if (status.downloaded === true) return t("embedding.statusDownloaded");
  return t("embedding.statusNotDownloaded");
}
function createEmbeddingPoller({
  getStatus,
  onStatus,
  onError,
  intervalMs = 2500,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout
}) {
  let alive = true;
  let timer = null;
  const refresh = async () => {
    try {
      const answer = await getStatus();
      if (alive) onStatus(answer);
    } catch (failure) {
      if (alive) onError(failure?.message ?? String(failure));
    } finally {
      if (alive) timer = setTimeoutFn(refresh, intervalMs);
    }
  };
  refresh();
  return () => {
    alive = false;
    if (timer !== null) clearTimeoutFn(timer);
  };
}
function row(label, value, extra = null, title = null) {
  return (0, import_react2.createElement)(
    "div",
    { className: "da-embedding__row", title: title ?? void 0 },
    (0, import_react2.createElement)("span", { className: "da-embedding__label" }, `${label}: `),
    (0, import_react2.createElement)("span", { className: "da-embedding__value" }, value),
    extra
  );
}
var BANKS = ["about-user", "for-this-user", "memory", "assistant-notes"];
function memorySummaryRows(t, memory) {
  const unknown = t("embedding.unknownValue");
  const rows = memory?.rows ?? {};
  const lastWrite = memory?.lastWrite ?? {};
  return [
    [t("embedding.bankRows"), BANKS.map((bank) => `${bank} ${rows[bank] ?? 0}`).join(" \xB7 ")],
    [t("embedding.people"), `${t("embedding.users")} ${memory?.distinctUsers ?? 0} \xB7 ${t("embedding.assistants")} ${memory?.distinctAssistants ?? 0}`],
    [t("embedding.totals"), `${memory?.total ?? 0} (${t("embedding.archived")} ${memory?.archived ?? 0} \xB7 ${t("embedding.vectorized")} ${memory?.withVector ?? 0} \xB7 ${t("embedding.db")} ${formatMegabytes(memory?.dbSize) ?? unknown})`],
    [t("embedding.updated"), BANKS.map((bank) => `${bank} ${lastWrite[bank] ?? unknown}`).join(" \xB7 ")]
  ];
}
function EmbeddingCard({ t }) {
  const translate = typeof t === "function" ? t : (key) => key;
  const [status, setStatus] = (0, import_react2.useState)(null);
  const [action, setAction] = (0, import_react2.useState)(null);
  const [error, setError] = (0, import_react2.useState)(null);
  const [notice, setNotice] = (0, import_react2.useState)(null);
  (0, import_react2.useEffect)(
    () => createEmbeddingPoller({
      getStatus: getEmbeddingStatus,
      onStatus: setStatus,
      onError: setError
    }),
    []
  );
  const start = (kind, request2) => {
    setError(null);
    setNotice(null);
    setAction(kind);
    return request2().then((answer) => {
      if (answer?.ok !== true) {
        setError(answer?.error ?? translate("embedding.actionFailed"));
        return;
      }
      if (answer?.alreadyRunning === true) setNotice(translate("embedding.alreadyRunning"));
      else if (answer?.alreadyDone === true) setNotice(translate("embedding.alreadyDone"));
      else setNotice(kind === "download" ? translate("embedding.downloadStarted") : translate("embedding.reindexStarted"));
      return getEmbeddingStatus().then(setStatus).catch(() => {
      });
    }).catch((failure) => setError(failure?.message ?? String(failure))).finally(() => setAction(null));
  };
  const lastRun = status?.lastRun ?? null;
  const running = status?.state === "downloading" || status?.state === "indexing" || lastRun?.status === "running";
  const busy = action !== null;
  const downloaded = status?.downloaded === true;
  const unknown = translate("embedding.unknownValue");
  const modelHint = [
    status?.cacheDir,
    downloaded ? formatMegabytes(status.sizeBytes) : null,
    status?.dimension != null ? `${translate("embedding.dimension")}: ${status.dimension}` : null
  ].filter((part) => part !== null && part !== void 0 && part !== "").join(" \xB7 ");
  const lastRunHint = lastRun === null ? translate("embedding.lastRun") : [
    translate("embedding.lastRun"),
    `${lastRun.kind ?? unknown}, ${lastRun.status ?? unknown}, ${lastRun.rows ?? 0} ${translate("embedding.rows")}, ${formatSeconds(lastRun.ms) ?? unknown}, ${lastRun.finishedAt ?? unknown}`
  ].join(": ");
  const summary = memorySummaryRows(translate, status?.memory ?? null);
  return [
    (0, import_react2.createElement)(
      "fieldset",
      { className: "da-embedding" },
      (0, import_react2.createElement)("legend", null, translate("embedding.legend")),
      row(translate("embedding.model"), status?.model ?? unknown, null, modelHint),
      row(
        translate("embedding.status"),
        embeddingStatusText(translate, status),
        status?.enabled === true && !downloaded && !running && !busy ? (0, import_react2.createElement)(
          "button",
          {
            type: "button",
            className: "da-button da-button--compact",
            title: translate("embedding.download"),
            "aria-label": translate("embedding.download"),
            disabled: busy || running,
            onClick: () => start("download", downloadEmbeddingModel)
          },
          action === "download" ? `${translate("embedding.download")}\u2026` : translate("embedding.download")
        ) : null
      ),
      row(
        translate("embedding.vectorsLabel"),
        status?.enabled === true ? `${status.indexed ?? 0} / ${status.total ?? 0}` : "\u2014",
        downloaded ? (0, import_react2.createElement)(
          "button",
          {
            type: "button",
            className: "da-button da-button--compact",
            title: lastRunHint,
            "aria-label": translate("embedding.reindex"),
            disabled: busy || running,
            onClick: () => start("reindex", reindexEmbedding)
          },
          action === "reindex" ? `${translate("embedding.reindex")}\u2026` : translate("embedding.reindex")
        ) : null
      ),
      notice === null ? null : (0, import_react2.createElement)("p", { className: "da-status da-status--ok" }, notice),
      error === null ? null : (0, import_react2.createElement)("p", { className: "da-error" }, error)
    ),
    (0, import_react2.createElement)(
      "fieldset",
      { className: "da-embedding da-embedding__summary" },
      (0, import_react2.createElement)("legend", null, translate("embedding.summaryTitle")),
      ...summary.map(
        ([label, value]) => (0, import_react2.createElement)(
          "div",
          { className: "da-embedding__summary-row" },
          (0, import_react2.createElement)("span", { className: "da-embedding__label" }, `${label}: `),
          (0, import_react2.createElement)("span", { className: "da-embedding__value" }, value)
        )
      )
    )
  ];
}

// src/client/models.js
var import_react3 = require("react");
var MODEL_POLICIES = Object.freeze(["inherit", "card", "advanced", "simple"]);
var MODEL_TIERS = Object.freeze(["advanced", "simple"]);
var field = (label, control, extra = "") => (0, import_react3.createElement)(
  "label",
  { className: `da-field${extra === "" ? "" : ` ${extra}`}` },
  (0, import_react3.createElement)("span", { className: "da-field__label" }, label),
  control
);
var select = (props, ...children) => (0, import_react3.createElement)("select", { className: "da-input", ...props }, ...children);
function providersOf(catalog) {
  return Array.isArray(catalog?.providers) ? catalog.providers : [];
}
function routeOptions(catalog, route) {
  const providers = providersOf(catalog);
  const provider = providers.find((entry) => entry.id === (route?.provider ?? "")) ?? null;
  const models = Array.isArray(provider?.models) ? provider.models : [];
  const model = models.find((entry) => entry.id === (route?.model ?? "")) ?? null;
  const efforts = Array.isArray(model?.efforts) ? model.efforts : [];
  return { providers, models, efforts };
}
function providerChoices(catalog, route) {
  const current = String(route?.provider ?? "");
  return providersOf(catalog).filter((entry) => {
    const models = Array.isArray(entry?.models) ? entry.models.length : 0;
    return models > 0 || entry?.id === current;
  });
}
function withProvider(models, tier, providerId) {
  const current = models?.[tier] ?? {};
  const id = String(providerId ?? "");
  const same2 = id === String(current.provider ?? "");
  return {
    ...models,
    [tier]: {
      provider: id,
      model: same2 ? current.model ?? "" : "",
      effort: same2 ? current.effort ?? "" : ""
    }
  };
}
function withModel(models, tier, modelId) {
  const current = models?.[tier] ?? {};
  return { ...models, [tier]: { ...current, model: String(modelId ?? ""), effort: "" } };
}
function ModelsPanel({ t, models, onChange, saveSlot = null }) {
  const [catalog, setCatalog] = (0, import_react3.useState)({ loading: true, available: false, providers: [], error: null });
  (0, import_react3.useEffect)(() => {
    let alive = true;
    getModels().then((answer) => {
      if (!alive) return;
      setCatalog({
        loading: false,
        available: answer?.available === true,
        providers: Array.isArray(answer?.providers) ? answer.providers : [],
        error: answer?.error ?? null
      });
    }).catch((failure) => {
      if (!alive) return;
      setCatalog({ loading: false, available: false, providers: [], error: String(failure?.message ?? failure) });
    });
    return () => {
      alive = false;
    };
  }, []);
  const settings = models ?? { policy: "inherit", advanced: {}, simple: {} };
  const change = (next) => onChange(next);
  const note = catalog.loading ? t("models.loading") : catalog.available ? null : `${t("models.unavailable")}${catalog.error === null ? "" : ` (${catalog.error})`}`;
  return (0, import_react3.createElement)(
    "section",
    { className: "da-section" },
    (0, import_react3.createElement)("p", { className: "da-hint" }, t("models.hint")),
    note === null ? null : (0, import_react3.createElement)("p", { className: "da-hint" }, note),
    field(
      t("models.policy"),
      select(
        {
          value: settings.policy ?? "inherit",
          onChange: (event) => change({ ...settings, policy: event.target.value })
        },
        ...MODEL_POLICIES.map((policy) => (0, import_react3.createElement)("option", { key: policy, value: policy }, t(`models.policy.${policy}`)))
      )
    ),
    ...MODEL_TIERS.map((tier) => {
      const route = settings[tier] ?? {};
      const options = routeOptions(catalog, route);
      return (0, import_react3.createElement)(
        "fieldset",
        { key: tier, className: "da-card da-card--form da-models__slot" },
        (0, import_react3.createElement)("legend", { className: "da-field__label" }, t(`models.tier.${tier}`)),
        field(
          t("models.provider"),
          select(
            {
              value: route.provider ?? "",
              disabled: !catalog.available,
              onChange: (event) => change(withProvider(settings, tier, event.target.value))
            },
            (0, import_react3.createElement)("option", { value: "" }, t("models.notChosen")),
            ...providerChoices(catalog, route).map(
              (provider) => (0, import_react3.createElement)("option", { key: provider.id, value: provider.id }, provider.name ?? provider.id)
            )
          )
        ),
        field(
          t("models.model"),
          select(
            {
              value: route.model ?? "",
              disabled: !catalog.available || (route.provider ?? "") === "",
              onChange: (event) => change(withModel(settings, tier, event.target.value))
            },
            (0, import_react3.createElement)("option", { value: "" }, t("models.notChosen")),
            ...options.models.map((model) => (0, import_react3.createElement)("option", { key: model.id, value: model.id }, model.name ?? model.id))
          )
        ),
        field(
          t("models.effort"),
          select(
            {
              value: route.effort ?? "",
              disabled: !catalog.available || options.efforts.length === 0,
              onChange: (event) => change({ ...settings, [tier]: { ...route, effort: event.target.value } })
            },
            (0, import_react3.createElement)("option", { value: "" }, t("models.effortDefault")),
            ...options.efforts.map(
              (effort) => (0, import_react3.createElement)(
                "option",
                { key: effort.id, value: effort.id },
                effort.id === options.models.find((entry) => entry.id === (route.model ?? ""))?.defaultEffort ? `${effort.name ?? effort.id} (${t("models.effortModelDefault")})` : effort.name ?? effort.id
              )
            )
          )
        )
      );
    }),
    // The page has ONE save button and each tab renders it: a tab that only edits
    // drafts and offers no way to save them loses the work at the first reload, which
    // is exactly what happened here.
    saveSlot === null || saveSlot === void 0 ? null : (0, import_react3.createElement)("div", { className: "da-footer" }, saveSlot)
  );
}

// src/client/bank-rows.js
var import_react4 = require("react");
function localTime(iso) {
  if (typeof iso !== "string" || iso === "") return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return date.toLocaleString();
  } catch {
    return iso;
  }
}
function BankRows({ t, bank, user = "", assistant = "" }) {
  const translate = typeof t === "function" ? t : (key) => key;
  const [rows, setRows] = (0, import_react4.useState)([]);
  const [after, setAfter] = (0, import_react4.useState)(null);
  const [hasMore, setHasMore] = (0, import_react4.useState)(false);
  const [busy, setBusy] = (0, import_react4.useState)(false);
  const [error, setError] = (0, import_react4.useState)(null);
  const [loaded, setLoaded] = (0, import_react4.useState)(false);
  const identity = bank === "memory" ? String(user ?? "") : String(assistant ?? "");
  const load = (nextAfter, append) => {
    if (identity === "") {
      setRows([]);
      setAfter(null);
      setHasMore(false);
      setLoaded(true);
      return Promise.resolve();
    }
    setBusy(true);
    setError(null);
    return getBankRows({ bank, after: nextAfter, user: bank === "memory" ? identity : "", assistant: bank === "assistant-notes" ? identity : "" }).then((answer) => {
      const next = Array.isArray(answer?.rows) ? answer.rows : [];
      setRows((previous) => append ? [...previous, ...next] : next);
      setAfter(next.length > 0 ? next[next.length - 1].id : null);
      setHasMore(answer?.hasMore === true);
      setLoaded(true);
    }).catch((failure) => setError(failure?.message ?? String(failure))).finally(() => setBusy(false));
  };
  (0, import_react4.useEffect)(() => {
    load(null, false);
  }, [identity]);
  const empty = bank === "memory" ? translate("bank.memoryEmpty") : translate("bank.notesEmpty");
  return (0, import_react4.createElement)(
    "section",
    { className: "da-bank" },
    error === null ? null : (0, import_react4.createElement)("p", { className: "da-error" }, error),
    loaded && rows.length === 0 ? (0, import_react4.createElement)("p", { className: "da-hint" }, empty) : null,
    ...rows.map(
      (row2) => (0, import_react4.createElement)(
        "div",
        { className: "da-bank-row", title: row2.text },
        (0, import_react4.createElement)(
          "div",
          { className: "da-bank-row__meta" },
          (0, import_react4.createElement)("span", { className: "da-bank-row__time" }, localTime(row2.createdAt)),
          row2.ttlClass ? (0, import_react4.createElement)("span", { className: "da-bank-row__ttl" }, row2.ttlClass) : null
        ),
        (0, import_react4.createElement)("div", { className: "da-bank-row__body" }, row2.text)
      )
    ),
    hasMore ? (0, import_react4.createElement)(
      "button",
      {
        type: "button",
        className: "da-button da-button--compact",
        disabled: busy,
        onClick: () => load(after, true)
      },
      busy ? `${translate("bank.next")}\u2026` : translate("bank.next")
    ) : null
  );
}

// src/client/page.js
var field2 = (label, control, extra = "") => (0, import_react5.createElement)("label", { className: `da-field${extra === "" ? "" : ` ${extra}`}` }, (0, import_react5.createElement)("span", null, label), control);
var input = (props) => (0, import_react5.createElement)("input", { className: "da-input", ...props });
var area = (props) => (0, import_react5.createElement)("textarea", { className: "da-area", rows: 4, ...props });
var cleanAliases = (value) => [...new Set(String(value ?? "").split(",").map((item) => item.trim()).filter(Boolean))].join(", ");
var uiLanguage = (t) => {
  const marker = t("tabs.assistants");
  if (marker === "\u0410\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u044B") return "ru";
  if (marker === "\u52A9\u624B") return "zh";
  return "en";
};
var iconButton = (glyph, title, onClick, extra = {}) => (0, import_react5.createElement)(
  "button",
  { type: "button", className: "da-button da-button--icon", title, "aria-label": title, onClick, ...extra },
  glyph
);
function RolePresetMenu({ t, presets, disabled, onSelect }) {
  const [open, setOpen] = (0, import_react5.useState)(false);
  const choose = (key) => {
    setOpen(false);
    onSelect(key);
  };
  const title = t("persona.rolePreset");
  return (0, import_react5.createElement)(
    "div",
    { className: "da-role-preset-menu" },
    (0, import_react5.createElement)(
      "button",
      {
        type: "button",
        className: "da-button da-button--icon da-button--square",
        title,
        "aria-label": title,
        "aria-haspopup": "menu",
        "aria-expanded": open ? "true" : "false",
        disabled,
        onClick: () => setOpen((value) => !value)
      },
      "\u2637"
    ),
    open ? (0, import_react5.createElement)(
      "div",
      { className: "da-role-preset-menu__popup", role: "menu" },
      presets.map(
        (preset) => (0, import_react5.createElement)(
          "button",
          {
            key: preset.key,
            type: "button",
            className: "da-role-preset-menu__item",
            role: "menuitem",
            onClick: () => choose(preset.key)
          },
          preset.role
        )
      )
    ) : null
  );
}
function PageArrow({ direction = "in" }) {
  const out = direction === "out";
  return (0, import_react5.createElement)(
    "svg",
    {
      className: "da-glyph",
      viewBox: "0 0 16 16",
      width: 14,
      height: 14,
      focusable: "false",
      "aria-hidden": "true"
    },
    (0, import_react5.createElement)("path", {
      d: "M4 2.4 H8.9 L11.6 5.1 V11.9 A1.3 1.3 0 0 1 10.3 13.2 H4 A1.3 1.3 0 0 1 2.7 11.9 V3.7 A1.3 1.3 0 0 1 4 2.4 Z",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.1",
      "stroke-linejoin": "round"
    }),
    (0, import_react5.createElement)("path", {
      d: out ? "M7.4 7.9 L12.6 2.7 M12.6 2.7 L12.6 5.6 M12.6 2.7 L9.7 2.7" : "M12.6 2.7 L7.4 7.9 M7.4 7.9 L7.4 5 M7.4 7.9 L10.3 7.9",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.3",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
  );
}
function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function readAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("cannot read the file"));
    reader.readAsText(file);
  });
}
function Tabs({ tabs, active, onPick, label, leftLabel, rightLabel }) {
  const barRef = (0, import_react5.useRef)(null);
  const stripRef = (0, import_react5.useRef)(null);
  const listRef = (0, import_react5.useRef)(null);
  const [scroll, setScroll] = (0, import_react5.useState)({ overflow: false, left: false, right: false });
  const measure = (0, import_react5.useCallback)(() => {
    const bar = barRef.current;
    const strip = stripRef.current;
    const list = listRef.current;
    if (bar === null || strip === null || list === null) return;
    const next = scrollState({
      scrollLeft: strip.scrollLeft,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      contentWidth: list.scrollWidth
    });
    setScroll(
      (previous) => previous.overflow === next.overflow && previous.left === next.left && previous.right === next.right ? previous : next
    );
  }, []);
  const reveal = (0, import_react5.useCallback)((element) => {
    const strip = stripRef.current;
    if (strip === null || element === null || element === void 0) return;
    const stripBounds = strip.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    strip.scrollLeft = revealOffset(
      { left: stripBounds.left, right: stripBounds.right, scrollLeft: strip.scrollLeft },
      { left: bounds.left, right: bounds.right }
    );
  }, []);
  (0, import_react5.useEffect)(() => {
    const strip = stripRef.current;
    if (strip === null) return void 0;
    const refresh = () => {
      reveal(strip.querySelector('[aria-selected="true"]'));
      measure();
    };
    refresh();
    const view = strip.ownerDocument?.defaultView ?? null;
    const observer = typeof view?.ResizeObserver === "function" ? new view.ResizeObserver(refresh) : null;
    for (const node of [barRef.current, strip, listRef.current]) observer?.observe(node);
    view?.addEventListener("resize", refresh);
    return () => {
      observer?.disconnect();
      view?.removeEventListener("resize", refresh);
    };
  }, [tabs, active, scroll.overflow, measure, reveal]);
  const scrollTabs = (direction) => {
    const strip = stripRef.current;
    if (strip === null) return;
    strip.scrollLeft += direction * scrollStep(strip.clientWidth);
    measure();
  };
  const arrow = (direction, title, enabled) => scroll.overflow ? (0, import_react5.createElement)(
    "button",
    {
      type: "button",
      className: "da-tabs__scroll",
      "aria-label": title,
      title,
      disabled: !enabled,
      onClick: () => scrollTabs(direction)
    },
    (0, import_react5.createElement)(
      "svg",
      { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": "true" },
      (0, import_react5.createElement)("path", {
        d: direction < 0 ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round"
      })
    )
  ) : null;
  return (0, import_react5.createElement)(
    "div",
    { ref: barRef, className: "da-tabsbar" },
    arrow(-1, leftLabel, scroll.left),
    (0, import_react5.createElement)(
      "div",
      { ref: stripRef, className: "da-tabs", role: "tablist", "aria-label": label, onScroll: measure },
      (0, import_react5.createElement)(
        "div",
        { ref: listRef, className: "da-tabs__list", role: "presentation" },
        ...tabs.map((tab) => {
          const on = tab.id === active;
          return (0, import_react5.createElement)(
            "button",
            {
              key: tab.id,
              type: "button",
              role: "tab",
              id: `da-tab-${tab.id}`,
              "aria-selected": on ? "true" : "false",
              "aria-controls": on ? `da-panel-${tab.id}` : void 0,
              tabIndex: on ? 0 : -1,
              className: on ? "da-tab da-tab-on" : "da-tab",
              onClick: (event) => {
                onPick(tab.id);
                reveal(event?.currentTarget);
              }
            },
            tab.label,
            tab.marker === true ? (0, import_react5.createElement)("span", { className: "da-tab__dirty", "aria-label": "unsaved" }, "\u2022") : null
          );
        })
      )
    ),
    arrow(1, rightLabel, scroll.right)
  );
}
function MemoryRow({ t, row: row2, index, count, editing, onStartEdit, onCancelEdit, onSaveText, onMove, onRemove }) {
  const [draft, setDraft] = (0, import_react5.useState)(row2?.text ?? "");
  return (0, import_react5.createElement)(
    "div",
    { className: "da-memrow" },
    (0, import_react5.createElement)(
      "div",
      { className: "da-memrow__order" },
      (0, import_react5.createElement)("button", {
        type: "button",
        className: "da-button da-button--icon da-button--square",
        title: t("common.up"),
        "aria-label": t("common.up"),
        disabled: index === 0,
        onClick: () => onMove(index - 1)
      }, "\u2191"),
      (0, import_react5.createElement)("button", {
        type: "button",
        className: "da-button da-button--icon da-button--square",
        title: t("common.down"),
        "aria-label": t("common.down"),
        disabled: index === count - 1,
        onClick: () => onMove(index + 1)
      }, "\u2193")
    ),
    (0, import_react5.createElement)(
      "div",
      { className: "da-memrow__body" },
      editing ? (0, import_react5.createElement)(
        "div",
        { className: "da-memrow__edit" },
        (0, import_react5.createElement)("textarea", {
          className: "da-area",
          rows: 5,
          value: draft,
          onChange: (event) => setDraft(event.target.value)
        }),
        (0, import_react5.createElement)(
          "div",
          { className: "da-memrow__actions" },
          (0, import_react5.createElement)("button", { type: "button", className: "da-button", onClick: () => onSaveText(draft) }, t("common.save")),
          (0, import_react5.createElement)("button", { type: "button", className: "da-button", onClick: onCancelEdit }, t("common.cancel"))
        )
      ) : (0, import_react5.createElement)("span", { className: "da-memrow__text" }, row2?.text ?? "")
    ),
    (0, import_react5.createElement)(
      "div",
      { className: "da-memrow__tools" },
      (0, import_react5.createElement)("button", {
        type: "button",
        className: "da-button da-button--icon da-button--square",
        title: t("memory.edit"),
        "aria-label": t("memory.edit"),
        disabled: editing,
        // Editing another row cancels this one first: only one editor at a time.
        onClick: () => onStartEdit(index)
      }, "\u270E"),
      (0, import_react5.createElement)("button", {
        type: "button",
        className: "da-button da-button--icon da-button--square",
        title: t("common.remove"),
        "aria-label": t("common.remove"),
        onClick: () => onRemove(index)
      }, "\u2715")
    )
  );
}
function MemoryPanel({
  t,
  assistant,
  assistants = [],
  users,
  userId,
  onUserChange,
  assistantId = "",
  onAssistantChange = () => {
  },
  isUserScreen = false,
  memory,
  onChange
}) {
  const [editing, setEditing] = (0, import_react5.useState)(null);
  const [activeKind, setActiveKind] = (0, import_react5.useState)("forUser");
  const user = isUserScreen ? users.find((entry) => entry.id === userId) ?? null : null;
  const selectedAssistant = isUserScreen ? assistants.find((entry) => entry.id === assistantId) ?? null : assistant;
  const selectedUser = isUserScreen ? user : users.find((entry) => entry.id === userId) ?? null;
  const aboutKey = selectedUser === null ? null : aboutUserKey(selectedAssistant?.id ?? "", selectedUser.id);
  const forKey = selectedUser === null ? null : forUserKey(selectedAssistant?.id ?? "", selectedUser.id);
  const rowsOf = (key) => key === null ? [] : memoryRows(memory, key);
  const setRows = (key, rows) => {
    if (key === null) return;
    const next = { ...memory };
    if (rows.length === 0) delete next[key];
    else next[key] = rows;
    onChange(next);
  };
  const column = (kind, title, key, titleHint = null) => {
    const rows = rowsOf(key);
    return (0, import_react5.createElement)(
      "section",
      { className: "da-memcol" },
      (0, import_react5.createElement)("h3", { className: "da-memcol__title", title: titleHint ?? void 0 }, title),
      rows.length === 0 ? (0, import_react5.createElement)(
        "div",
        { className: "da-memcol__empty" },
        (0, import_react5.createElement)("p", { className: "da-hint" }, t("memory.empty")),
        (0, import_react5.createElement)("p", { className: "da-hint" }, t("memory.emptyHint"))
      ) : rows.map(
        (row2, index) => (0, import_react5.createElement)(MemoryRow, {
          key: row2.id ?? `${kind}-${index}`,
          t,
          row: row2,
          index,
          count: rows.length,
          editing: editing !== null && editing.kind === kind && editing.index === index,
          onStartEdit: (at) => setEditing({ kind, index: at }),
          onCancelEdit: () => setEditing(null),
          onSaveText: (text2) => {
            setRows(key, editMemoryRow(rows, index, text2));
            setEditing(null);
          },
          onMove: (to) => {
            setEditing(null);
            setRows(key, moveItem(rows, index, to));
          },
          onRemove: (at) => {
            setEditing(null);
            setRows(key, removeMemoryRow(rows, at));
          }
        })
      )
    );
  };
  return (0, import_react5.createElement)(
    "div",
    { className: "da-memory" },
    (0, import_react5.createElement)(
      "div",
      { className: "da-preview__selects" },
      field2(
        t(isUserScreen ? "preview.forAssistant" : "preview.forUser"),
        (0, import_react5.createElement)(
          "select",
          {
            className: "da-input",
            value: isUserScreen ? assistantId : userId,
            onChange: (event) => isUserScreen ? onAssistantChange(event.target.value) : onUserChange(event.target.value)
          },
          (0, import_react5.createElement)("option", { key: "__none", value: "" }, t(isUserScreen ? "preview.noAssistant" : "preview.noUser")),
          ...(isUserScreen ? assistants : users).map((entry) => (0, import_react5.createElement)("option", { key: entry.id, value: entry.id }, entry.name || entry.id))
        )
      )
    ),
    (0, import_react5.createElement)(Tabs, {
      tabs: [
        { id: "forUser", label: t("memory.forUser") },
        { id: "aboutUser", label: t("memory.aboutUser") },
        { id: "memory", label: t("memory.memoryBank") },
        { id: "assistantNotes", label: t("memory.notesBank") }
      ],
      active: activeKind,
      onPick: setActiveKind,
      label: t("tabs.memory"),
      leftLabel: t("tabs.scrollLeft"),
      rightLabel: t("tabs.scrollRight")
    }),
    (0, import_react5.createElement)(
      "div",
      { className: "da-memcols", role: "tabpanel", id: `da-panel-${activeKind}` },
      activeKind === "forUser" ? column("forUser", t("memory.forUser"), forKey, t("memory.forUserHint")) : activeKind === "aboutUser" ? column("aboutUser", t("memory.aboutUser"), aboutKey) : activeKind === "memory" ? (0, import_react5.createElement)(BankRows, { t, bank: "memory", user: selectedUser?.id ?? "" }) : (0, import_react5.createElement)(BankRows, { t, bank: "assistant-notes", assistant: selectedAssistant?.id ?? "" })
    )
  );
}
function PromptPreview({ t, assistant, assistants = [], users, userId = "", onUserChange = () => {
}, assistantId = "", onAssistantChange = () => {
}, isUserScreen = false }) {
  const [text2, setText] = (0, import_react5.useState)("");
  const [full, setFull] = (0, import_react5.useState)(null);
  const [parts, setParts] = (0, import_react5.useState)([]);
  const [busy, setBusy] = (0, import_react5.useState)(false);
  const [error, setError] = (0, import_react5.useState)(null);
  (0, import_react5.useEffect)(() => {
    if (assistant?.id === void 0 && !isUserScreen || assistant?.id === void 0 && userId === "") return void 0;
    let alive = true;
    setBusy(true);
    getPreview({ assistant: assistant?.id ?? "", user: userId }).then((answer) => {
      if (!alive) return;
      setText(copyPromptText(answer?.text));
      setParts(Array.isArray(answer?.parts) ? answer.parts : []);
      setFull(answer?.full ?? null);
      setError(null);
    }).catch((failure) => {
      if (alive) setError(failure?.message ?? String(failure));
    }).finally(() => {
      if (alive) setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, [assistant?.id, userId, isUserScreen]);
  const optionsFor = (list, noneLabel) => [
    (0, import_react5.createElement)("option", { key: "__none", value: "" }, noneLabel),
    ...list.map((entry) => (0, import_react5.createElement)("option", { key: entry.id, value: entry.id }, entry.name || entry.id))
  ];
  return (0, import_react5.createElement)(
    "div",
    { className: "da-preview" },
    (0, import_react5.createElement)(
      "div",
      { className: "da-preview__selects" },
      field2(
        t(isUserScreen ? "preview.forAssistant" : "preview.forUser"),
        (0, import_react5.createElement)(
          "select",
          {
            className: "da-input",
            value: isUserScreen ? assistantId : userId,
            onChange: (event) => isUserScreen ? onAssistantChange(event.target.value) : onUserChange(event.target.value)
          },
          optionsFor(isUserScreen ? assistants : users, t(isUserScreen ? "preview.noAssistant" : "preview.noUser"))
        )
      )
    ),
    // The UI intentionally shows only the plugin section. `full` remains available
    // in the response for internal callers, but host/system boilerplate never enters
    // this screen.
    (0, import_react5.createElement)("p", { className: "da-hint" }, busy ? t("preview.loading") : t("preview.hint")),
    error === null ? null : (0, import_react5.createElement)("p", { className: "da-error" }, error),
    (0, import_react5.createElement)("textarea", {
      className: "da-area da-area--preview",
      readOnly: true,
      value: text2,
      "aria-label": t("tabs.preview")
    })
  );
}
function PersonaScreen(props) {
  const {
    t,
    list,
    template,
    onChange,
    onExport,
    onImport,
    isUserScreen = false,
    title = "",
    saveSlot = null,
    assistants = [],
    users = [],
    memory = {},
    onMemoryChange = () => {
    },
    models = null
  } = props;
  const [selected, setSelected] = (0, import_react5.useState)(0);
  const [inner, setInner] = (0, import_react5.useState)("details");
  const [previewUser, setPreviewUser] = (0, import_react5.useState)(isUserScreen ? list[0]?.id ?? "" : "");
  const [previewAssistant, setPreviewAssistant] = (0, import_react5.useState)("");
  const fileInput = (0, import_react5.useRef)(null);
  const current = list[selected] ?? null;
  const patch = (fields) => {
    onChange(list.map((entry, at) => at === selected ? { ...entry, ...fields } : entry));
  };
  const patchOptional = (key, value) => {
    const normalized = key === "aliases" ? cleanAliases(value) : String(value ?? "").trim();
    onChange(list.map((entry, at) => {
      if (at !== selected) return entry;
      if (normalized !== "") return { ...entry, [key]: normalized };
      const next = { ...entry };
      delete next[key];
      return next;
    }));
  };
  const add = () => {
    const base = template ?? {};
    const next = {
      id: newPersonaId(base.idPrefix ?? "p", list.map((entry) => entry.id)),
      name: base.name ?? "",
      icon: base.icon ?? randomIcon(isUserScreen ? "user" : "assistant"),
      prompt: base.prompt ?? ""
    };
    if (base.icon !== void 0) next.icon = base.icon;
    if (base.role !== void 0) next.role = base.role;
    if (base.aliases !== void 0) next.aliases = base.aliases;
    if (base.permission !== void 0) next.permission = base.permission;
    onChange([...list, next]);
    setSelected(list.length);
  };
  const duplicate = () => {
    if (current === null) return;
    onChange([...list, duplicatePersona(current, list.map((entry) => entry.id), t("common.copySuffix"))]);
    setSelected(list.length);
  };
  const remove = () => {
    if (current === null) return;
    const next = removeItem(list, selected);
    onChange(next);
    setSelected(Math.max(0, Math.min(selected, Math.max(0, next.length - 1))));
  };
  const restore = () => {
    if (current === null || template === null || template === void 0) return;
    const confirmed = typeof globalThis.confirm === "function" ? globalThis.confirm(t("common.confirmRestore")) : true;
    if (!confirmed) return;
    onChange(list.map((entry, at) => at === selected ? restoreFromTemplate(entry, template) : entry));
  };
  const applyRolePreset2 = (key) => {
    const preset = rolePresets(uiLanguage(t)).find((entry) => entry.key === key);
    if (preset === void 0) return;
    const base = template ?? {};
    const next = {
      id: newPersonaId(base.idPrefix ?? (isUserScreen ? "u" : "p"), list.map((entry) => entry.id)),
      name: preset.name,
      role: preset.role,
      icon: randomIcon(isUserScreen ? "user" : "assistant"),
      prompt: preset.prompt
    };
    if (base.permission !== void 0) next.permission = base.permission;
    onChange([...list, next]);
    setSelected(list.length);
  };
  const fileOperations = (0, import_react5.createElement)(
    "div",
    { className: "da-persona-toolbar__row da-persona-toolbar__row--files" },
    iconButton("\u29C9", t("common.duplicate"), duplicate, { disabled: current === null }),
    iconButton((0, import_react5.createElement)(PageArrow, { direction: "in" }), t("common.import"), () => fileInput.current?.click()),
    iconButton((0, import_react5.createElement)(PageArrow, { direction: "out" }), t("common.export"), onExport),
    (0, import_react5.createElement)("input", {
      ref: fileInput,
      type: "file",
      accept: "application/json,.json",
      style: { display: "none" },
      onChange: async (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file === void 0) return;
        try {
          await onImport(await readAsText(file));
        } catch (failure) {
          await onImport(`{"broken": "${failure?.message ?? failure}"}`);
        }
      }
    })
  );
  return (0, import_react5.createElement)(
    "section",
    { className: "da-section" },
    (0, import_react5.createElement)(
      "div",
      { className: "da-persona-toolbar" },
      (0, import_react5.createElement)(
        "div",
        { className: "da-persona-toolbar__row da-persona-toolbar__row--primary" },
        iconButton("+", t("common.add"), add),
        (0, import_react5.createElement)(RolePresetMenu, {
          t,
          presets: rolePresets(uiLanguage(t)),
          disabled: false,
          onSelect: applyRolePreset2
        })
      ),
      (0, import_react5.createElement)(
        "div",
        { className: "da-persona-toolbar__row da-persona-toolbar__row--list" },
        (0, import_react5.createElement)("h2", { className: "da-list__title" }, title),
        (0, import_react5.createElement)(
          "div",
          { className: "da-list" },
          list.length === 0 ? (0, import_react5.createElement)("span", { className: "da-hint da-list__empty" }, t("common.empty")) : list.map(
            (entry, index) => (0, import_react5.createElement)(
              "button",
              {
                key: entry.id,
                type: "button",
                className: `da-item${index === selected ? " da-item--active" : ""}`,
                onClick: () => setSelected(index),
                title: entry.id
              },
              (0, import_react5.createElement)("span", { className: "da-item__icon" }, entry.icon ?? ""),
              (0, import_react5.createElement)("span", { className: "da-item__name" }, (() => {
                const name = entry.name || entry.id;
                const role = String(entry.role ?? "").trim();
                return role !== "" && role !== name ? `${name} \u2014 ${role}` : name;
              })())
            )
          )
        )
      ),
      fileOperations,
      (0, import_react5.createElement)(
        "div",
        { className: "da-persona-toolbar__row da-persona-toolbar__row--save" },
        saveSlot,
        (0, import_react5.createElement)("button", { type: "button", className: "da-button da-button--delete", disabled: current === null, onClick: remove }, t("common.remove"))
      )
    ),
    current === null ? (0, import_react5.createElement)("p", { className: "da-hint" }, t("common.empty")) : (0, import_react5.createElement)(
      "article",
      { className: "da-card da-card--form" },
      (0, import_react5.createElement)(
        "div",
        { className: "da-inner-tabs", role: "tablist", "aria-label": title },
        ...[
          { id: "details", label: t("tabs.details") },
          { id: "memory", label: t("tabs.memory") },
          { id: "preview", label: t("tabs.preview") }
        ].map(
          (entry) => (0, import_react5.createElement)(
            "button",
            {
              key: entry.id,
              type: "button",
              role: "tab",
              "aria-selected": inner === entry.id ? "true" : "false",
              className: inner === entry.id ? "da-tab da-tab-on" : "da-tab",
              onClick: () => setInner(entry.id)
            },
            entry.label
          )
        )
      ),
      // Exactly one panel is rendered: the other is not hidden, it is absent.
      innerPanel(inner, isUserScreen) === "memory" ? (0, import_react5.createElement)(MemoryPanel, {
        t,
        assistants,
        assistant: isUserScreen ? assistants.find((entry) => entry.id === previewAssistant) ?? null : current,
        users,
        userId: isUserScreen ? current.id : previewUser,
        onUserChange: setPreviewUser,
        assistantId: previewAssistant,
        onAssistantChange: setPreviewAssistant,
        isUserScreen,
        memory,
        onChange: onMemoryChange
      }) : innerPanel(inner, isUserScreen) === "preview" ? (0, import_react5.createElement)(PromptPreview, {
        t,
        assistants,
        assistant: isUserScreen ? assistants.find((entry) => entry.id === previewAssistant) ?? null : current,
        users,
        userId: isUserScreen ? current.id : previewUser,
        onUserChange: setPreviewUser,
        assistantId: previewAssistant,
        onAssistantChange: setPreviewAssistant,
        isUserScreen
      }) : (0, import_react5.createElement)(
        "div",
        { className: "da-details da-tabpanel" },
        (0, import_react5.createElement)(
          "div",
          { className: isUserScreen ? "da-grid da-grid--user" : "da-grid" },
          field2(t("persona.name"), input({ value: current.name ?? "", onChange: (e) => patch({ name: e.target.value }) })),
          // Both assistants and users have a category-specific icon.
          field2(
            t("persona.icon"),
            (0, import_react5.createElement)(
              "div",
              { className: "da-icon-field" },
              input({ className: "da-icon-input", value: current.icon ?? "", onChange: (e) => patch({ icon: e.target.value }) }),
              iconButton("\u21BB", t("persona.randomIcon"), () => patch({ icon: randomIcon(isUserScreen ? "user" : "assistant") }))
            )
          ),
          isUserScreen && current.permission !== void 0 ? field2(
            t("persona.permission"),
            (0, import_react5.createElement)(
              "select",
              {
                className: "da-input",
                value: current.permission ?? "",
                onChange: (e) => patch({ permission: e.target.value || null })
              },
              (0, import_react5.createElement)("option", { value: "" }, t("common.none")),
              ...PERMISSIONS.map((mode) => (0, import_react5.createElement)("option", { key: mode, value: mode }, mode))
            )
          ) : null
        ),
        (0, import_react5.createElement)(
          "div",
          { className: "da-persona-role-aliases" },
          field2(t("persona.role"), input({ value: current.role ?? "", onChange: (e) => patchOptional("role", e.target.value) })),
          field2(t("persona.aliases"), input({ value: current.aliases ?? "", inputMode: "text", title: t("persona.aliasesHint"), onChange: (e) => patchOptional("aliases", e.target.value) }))
        ),
        // The assistant's own model slot. It only applies while the policy on the
        // models tab is "from the card", so the hint says so instead of letting
        // the choice look as if it always wins.
        isUserScreen ? null : field2(
          t("persona.model"),
          (0, import_react5.createElement)(
            "select",
            {
              className: "da-input",
              value: current.model ?? "",
              onChange: (e) => patchOptional("model", e.target.value)
            },
            (0, import_react5.createElement)("option", { value: "" }, t("persona.modelNone")),
            ...MODEL_TIERS.map((tier) => (0, import_react5.createElement)("option", { key: tier, value: tier }, t(`models.tier.${tier}`)))
          ),
          models?.policy === "card" ? "" : "da-field--muted"
        ),
        // Outside the grid so it grows to the bottom of the card.
        field2(
          t(isUserScreen ? "persona.infoUser" : "persona.infoAssistant"),
          area({ value: current.prompt ?? "", onChange: (e) => patch({ prompt: e.target.value }) }),
          "da-field--grow"
        ),
        !isUserScreen && current.permission !== void 0 ? field2(
          t("persona.permission"),
          (0, import_react5.createElement)(
            "select",
            {
              className: "da-input",
              value: current.permission ?? "",
              onChange: (e) => patch({ permission: e.target.value || null })
            },
            (0, import_react5.createElement)("option", { value: "" }, t("common.none")),
            ...PERMISSIONS.map((mode) => (0, import_react5.createElement)("option", { key: mode, value: mode }, mode))
          )
        ) : null
      )
    )
  );
}
function RuleIcon({ kind }) {
  const paths = {
    remove: "M6 6l12 12M18 6L6 18",
    up: "M12 19V5m0 0l-5 5m5-5l5 5",
    down: "M12 5v14m0 0l-5-5m5 5l5-5",
    fill: "M4 19l3.5-1 9.8-9.8a2.1 2.1 0 0 0-3-3L4.5 15.9 4 19zM13.5 6.5l3 3",
    check: "M5 12l4 4L19 6"
  };
  return (0, import_react5.createElement)("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, (0, import_react5.createElement)("path", { d: paths[kind] }));
}
function RuleIconButton({ kind, label, disabled, onClick }) {
  return (0, import_react5.createElement)("button", { type: "button", className: "da-button da-button--ghost da-icon-button", disabled, title: label, "aria-label": label, onClick }, (0, import_react5.createElement)(RuleIcon, { kind }));
}
function RuleRow({ t, rule, personas: personas2, bots, botsAvailable, index, count, onChange, onMove, onRemove }) {
  const [linkPopup, setLinkPopup] = (0, import_react5.useState)(false);
  const [draft, setDraft] = (0, import_react5.useState)(() => ruleToDraft(rule));
  const [link, setLink] = (0, import_react5.useState)("");
  const validation = validateRuleDraft(draft);
  const commit = (nextDraft) => {
    setDraft(nextDraft);
    const result = validateRuleDraft(nextDraft);
    if (result.ok) onChange(result.rule);
  };
  const conditionField = (key) => field2(
    t(conditionLabel(key)),
    input({ value: draft[key] ?? "", onChange: (event) => commit({ ...draft, [key]: event.target.value }) })
  );
  const botField = () => {
    const options = botOptions(bots, draft.transport);
    const known = options.some((option) => option.value === (draft.bot_id ?? ""));
    return field2(
      t("rule.bot"),
      (0, import_react5.createElement)(
        "select",
        {
          className: "da-input",
          value: draft.bot_id ?? "",
          onChange: (event) => commit({ ...draft, bot_id: event.target.value })
        },
        (0, import_react5.createElement)("option", { value: "" }, t("rule.anyBot")),
        ...options.map((option) => (0, import_react5.createElement)("option", { key: option.value, value: option.value }, option.label)),
        // A rule saved earlier may point at a bot that is gone; keep it visible
        // rather than silently turning the rule into something else.
        !known && (draft.bot_id ?? "") !== "" ? (0, import_react5.createElement)("option", { value: draft.bot_id }, draft.bot_id) : null
      ),
      botsAvailable ? null : (0, import_react5.createElement)("span", { className: "da-hint" }, t("rule.botsUnavailable"))
    );
  };
  return (0, import_react5.createElement)(
    "article",
    { className: "da-card da-card--rule" },
    (0, import_react5.createElement)(
      "header",
      { className: "da-card__head" },
      (0, import_react5.createElement)("strong", null, `#${index + 1}`),
      (0, import_react5.createElement)(
        "span",
        { className: "da-card__actions" },
        showsMessageLink(draft.transport) ? RuleIconButton({ kind: "fill", label: t("rule.fillLinks"), onClick: () => setLinkPopup(true) }) : null,
        (0, import_react5.createElement)("span", { className: "da-toolbar__separator", role: "separator", "aria-orientation": "vertical" }),
        RuleIconButton({ kind: "remove", label: t("common.remove"), onClick: onRemove }),
        (0, import_react5.createElement)("span", { className: "da-toolbar__separator", role: "separator", "aria-orientation": "vertical" }),
        RuleIconButton({ kind: "up", label: t("rule.moveUp"), disabled: index === 0, onClick: () => onMove(index - 1) }),
        RuleIconButton({ kind: "down", label: t("rule.moveDown"), disabled: index === count - 1, onClick: () => onMove(index + 1) })
      )
    ),
    linkPopup && showsMessageLink(draft.transport) ? (0, import_react5.createElement)(
      "div",
      { className: "da-link-popup", role: "dialog", "aria-label": t("rule.fillLinks") },
      (0, import_react5.createElement)("p", { className: "da-hint" }, t("rule.fillLinksHelp")),
      (0, import_react5.createElement)(
        "div",
        { className: "da-link-popup__row" },
        input({ autoFocus: true, value: link, placeholder: "https://t.me/c/\u2026", onChange: (event) => setLink(event.target.value) }),
        (0, import_react5.createElement)("button", { type: "button", className: "da-button da-button--ghost da-icon-button", title: t("common.ok"), "aria-label": t("common.ok"), onClick: () => {
          const parsed = parseChatLink(link);
          if (!parsed.ok) {
            setDraft({ ...draft, __linkError: parsed.reason });
            return;
          }
          commit({ ...draft, group_id: parsed.groupId ?? "", chat_id: parsed.chatId ?? "", thread_id: parsed.threadId ?? "", __linkError: null });
          setLinkPopup(false);
        } }, (0, import_react5.createElement)(RuleIcon, { kind: "check" })),
        (0, import_react5.createElement)("button", { type: "button", className: "da-button da-button--ghost da-icon-button", title: t("common.cancel"), "aria-label": t("common.cancel"), onClick: () => setLinkPopup(false) }, (0, import_react5.createElement)(RuleIcon, { kind: "remove" }))
      ),
      draft.__linkError ? (0, import_react5.createElement)("span", { className: "da-error" }, t(draft.__linkError)) : null
    ) : null,
    (0, import_react5.createElement)(
      "div",
      { className: "da-grid" },
      field2(
        t("rule.transport"),
        (0, import_react5.createElement)(
          "select",
          {
            className: "da-input",
            value: draft.transport ?? "",
            onChange: (event) => {
              const next = { ...draft, transport: event.target.value };
              const keep = new Set(visibleConditions(event.target.value));
              for (const key of CONDITION_FIELDS) {
                if (key === "transport") continue;
                if (!keep.has(key)) next[key] = "";
              }
              commit(next);
            }
          },
          ...transportOptions(bots).map(
            (row2) => (0, import_react5.createElement)("option", { key: row2.value || "__none", value: row2.value }, t(row2.labelKey))
          )
        )
      ),
      ...visibleConditions(draft.transport).map((key) => key === "bot_id" ? botField() : conditionField(key)),
      field2(
        t("rule.assign"),
        (0, import_react5.createElement)(
          "select",
          { className: "da-input", value: draft.assign ?? "", onChange: (event) => commit({ ...draft, assign: event.target.value }) },
          (0, import_react5.createElement)("option", { value: "" }, t("common.none")),
          ...personas2.map(
            (entry) => (0, import_react5.createElement)("option", { key: entry.id, value: entry.id }, `${entry.icon ?? ""} ${entry.name || entry.id}`.trim())
          )
        )
      )
    ),
    validation.ok ? null : (0, import_react5.createElement)("p", { className: "da-error" }, validation.errors.map((key) => t(key)).join(" "))
  );
}
function conditionLabel(key) {
  if (key === "bot_id") return "rule.bot";
  if (key === "group_id") return "rule.group";
  if (key === "chat_id") return "rule.chat";
  if (key === "thread_id") return "rule.thread";
  if (key === "sender_id") return "rule.sender";
  return "rule.regexp";
}
function ruleToDraft(rule) {
  const draft = { assign: rule?.assign ?? "", transport: rule?.transport ?? (rule ? "im:telegram" : "") };
  for (const key of [...CONDITION_FIELDS, "regexp"]) {
    const value = rule?.[key];
    if (value === void 0 || value === null) continue;
    draft[key] = typeof value === "string" ? value : String(value);
  }
  return draft;
}
function AssistantsPage(props) {
  const { t } = props ?? {};
  const translate = typeof t === "function" ? t : (key) => key;
  const { state, error, loading, reload } = usePluginState(0);
  const data = pickState(state);
  const [tab, setTab] = (0, import_react5.useState)("assistants");
  const [assistants, setAssistants] = (0, import_react5.useState)(null);
  const [users, setUsers] = (0, import_react5.useState)(null);
  const [rules, setRules] = (0, import_react5.useState)(null);
  const [status, setStatus] = (0, import_react5.useState)(null);
  const [extraBots, setExtraBots] = (0, import_react5.useState)([]);
  const [memory, setMemory] = (0, import_react5.useState)(null);
  const [summaries, setSummaries] = (0, import_react5.useState)(null);
  const [models, setModels] = (0, import_react5.useState)(null);
  const [extraBotsAvailable, setExtraBotsAvailable] = (0, import_react5.useState)(false);
  const assistantsView = assistants ?? data.assistants;
  const usersView = users ?? data.users;
  const rulesView = rules ?? data.rules;
  const template = state?.template ?? null;
  const botSource = botsForState(state?.bots, { bots: extraBots, available: extraBotsAvailable });
  const bots = botSource.bots;
  const botsAvailable = botSource.available;
  const stateBots = Array.isArray(state?.bots?.bots) ? state.bots.bots : [];
  const stateBotsAvailable = state?.bots?.available === true;
  const personaById = (0, import_react5.useMemo)(() => {
    const map = /* @__PURE__ */ new Map();
    for (const entry of [...data.assistants, ...data.users]) map.set(entry.id, entry);
    return map;
  }, [data.assistants, data.users]);
  const saveEverything = async () => {
    setStatus({ kind: "busy", text: translate("common.saving") });
    try {
      const answer = await save(fullPayload(data, draft));
      const problems = Array.isArray(answer?.problems) ? answer.problems : [];
      if (problems.length === 0) {
        setStatus({ kind: "ok", text: translate("common.saved") });
        setAssistants(null);
        setUsers(null);
        setRules(null);
        setMemory(null);
        setSummaries(null);
        setModels(null);
      } else {
        setStatus({ kind: "warn", text: problems.slice(0, 3).join("; ") });
      }
      await reload();
    } catch (failure) {
      setStatus({ kind: "error", text: failure?.message ?? String(failure) });
    }
  };
  const importConfiguration = async (raw) => {
    const parsed = parseImport(raw);
    if (!parsed.ok) {
      setStatus({ kind: "error", text: translate(parsed.reason) });
      return;
    }
    if (parsed.value.assistants !== void 0) setAssistants(parsed.value.assistants);
    if (parsed.value.users !== void 0) setUsers(parsed.value.users);
    if (parsed.value.rules !== void 0) setRules(parsed.value.rules);
    setStatus({ kind: "busy", text: translate("common.saving") });
    try {
      const answer = await save(parsed.value);
      const problems = Array.isArray(answer?.problems) ? answer.problems : [];
      setStatus(
        problems.length === 0 ? { kind: "ok", text: translate("common.saved") } : { kind: "warn", text: problems.slice(0, 3).join("; ") }
      );
      await reload();
    } catch (failure) {
      setStatus({ kind: "error", text: failure?.message ?? String(failure) });
    }
  };
  const tabs = [
    { id: "assistants", label: translate("tabs.assistants") },
    { id: "users", label: translate("tabs.users") },
    { id: "models", label: translate("tabs.models") },
    { id: "rulesAssistants", label: translate("tabs.rulesAssistants") },
    { id: "rulesUsers", label: translate("tabs.rulesUsers") },
    { id: "embedding", label: translate("tabs.embedding") }
  ];
  (0, import_react5.useEffect)(() => {
    if (status === null || status.kind === "busy") return void 0;
    if (status.kind !== "ok") return void 0;
    const timer = setTimeout(() => setStatus(null), 5e3);
    return () => clearTimeout(timer);
  }, [status]);
  const clearStatus = () => {
    setStatus((current) => current === null || current.kind === "busy" ? current : null);
  };
  const changeAssistants = (next) => {
    clearStatus();
    setAssistants(next);
  };
  const changeUsers = (next) => {
    clearStatus();
    setUsers(next);
  };
  const changeRules = (next) => {
    clearStatus();
    setRules(next);
  };
  const changeMemory = (next) => {
    clearStatus();
    setMemory(next);
  };
  const changeModels = (next) => {
    clearStatus();
    setModels(next);
  };
  const memoryView = memory ?? data.memory;
  const modelsView = models ?? data.models;
  (0, import_react5.useEffect)(() => {
    if (stateBotsAvailable && stateBots.length > 0) return void 0;
    let alive = true;
    getBots().then((answer) => {
      if (!alive || answer === null) return;
      setExtraBots(Array.isArray(answer.bots) ? answer.bots : []);
      setExtraBotsAvailable(answer.available === true);
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [stateBotsAvailable, stateBots.length, state]);
  (0, import_react5.useEffect)(() => {
    reload();
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return void 0;
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [tab, reload]);
  if (loading && state === null) return (0, import_react5.createElement)("div", { className: "da-page" }, translate("common.loading"));
  if (error !== null && state === null) {
    return (0, import_react5.createElement)("div", { className: "da-page da-page--error" }, `${translate("common.error")}: ${error}`);
  }
  const draft = { assistants, users, rules, memory, summaries, models };
  const changed = changedTabs(data, draft);
  const dirty = changed.length > 0;
  const saveSlot = (0, import_react5.createElement)(
    "div",
    { className: "da-save" },
    status === null ? null : (0, import_react5.createElement)("span", { className: `da-status da-status--${status.kind}` }, status.text),
    (0, import_react5.createElement)(
      "button",
      {
        type: "button",
        className: "da-button da-button--primary",
        disabled: !dirty || status?.kind === "busy",
        onClick: saveEverything
      },
      translate("common.save")
    )
  );
  const tabsWithMarkers = tabs.map((entry) => changed.includes(entry.id) ? { ...entry, marker: true } : entry);
  const body = (() => {
    if (tab === "assistants" || tab === "users") {
      const isAssistant = tab === "assistants";
      const list = isAssistant ? assistantsView : usersView;
      return (0, import_react5.createElement)(
        "section",
        { className: "da-section" },
        (0, import_react5.createElement)(PersonaScreen, {
          t: translate,
          saveSlot,
          assistants: assistantsView,
          users: usersView,
          memory: memoryView,
          onMemoryChange: changeMemory,
          models: modelsView,
          title: translate(isAssistant ? "tabs.assistants" : "tabs.users"),
          list,
          isUserScreen: !isAssistant,
          template: {
            ...template?.[isAssistant ? "assistant" : "user"] ?? {},
            idPrefix: isAssistant ? "a" : "u"
          },
          onChange: isAssistant ? changeAssistants : changeUsers,
          onExport: () => downloadJson("dsh-assistants.json", exportPayload({ ...data, assistants: assistantsView, users: usersView })),
          onImport: importConfiguration
        })
      );
    }
    if (tab === "rulesAssistants" || tab === "rulesUsers") {
      const axis = tab === "rulesAssistants" ? "assistants" : "users";
      const list = withRuleKeys(rulesView[axis]);
      const personas2 = axis === "assistants" ? assistantsView : usersView;
      const setList = (next) => changeRules({ ...rulesView, [axis]: next });
      return (0, import_react5.createElement)(
        "section",
        { className: "da-section" },
        (0, import_react5.createElement)("p", { className: "da-hint" }, translate("rule.defaultHint")),
        (0, import_react5.createElement)(
          "div",
          { className: "da-rules" },
          ...list.map(
            (rule, index) => (0, import_react5.createElement)(RuleRow, {
              // Keyed by the rule itself: with an index key React kept each card's
              // local draft and a reorder looked like nothing happened.
              key: rule?.__key ?? `${axis}-${index}`,
              t: translate,
              rule,
              personas: personas2,
              bots,
              botsAvailable,
              index,
              count: list.length,
              onChange: (next) => setList(list.map((item, at) => at === index ? next : item)),
              onMove: (to) => setList(moveItem(list, index, to)),
              onRemove: () => setList(removeItem(list, index))
            })
          )
        ),
        (0, import_react5.createElement)(
          "button",
          {
            type: "button",
            className: "da-button da-rules__add",
            onClick: () => setList([...list, { assign: personas2[0]?.id ?? "" }])
          },
          translate("rule.add")
        ),
        (0, import_react5.createElement)("div", { className: "da-footer" }, saveSlot)
      );
    }
    if (tab === "models") {
      return (0, import_react5.createElement)(ModelsPanel, { t: translate, models: modelsView, onChange: changeModels, saveSlot });
    }
    if (tab === "embedding") {
      return (0, import_react5.createElement)(EmbeddingCard, { t: translate });
    }
    return (0, import_react5.createElement)("p", { className: "da-hint" }, translate("common.empty"));
  })();
  return (0, import_react5.createElement)(
    "div",
    { className: "da-page" },
    (0, import_react5.createElement)(Tabs, {
      tabs: tabsWithMarkers,
      active: tab,
      onPick: setTab,
      label: translate("nav.title"),
      leftLabel: translate("tabs.scrollLeft"),
      rightLabel: translate("tabs.scrollRight")
    }),
    (0, import_react5.createElement)("div", { className: "da-panel", role: "tabpanel", id: `da-panel-${tab}`, "aria-labelledby": `da-tab-${tab}` }, body)
  );
}

// src/client/composer.js
var import_react6 = require("react");
function HeroPicker({ t, kind, current, options, disabled, onChange }) {
  const [open, setOpen] = (0, import_react6.useState)(false);
  const currentLabel = options.find((option) => option.value === current)?.label ?? (t ? t("composer.none") : "\u043D\u0435\u0442");
  const choose = (value) => {
    setOpen(false);
    onChange(value);
  };
  return (0, import_react6.createElement)(
    "div",
    { className: "da-hero-picker", "data-picker-kind": kind },
    (0, import_react6.createElement)(
      "button",
      {
        type: "button",
        className: "da-hero-picker__button",
        disabled,
        "aria-haspopup": "menu",
        "aria-expanded": open ? "true" : "false",
        onClick: () => setOpen((value) => !value)
      },
      (0, import_react6.createElement)("span", { className: "da-hero-picker__label" }, currentLabel),
      (0, import_react6.createElement)("span", { className: "da-hero-picker__chevron", "aria-hidden": "true" }, "\u2304")
    ),
    open ? (0, import_react6.createElement)(
      "div",
      { className: "da-hero-picker__menu", role: "menu" },
      options.map(
        (option) => (0, import_react6.createElement)(
          "button",
          {
            key: option.value || "__none",
            type: "button",
            className: "da-hero-picker__option",
            role: "menuitemradio",
            "aria-checked": option.value === current ? "true" : "false",
            onClick: () => choose(option.value)
          },
          option.label
        )
      )
    ) : null
  );
}
function AssistantsPicker(props) {
  const { t } = props ?? {};
  const hostSession = props?.session ?? null;
  const hostInput = props?.input ?? null;
  const sessionId = typeof props?.sessionId === "string" ? props.sessionId : typeof hostSession?.sessionId === "string" ? hostSession.sessionId : "";
  const { state, reload } = usePluginState(0);
  const data = pickState(state);
  const [busy, setBusy] = (0, import_react6.useState)(false);
  const [error, setError] = (0, import_react6.useState)(null);
  const [started, setStarted] = (0, import_react6.useState)({ hasMessages: false, unknown: true });
  const [preset, setPreset] = (0, import_react6.useState)({ assistant: null, user: null, source: null });
  const manual = sessionId === "" ? null : data.sessions[sessionId] ?? null;
  const assistantId = sessionChoice(manual, "assistant", preset.assistant ?? data.defaults.assistant);
  const userId = sessionChoice(manual, "user", preset.user ?? data.defaults.user);
  (0, import_react6.useEffect)(() => {
    if (state === null) reload();
  }, [state, reload]);
  (0, import_react6.useEffect)(() => {
    let alive = true;
    getResolve({ session: sessionId, transport: "web" }).then(async (answer) => {
      if (!alive || answer === null) return;
      setPreset({ assistant: answer.assistant ?? null, user: answer.user ?? null, source: answer.source ?? null });
      if (answer.bound === false && answer.assistant !== null && answer.user !== null) {
        await setSession(sessionId, { assistant: answer.assistant, user: answer.user, source: "rules" });
        await reload();
      }
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);
  (0, import_react6.useEffect)(() => {
    if (sessionId === "") return void 0;
    let alive = true;
    getSessionInfo(sessionId).then((answer) => {
      if (alive && answer !== null) setStarted({ hasMessages: answer.hasMessages === true, unknown: answer.unknown === true });
    }).catch(() => {
    });
    return () => {
      alive = false;
    };
  }, [sessionId]);
  const promptAttempted = hostSession?.promptAttempted === true || hostSession?.awaitingFirstTurn === true;
  const inputLocked = hostInput?.phase === "claimed" || hostInput?.phase === "submitting";
  const mode = pickerMode({ ...started, promptAttempted, unknown: started.unknown && !inputLocked });
  const chosenAssistant = data.assistants.find((entry) => entry.id === assistantId) ?? null;
  const chosenUser = data.users.find((entry) => entry.id === userId) ?? null;
  const apply2 = async (patch) => {
    if (sessionId === "") return;
    setBusy(true);
    setError(null);
    try {
      const none = patch.assistant === null && patch.user === null;
      await setSession(sessionId, { ...patch, source: "picker", ...none ? { none: true } : {} });
      await reload();
    } catch (failure) {
      setError(failure?.message ?? String(failure));
    } finally {
      setBusy(false);
    }
  };
  const ordered = (list, current) => [...list].sort((left, right) => {
    if (left.id === current) return -1;
    if (right.id === current) return 1;
    return String(left.name ?? left.id).localeCompare(String(right.name ?? right.id), "ru");
  });
  const optionsFor = (kind, list, current) => [
    (0, import_react6.createElement)("option", { key: PICKER_NONE[kind], value: PICKER_NONE[kind] }, t ? t("composer.none") : "\u043D\u0435\u0442"),
    ...ordered(list, current).map(
      (entry) => (0, import_react6.createElement)("option", { key: entry.id, value: entry.id }, personaLabel(entry) || entry.id)
    )
  ];
  const assistantOptions = optionsFor("assistant", data.assistants, assistantId).map((option) => ({
    value: option.props.value,
    label: option.props.children
  }));
  const userOptions = optionsFor("user", data.users, userId).map((option) => ({
    value: option.props.value,
    label: option.props.children
  }));
  return (0, import_react6.createElement)(
    "div",
    { className: "da-composer", title: t ? t("composer.hint") : "" },
    mode === "read" ? (0, import_react6.createElement)("span", { className: "da-composer__static" }, personaLabel(chosenAssistant) || (t ? t("composer.none") : "\u043D\u0435\u0442")) : (0, import_react6.createElement)(HeroPicker, {
      t,
      kind: "assistant",
      current: assistantId,
      options: assistantOptions,
      disabled: busy || sessionId === "",
      onChange: (value) => apply2({ assistant: pickerValue(value, "assistant") })
    }),
    mode === "read" ? (0, import_react6.createElement)("span", { className: "da-composer__static" }, personaLabel(chosenUser) || (t ? t("composer.none") : "\u043D\u0435\u0442")) : (0, import_react6.createElement)(HeroPicker, {
      t,
      kind: "user",
      current: userId,
      options: userOptions,
      disabled: busy || sessionId === "",
      onChange: (value) => apply2({ user: pickerValue(value, "user") })
    }),
    error === null ? null : (0, import_react6.createElement)("span", { className: "da-composer__error" }, error)
  );
}

// src/client/boundary.js
var import_react7 = require("react");
var PageBoundary = class extends import_react7.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    this.setState({ info });
    try {
      reportClient({
        ok: false,
        mounted: [],
        failed: [
          {
            slot: "page-render",
            kind: "render",
            message: String(error?.message ?? error),
            stack: String(error?.stack ?? "").slice(0, 400)
          }
        ],
        context: Object.keys(this.props.ctx ?? {})
      });
    } catch {
    }
  }
  render() {
    if (this.state.error === null) return this.props.children;
    return (0, import_react7.createElement)(
      "div",
      { className: "da-page da-page--error", role: "alert" },
      (0, import_react7.createElement)("h2", { className: "da-title" }, "dsh-assistants: page failed"),
      // The message first: a stack alone leaves the reader guessing at the cause.
      (0, import_react7.createElement)("p", { className: "da-error" }, String(this.state.error?.message ?? this.state.error)),
      (0, import_react7.createElement)("pre", { className: "da-trace" }, String(this.state.error?.stack ?? this.state.error)),
      this.state.info?.componentStack ? (0, import_react7.createElement)("pre", { className: "da-trace da-trace--component" }, String(this.state.info.componentStack).slice(0, 2e3)) : null
    );
  }
};

// src/client/head.js
var import_react9 = require("react");

// src/client/personas.js
var import_react8 = require("react");
var personas = /* @__PURE__ */ new Map();
var inflight = /* @__PURE__ */ new Map();
var listeners = /* @__PURE__ */ new Set();
function emit() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
    }
  }
}
function ensurePersona(sessionId) {
  if (typeof sessionId !== "string" || sessionId === "") return;
  if (personas.has(sessionId) || inflight.has(sessionId)) return;
  const request2 = Promise.resolve().then(() => getDiag(sessionId)).then((answer) => {
    const session = answer?.session ?? null;
    personas.set(sessionId, session === null ? null : { assistant: session.assistant ?? null, user: session.user ?? null, transport: session.transport });
  }).catch(() => {
    personas.set(sessionId, null);
  }).finally(() => {
    inflight.delete(sessionId);
    emit();
  });
  inflight.set(sessionId, request2);
}
function usePersona(sessionId) {
  ensurePersona(sessionId);
  return (0, import_react8.useSyncExternalStore)(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => personas.get(sessionId) ?? null,
    () => personas.get(sessionId) ?? null
  );
}

// src/client/head.js
function resolveOfficialNode(ctx, key, self) {
  try {
    const entries = ctx?.slots?.entries?.("conversation.chat.node");
    if (!Array.isArray(entries)) return null;
    for (const entry of entries) {
      if (entry === null || typeof entry !== "object") continue;
      if (nodeKey(entry) !== key) continue;
      if (entry.component === self) continue;
      const kind = typeof entry.component;
      if ((kind === "function" || kind === "object") && entry.component !== null) return entry.component;
    }
    return null;
  } catch {
    return null;
  }
}
function createTurnHead({ official = null, kind = "assistant" } = {}) {
  return function TurnHead(props) {
    const sessionId = typeof props?.sessionId === "string" ? props.sessionId : "";
    const who = usePersona(sessionId);
    const persona = personaForKind(who, kind);
    const header = persona === null ? null : (0, import_react9.createElement)(
      "div",
      { className: `da-head da-head--${kind}` },
      (0, import_react9.createElement)("span", { className: "da-head__icon" }, persona.icon ?? ""),
      (0, import_react9.createElement)("span", { className: "da-head__name" }, persona.name ?? persona.id)
    );
    const body = official === null ? null : typeof official === "function" ? (0, import_react9.createElement)(official, props) : (0, import_react9.createElement)(official, props);
    if (header === null) return body;
    return (0, import_react9.createElement)("div", { className: "da-turn" }, header, body);
  };
}

// src/client/locales.js
var NS = "dsh-assistants";
var en = {
  "nav.title": "Assistants",
  "tabs.assistants": "Assistants",
  "tabs.users": "Virtual users",
  "tabs.rulesAssistants": "Assistant assignment",
  "tabs.rulesUsers": "User assignment",
  "tabs.embedding": "Memory management",
  "tabs.models": "Models",
  "models.hint": "Which model an assistant is assigned. Default leaves the decision to the host; from the card uses the assistant's own choice; the two explicit policies apply one slot to every assistant.",
  "models.policy": "Model for assistants",
  "models.policy.inherit": "Default",
  "models.policy.card": "From the assistant card",
  "models.policy.advanced": "Advanced",
  "models.policy.simple": "Simplified",
  "models.tier.advanced": "Advanced model",
  "models.tier.simple": "Simplified model",
  "models.provider": "Provider",
  "models.model": "Model",
  "models.effort": "Reasoning effort",
  "models.notChosen": "not chosen",
  "models.effortDefault": "model default",
  "models.effortModelDefault": "default",
  "models.loading": "Asking the host which models it offers\u2026",
  "models.unavailable": "The host did not report its model catalogue, so only the policy can be changed.",
  "persona.model": "Model",
  "persona.modelNone": "not assigned",
  "tabs.scrollLeft": "Scroll tabs left",
  "tabs.scrollRight": "Scroll tabs right",
  "common.save": "Save",
  "common.saving": "Saving\u2026",
  "common.saved": "Saved",
  "common.add": "Add",
  "common.remove": "Remove",
  "common.cancel": "Cancel",
  "common.ok": "OK",
  "rule.moveUp": "Move rule up",
  "rule.moveDown": "Move rule down",
  "rule.fillLinks": "Fill from links",
  "rule.fillLinksHelp": "Here you can fill the group, topic and chat automatically. Paste a link to any message from the chat you need here.",
  "common.duplicate": "Duplicate",
  "common.export": "Export",
  "common.import": "Import",
  "common.restore": "Fill with defaults",
  "common.confirmRestore": "Replace this assistant with the default values? Other entries are not touched.",
  "common.copySuffix": "copy",
  "common.none": "\u2014 none \u2014",
  "common.empty": "Nothing here yet",
  "common.loading": "Loading\u2026",
  "common.error": "Something went wrong",
  "persona.id": "Id",
  "persona.name": "Name",
  "persona.icon": "Icon",
  "persona.randomIcon": "Choose randomly",
  "persona.role": "Role",
  "persona.aliases": "Additional names",
  "persona.aliasesPlaceholder": "Additional names (you can separate them with commas)",
  "persona.aliasesHint": "You can specify several, separated by commas",
  "persona.rolePreset": "Insert role preset",
  "persona.infoAssistant": "About the assistant",
  "persona.infoUser": "General information",
  "persona.permission": "Access mode",
  "rule.assignRequired": "Choose whom this rule assigns.",
  "rule.assignInvalid": "Id may only contain letters, digits, dashes and underscores.",
  "rule.transportInvalid": "Unknown transport.",
  "rule.regexpInvalid": "The regular expression is not valid.",
  "rule.botsUnavailable": "The bot list is unavailable: the host did not report any bots.",
  "rule.transport": "Transport",
  "rule.bot": "Bot",
  "rule.group": "Group",
  "rule.chat": "Chat",
  "rule.thread": "Topic",
  "rule.sender": "Sender",
  "rule.regexp": "Regexp",
  "rule.assign": "Assign",
  "rule.add": "Add rule",
  "rule.defaultHint": "A rule with no conditions is the axis default.",
  "transport.telegram": "Telegram",
  "transport.any": "Any",
  "rule.anyBot": "Any bot",
  "transport.anyHint": "A rule without a transport restriction",
  "transport.nodes": "Device",
  "transport.web": "Web",
  "transport.cron": "Cron",
  "transport.cli": "CLI",
  "transport.unknown": "\u041D\u0435\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u043E \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C",
  "transport.discord": "Discord",
  "transport.slack": "Slack",
  "transport.matrix": "Matrix",
  "transport.whatsapp": "WhatsApp",
  "transport.email": "Email",
  "transport.imessage": "iMessage",
  "transport.feishu": "Feishu",
  "transport.dingtalk": "DingTalk",
  "transport.wecom": "WeCom",
  "transport.wecomApp": "WeCom app",
  "transport.qq": "QQ",
  "transport.weixin": "WeChat",
  "link.title": "Paste a message link",
  "link.apply": "Fill in",
  "link.hint": "The link fills the group/chat and the topic; chat_id and thread_id are read from it.",
  "link.empty": "The link is empty.",
  "link.invalid": "This does not look like a link.",
  "link.notTelegram": "Only Telegram links are understood.",
  "link.publicChannel": "A public channel link has no numeric chat id.",
  "import.empty": "The file is empty.",
  "import.notJson": "This is not JSON.",
  "import.notObject": "The file must contain an object.",
  "import.foreign": "This is another plugin\u2019s export.",
  "import.nothing": "The file has neither assistants nor users.",
  "tabs.details": "Details",
  "tabs.preview": "Final prompt",
  "tabs.memory": "Accumulated memory",
  "memory.forUser": "for this user",
  "memory.forUserHint": "general instructions the assistant should remember",
  "memory.aboutUser": "about the user",
  "memory.memoryBank": "shared memory",
  "memory.notesBank": "assistant's memory",
  "memory.edit": "Edit",
  "memory.noSummary": "no summary yet",
  "memory.refresh": "refresh the summary",
  "memory.empty": "No memory yet",
  "memory.emptyHint": "It appears by itself when the assistant remembers something.",
  "preview.total": "total",
  "preview.ours": "our section",
  "preview.persona": "personas",
  "preview.memory": "memory",
  "preview.instructions": "instructions",
  "preview.fullUnavailable": "Only the plugin section is shown: the host prompt could not be assembled",
  "preview.fullInserted": "Full prompt, with our section inserted by hand \u2014 the host does not build it without a session",
  "preview.fullAsIs": "Full prompt as the host assembled it",
  "preview.memoryTruncated": "memory trimmed",
  "preview.forUser": "for the user",
  "preview.noUser": "without a user",
  "preview.forAssistant": "for the assistant",
  "preview.noAssistant": "without an assistant",
  "preview.hint": "What the model would see for this pair. Read-only.",
  "preview.loading": "Building\u2026",
  "composer.none": "none",
  "composer.assistant": "Assistant",
  "composer.user": "User",
  "composer.hint": "Who answers in this session",
  "head.youAreTalkingTo": "talking to",
  "embedding.model": "Model",
  "embedding.cacheDir": "Cache directory",
  "embedding.vectors": "vectors",
  "embedding.downloading": "downloading",
  "embedding.indexing": "indexing",
  "embedding.ready": "ready",
  "embedding.disabled": "Vector search is disabled",
  "embedding.disabledHint": "Enable it in the plugin config to get semantic search; keyword search keeps working either way.",
  "embedding.unknown": "state unknown",
  "embedding.unknownValue": "unknown",
  "embedding.downloaded": "Downloaded",
  "embedding.size": "Size on disk",
  "embedding.dimension": "Dimension",
  "embedding.lastRun": "Last run",
  "embedding.rows": "rows",
  "embedding.yes": "yes",
  "embedding.no": "no",
  "embedding.notDownloadedHint": "model not downloaded \u2014 vector search is off, keyword search still works",
  "embedding.runningNote": "keeps running on the server after this tab closes",
  "embedding.downloadStarted": "download started",
  "embedding.reindexStarted": "reindex started",
  "embedding.alreadyDone": "already done",
  "embedding.alreadyRunning": "already running",
  "embedding.legend": "State",
  "embedding.status": "Status",
  "embedding.statusDownloaded": "downloaded",
  "embedding.statusNotDownloaded": "not downloaded \u2014 vector search off, keyword search still works",
  "embedding.vectorsLabel": "Vectors",
  "embedding.summaryTitle": "Summary",
  "embedding.bankRows": "Rows",
  "embedding.people": "People",
  "embedding.totals": "Total",
  "embedding.updated": "Updated",
  "embedding.archived": "archived",
  "embedding.vectorized": "vectors",
  "embedding.db": "db",
  "embedding.users": "users",
  "embedding.assistants": "assistants",
  "embedding.download": "Download model",
  "embedding.reindex": "Reindex",
  "bank.memoryTitle": "Shared memory",
  "bank.notesTitle": "Assistant's memory",
  "bank.memoryEmpty": "This bank is empty \u2014 rows appear when the assistant writes long-term memory",
  "bank.notesEmpty": "This bank is empty \u2014 notes appear when the assistant writes to itself",
  "bank.next": "Next"
};
var ru = {
  "nav.title": "\u0410\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u044B",
  "tabs.assistants": "\u0410\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u044B",
  "tabs.users": "\u0412\u0438\u0440\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438",
  "tabs.rulesAssistants": "\u041D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0435 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u043E\u0432",
  "tabs.rulesUsers": "\u041D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439",
  "tabs.embedding": "\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043F\u0430\u043C\u044F\u0442\u044C\u044E",
  "tabs.models": "\u041C\u043E\u0434\u0435\u043B\u0438",
  "models.hint": "\u041A\u0430\u043A\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u0435\u0442\u0441\u044F \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0443. \xAB\u041F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E\xBB \u2014 \u0440\u0435\u0448\u0430\u0435\u0442 \u0445\u043E\u0441\u0442; \xAB\u0438\u0437 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0438\xBB \u2014 \u0431\u0435\u0440\u0451\u043C \u0432\u044B\u0431\u043E\u0440 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430; \u0434\u0432\u0435 \u044F\u0432\u043D\u044B\u0435 \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u0438 \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u044E\u0442 \u043E\u0434\u0438\u043D \u0441\u043B\u043E\u0442 \u0432\u0441\u0435\u043C \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430\u043C.",
  "models.policy": "\u041C\u043E\u0434\u0435\u043B\u044C \u0434\u043B\u044F \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u043E\u0432",
  "models.policy.inherit": "\u041F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E",
  "models.policy.card": "\u0418\u0437 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0438",
  "models.policy.advanced": "\u041F\u0440\u043E\u0434\u0432\u0438\u043D\u0443\u0442\u0430\u044F",
  "models.policy.simple": "\u0423\u043F\u0440\u043E\u0449\u0451\u043D\u043D\u0430\u044F",
  "models.tier.advanced": "\u041F\u0440\u043E\u0434\u0432\u0438\u043D\u0443\u0442\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C",
  "models.tier.simple": "\u0423\u043F\u0440\u043E\u0449\u0451\u043D\u043D\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C",
  "models.provider": "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440",
  "models.model": "\u041C\u043E\u0434\u0435\u043B\u044C",
  "models.effort": "\u0423\u0440\u043E\u0432\u0435\u043D\u044C",
  "models.notChosen": "\u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D\u043E",
  "models.effortDefault": "\u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E \u0443 \u043C\u043E\u0434\u0435\u043B\u0438",
  "models.effortModelDefault": "\u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E",
  "models.loading": "\u0421\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u044E \u0443 \u0445\u043E\u0441\u0442\u0430, \u043A\u0430\u043A\u0438\u0435 \u043C\u043E\u0434\u0435\u043B\u0438 \u043E\u043D \u043F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u0435\u0442\u2026",
  "models.unavailable": "\u0425\u043E\u0441\u0442 \u043D\u0435 \u0441\u043E\u043E\u0431\u0449\u0438\u043B \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u043C\u043E\u0434\u0435\u043B\u0435\u0439, \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u043C\u0435\u043D\u044F\u0442\u044C \u043C\u043E\u0436\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u0443.",
  "persona.model": "\u041C\u043E\u0434\u0435\u043B\u044C",
  "persona.modelNone": "\u043D\u0435 \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u0442\u044C",
  "tabs.scrollLeft": "\u041F\u0440\u043E\u043A\u0440\u0443\u0442\u0438\u0442\u044C \u0432\u043A\u043B\u0430\u0434\u043A\u0438 \u0432\u043B\u0435\u0432\u043E",
  "tabs.scrollRight": "\u041F\u0440\u043E\u043A\u0440\u0443\u0442\u0438\u0442\u044C \u0432\u043A\u043B\u0430\u0434\u043A\u0438 \u0432\u043F\u0440\u0430\u0432\u043E",
  "common.save": "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C",
  "common.saving": "\u0421\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u2026",
  "common.saved": "\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E",
  "common.add": "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C",
  "common.remove": "\u0423\u0434\u0430\u043B\u0438\u0442\u044C",
  "common.cancel": "\u041E\u0442\u043C\u0435\u043D\u0430",
  "common.ok": "\u041E\u041A",
  "rule.moveUp": "\u041F\u0435\u0440\u0435\u043C\u0435\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u0432\u044B\u0448\u0435",
  "rule.moveDown": "\u041F\u0435\u0440\u0435\u043C\u0435\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u043D\u0438\u0436\u0435",
  "rule.fillLinks": "\u0417\u0430\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u043F\u043E \u0441\u0441\u044B\u043B\u043A\u0430\u043C",
  "rule.fillLinksHelp": "\u0417\u0434\u0435\u0441\u044C \u043C\u043E\u0436\u043D\u043E \u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443, \u0442\u043E\u043F\u0438\u043A \u0438 \u0447\u0430\u0442 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438. \u0414\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0441\u044E\u0434\u0430 \u0441\u0441\u044B\u043B\u043A\u0443 \u043D\u0430 \u043B\u044E\u0431\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0438\u0437 \u043D\u0443\u0436\u043D\u043E\u0433\u043E \u0432\u0430\u043C \u0447\u0430\u0442\u0430.",
  "common.duplicate": "\u0414\u0443\u0431\u043B\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
  "common.export": "\u042D\u043A\u0441\u043F\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
  "common.import": "\u0418\u043C\u043F\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
  "common.restore": "\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0442\u0438\u043F\u043E\u0432\u044B\u043C\u0438 \u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F\u043C\u0438",
  "common.confirmRestore": "\u0417\u0430\u043C\u0435\u043D\u0438\u0442\u044C \u043F\u043E\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430 \u0442\u0438\u043F\u043E\u0432\u044B\u043C\u0438 \u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F\u043C\u0438? \u0421\u043E\u0441\u0435\u0434\u043D\u0438\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u043D\u0435 \u0438\u0437\u043C\u0435\u043D\u044F\u0442\u0441\u044F.",
  "common.copySuffix": "\u043A\u043E\u043F\u0438\u044F",
  "common.none": "\u2014 \u043D\u0435\u0442 \u2014",
  "common.empty": "\u041F\u043E\u043A\u0430 \u043F\u0443\u0441\u0442\u043E",
  "common.loading": "\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E\u2026",
  "common.error": "\u0427\u0442\u043E-\u0442\u043E \u043F\u043E\u0448\u043B\u043E \u043D\u0435 \u0442\u0430\u043A",
  "persona.id": "\u0418\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440",
  "persona.name": "\u0418\u043C\u044F",
  "persona.icon": "\u0418\u043A\u043E\u043D\u043A\u0430",
  "persona.randomIcon": "\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u0441\u043B\u0443\u0447\u0430\u0439\u043D\u043E",
  "persona.role": "\u0420\u043E\u043B\u044C",
  "persona.aliases": "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0438\u043C\u0435\u043D\u0430",
  "persona.aliasesPlaceholder": "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0438\u043C\u0435\u043D\u0430 (\u043C\u043E\u0436\u043D\u043E \u043F\u0435\u0440\u0435\u0447\u0438\u0441\u043B\u0438\u0442\u044C \u0447\u0435\u0440\u0435\u0437 \u0437\u0430\u043F\u044F\u0442\u0443\u044E)",
  "persona.aliasesHint": "\u041C\u043E\u0436\u043D\u043E \u0443\u043A\u0430\u0437\u0430\u0442\u044C \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 \u0437\u0430\u043F\u044F\u0442\u0443\u044E",
  "persona.rolePreset": "\u0412\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0440\u043E\u043B\u044C",
  "persona.infoAssistant": "\u041E\u0431\u0449\u0438\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E\u0431 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0435",
  "persona.infoUser": "\u041E\u0431\u0449\u0438\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F",
  "persona.permission": "\u0420\u0435\u0436\u0438\u043C \u0434\u043E\u0441\u0442\u0443\u043F\u0430",
  "rule.assignRequired": "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435, \u043A\u043E\u043C\u0443 \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u0435\u0442 \u043F\u0440\u0430\u0432\u0438\u043B\u043E.",
  "rule.assignInvalid": "\u0412 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u0435 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B \u0431\u0443\u043A\u0432\u044B, \u0446\u0438\u0444\u0440\u044B, \u0434\u0435\u0444\u0438\u0441 \u0438 \u043F\u043E\u0434\u0447\u0451\u0440\u043A\u0438\u0432\u0430\u043D\u0438\u0435.",
  "rule.transportInvalid": "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442.",
  "rule.regexpInvalid": "\u0420\u0435\u0433\u0443\u043B\u044F\u0440\u043D\u043E\u0435 \u0432\u044B\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u0440\u0430\u0437\u0431\u0438\u0440\u0430\u0435\u0442\u0441\u044F.",
  "rule.botsUnavailable": "\u0421\u043F\u0438\u0441\u043E\u043A \u0431\u043E\u0442\u043E\u0432 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D: \u0445\u043E\u0441\u0442 \u043D\u0435 \u0441\u043E\u043E\u0431\u0449\u0438\u043B \u043D\u0438 \u043E\u0434\u043D\u043E\u0433\u043E \u0431\u043E\u0442\u0430.",
  "rule.transport": "\u0422\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442",
  "rule.bot": "\u0411\u043E\u0442",
  "rule.group": "\u0413\u0440\u0443\u043F\u043F\u0430",
  "rule.chat": "\u0427\u0430\u0442",
  "rule.thread": "\u0422\u0435\u043C\u0430",
  "rule.sender": "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044C",
  "rule.regexp": "\u0420\u0435\u0433\u0435\u043A\u0441\u043F",
  "rule.assign": "\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C",
  "rule.add": "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u043E",
  "rule.defaultHint": "\u041F\u0440\u0430\u0432\u0438\u043B\u043E \u0431\u0435\u0437 \u0443\u0441\u043B\u043E\u0432\u0438\u0439 \u2014 \u044D\u0442\u043E \u0434\u0435\u0444\u043E\u043B\u0442 \u043E\u0441\u0438.",
  "transport.telegram": "Telegram",
  "transport.any": "\u041B\u044E\u0431\u043E\u0439",
  "rule.anyBot": "\u041B\u044E\u0431\u043E\u0439 \u0431\u043E\u0442",
  "transport.anyHint": "\u041F\u0440\u0430\u0432\u0438\u043B\u043E \u0431\u0435\u0437 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F \u043F\u043E \u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442\u0443",
  "transport.nodes": "\u0423\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E",
  "transport.web": "Web",
  "transport.cron": "Cron",
  "transport.cli": "CLI",
  "transport.unknown": "Unknown",
  "transport.discord": "Discord",
  "transport.slack": "Slack",
  "transport.matrix": "Matrix",
  "transport.whatsapp": "WhatsApp",
  "transport.email": "Email",
  "transport.imessage": "iMessage",
  "transport.feishu": "Feishu",
  "transport.dingtalk": "DingTalk",
  "transport.wecom": "WeCom",
  "transport.wecomApp": "WeCom-\u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435",
  "transport.qq": "QQ",
  "transport.weixin": "WeChat",
  "link.title": "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0441\u0441\u044B\u043B\u043A\u0443 \u043D\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435",
  "link.apply": "\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C",
  "link.hint": "\u0421\u0441\u044B\u043B\u043A\u0430 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F, \u0447\u0442\u043E\u0431\u044B \u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443/\u0447\u0430\u0442 \u0438 \u0442\u0435\u043C\u0443; \u0438\u0437 \u043D\u0435\u0451 \u0431\u0435\u0440\u0443\u0442\u0441\u044F chat_id \u0438 thread_id.",
  "link.empty": "\u0421\u0441\u044B\u043B\u043A\u0430 \u043F\u0443\u0441\u0442\u0430\u044F.",
  "link.invalid": "\u042D\u0442\u043E \u043D\u0435 \u043F\u043E\u0445\u043E\u0436\u0435 \u043D\u0430 \u0441\u0441\u044B\u043B\u043A\u0443.",
  "link.notTelegram": "\u041F\u043E\u043D\u0438\u043C\u0430\u044E \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0441\u044B\u043B\u043A\u0438 Telegram.",
  "link.publicChannel": "\u0423 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043A\u0430\u043D\u0430\u043B\u0430 \u043D\u0435\u0442 \u0447\u0438\u0441\u043B\u043E\u0432\u043E\u0433\u043E id \u0447\u0430\u0442\u0430.",
  "import.empty": "\u0424\u0430\u0439\u043B \u043F\u0443\u0441\u0442\u043E\u0439.",
  "import.notJson": "\u042D\u0442\u043E \u043D\u0435 JSON.",
  "import.notObject": "\u0412 \u0444\u0430\u0439\u043B\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u043E\u0431\u044A\u0435\u043A\u0442.",
  "import.foreign": "\u042D\u0442\u043E \u044D\u043A\u0441\u043F\u043E\u0440\u0442 \u0434\u0440\u0443\u0433\u043E\u0433\u043E \u043F\u043B\u0430\u0433\u0438\u043D\u0430.",
  "import.nothing": "\u0412 \u0444\u0430\u0439\u043B\u0435 \u043D\u0435\u0442 \u043D\u0438 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u043E\u0432, \u043D\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439.",
  "tabs.details": "\u0421\u0432\u0435\u0434\u0435\u043D\u0438\u044F",
  "tabs.preview": "\u0418\u0442\u043E\u0433\u043E\u0432\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442",
  "tabs.memory": "\u041D\u0430\u043A\u043E\u043F\u043B\u0435\u043D\u043D\u0430\u044F \u043F\u0430\u043C\u044F\u0442\u044C",
  "memory.forUser": "\u0434\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F",
  "memory.forUserHint": "\u0437\u0434\u0435\u0441\u044C \u043E\u0431\u0449\u0438\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438, \u0447\u0442\u043E \u043D\u0443\u0436\u043D\u043E \u043F\u043E\u043C\u043D\u0438\u0442\u044C \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0443",
  "memory.aboutUser": "\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435",
  "memory.memoryBank": "\u043E\u0431\u0449\u0430\u044F \u043F\u0430\u043C\u044F\u0442\u044C",
  "memory.notesBank": "\u043F\u0430\u043C\u044F\u0442\u044C \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430",
  "memory.edit": "\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C",
  "memory.noSummary": "\u0441\u0432\u043E\u0434\u043A\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442",
  "memory.refresh": "\u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u0432\u043E\u0434\u043A\u0443",
  "memory.empty": "\u041F\u0430\u043C\u044F\u0442\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442",
  "memory.emptyHint": "\u041E\u043D\u0430 \u043F\u043E\u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0441\u0430\u043C\u0430, \u043A\u043E\u0433\u0434\u0430 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442 \u0447\u0442\u043E-\u0442\u043E \u0437\u0430\u043F\u043E\u043C\u0438\u043D\u0430\u0435\u0442.",
  "preview.total": "\u0432\u0441\u0435\u0433\u043E",
  "preview.ours": "\u043D\u0430\u0448\u0430 \u0441\u0435\u043A\u0446\u0438\u044F",
  "preview.persona": "\u043F\u0435\u0440\u0441\u043E\u043D\u044B",
  "preview.memory": "\u043F\u0430\u043C\u044F\u0442\u044C",
  "preview.instructions": "\u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438",
  "preview.fullUnavailable": "\u041F\u043E\u043A\u0430\u0437\u0430\u043D\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0435\u043A\u0446\u0438\u044F \u043F\u043B\u0430\u0433\u0438\u043D\u0430: \u043F\u043E\u043B\u043D\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442 \u0445\u043E\u0441\u0442\u0430 \u0441\u043E\u0431\u0440\u0430\u0442\u044C \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C",
  "preview.fullInserted": "\u041F\u043E\u043B\u043D\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442, \u043D\u0430\u0448\u0430 \u0441\u0435\u043A\u0446\u0438\u044F \u0432\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u0430 \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u2014 \u0445\u043E\u0441\u0442 \u0435\u0451 \u0431\u0435\u0437 \u0441\u0435\u0441\u0441\u0438\u0438 \u043D\u0435 \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442",
  "preview.fullAsIs": "\u041F\u043E\u043B\u043D\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442 \u0432 \u0442\u043E\u043C \u0432\u0438\u0434\u0435, \u043A\u0430\u043A \u0435\u0433\u043E \u0441\u043E\u0431\u0440\u0430\u043B \u0445\u043E\u0441\u0442",
  "preview.memoryTruncated": "\u043F\u0430\u043C\u044F\u0442\u044C \u043E\u0431\u0440\u0435\u0437\u0430\u043D\u0430",
  "preview.forUser": "\u0434\u043B\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F",
  "preview.noUser": "\u0431\u0435\u0437 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F",
  "preview.forAssistant": "\u0434\u043B\u044F \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430",
  "preview.noAssistant": "\u0431\u0435\u0437 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430",
  "preview.hint": "\u0422\u043E, \u0447\u0442\u043E \u0443\u0432\u0438\u0434\u0438\u0442 \u043C\u043E\u0434\u0435\u043B\u044C \u0434\u043B\u044F \u044D\u0442\u043E\u0439 \u043F\u0430\u0440\u044B. \u0422\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435.",
  "preview.loading": "\u0421\u043E\u0431\u0438\u0440\u0430\u044E\u2026",
  "composer.none": "\u043D\u0435\u0442",
  "composer.assistant": "\u0410\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442",
  "composer.user": "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C",
  "composer.hint": "\u041A\u0442\u043E \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0432 \u044D\u0442\u043E\u0439 \u0441\u0435\u0441\u0441\u0438\u0438",
  "head.youAreTalkingTo": "\u0433\u043E\u0432\u043E\u0440\u0438\u0442 \u0441",
  "embedding.model": "\u041C\u043E\u0434\u0435\u043B\u044C",
  "embedding.cacheDir": "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u043A\u044D\u0448\u0430",
  "embedding.vectors": "\u0432\u0435\u043A\u0442\u043E\u0440\u043E\u0432",
  "embedding.downloading": "\u0441\u043A\u0430\u0447\u0438\u0432\u0430\u0435\u0442\u0441\u044F",
  "embedding.indexing": "\u0438\u043D\u0434\u0435\u043A\u0441\u0438\u0440\u0443\u0435\u0442\u0441\u044F",
  "embedding.ready": "\u0433\u043E\u0442\u043E\u0432\u043E",
  "embedding.disabled": "\u0412\u0435\u043A\u0442\u043E\u0440\u043D\u044B\u0439 \u043F\u043E\u0438\u0441\u043A \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D",
  "embedding.disabledHint": "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u0435 \u0435\u0433\u043E \u0432 \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u0438 \u043F\u043B\u0430\u0433\u0438\u043D\u0430 \u0434\u043B\u044F \u0441\u0435\u043C\u0430\u043D\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0433\u043E \u043F\u043E\u0438\u0441\u043A\u0430; \u043A\u043B\u044E\u0447\u0435\u0432\u043E\u0439 \u043F\u043E\u0438\u0441\u043A \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0438 \u0431\u0435\u0437 \u043D\u0435\u0433\u043E.",
  "embedding.unknown": "\u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E",
  "embedding.unknownValue": "\u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E",
  "embedding.downloaded": "\u0421\u043A\u0430\u0447\u0430\u043D\u043E",
  "embedding.size": "\u0420\u0430\u0437\u043C\u0435\u0440 \u043D\u0430 \u0434\u0438\u0441\u043A\u0435",
  "embedding.dimension": "\u0420\u0430\u0437\u043C\u0435\u0440\u043D\u043E\u0441\u0442\u044C",
  "embedding.lastRun": "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0437\u0430\u043F\u0443\u0441\u043A",
  "embedding.rows": "\u0441\u0442\u0440\u043E\u043A",
  "embedding.yes": "\u0434\u0430",
  "embedding.no": "\u043D\u0435\u0442",
  "embedding.notDownloadedHint": "\u043C\u043E\u0434\u0435\u043B\u044C \u043D\u0435 \u0441\u043A\u0430\u0447\u0430\u043D\u0430 \u2014 \u0432\u0435\u043A\u0442\u043E\u0440\u043D\u044B\u0439 \u043F\u043E\u0438\u0441\u043A \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D, \u043F\u043E\u0438\u0441\u043A \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u043F\u043E \u0441\u043B\u043E\u0432\u0430\u043C",
  "embedding.runningNote": "\u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u0435\u0442\u0441\u044F \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u044F \u0432\u043A\u043B\u0430\u0434\u043A\u0438",
  "embedding.downloadStarted": "\u0441\u043A\u0430\u0447\u0438\u0432\u0430\u043D\u0438\u0435 \u0437\u0430\u043F\u0443\u0449\u0435\u043D\u043E",
  "embedding.reindexStarted": "\u043F\u0435\u0440\u0435\u0438\u043D\u0434\u0435\u043A\u0441\u0430\u0446\u0438\u044F \u0437\u0430\u043F\u0443\u0449\u0435\u043D\u0430",
  "embedding.alreadyDone": "\u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E",
  "embedding.alreadyRunning": "\u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F",
  "embedding.legend": "\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435",
  "embedding.status": "\u0421\u0442\u0430\u0442\u0443\u0441",
  "embedding.statusDownloaded": "\u0441\u043A\u0430\u0447\u0430\u043D\u0430",
  "embedding.statusNotDownloaded": "\u043D\u0435 \u0441\u043A\u0430\u0447\u0430\u043D\u0430 \u2014 \u0432\u0435\u043A\u0442\u043E\u0440\u043D\u044B\u0439 \u043F\u043E\u0438\u0441\u043A \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D, \u043F\u043E\u0438\u0441\u043A \u043F\u043E \u0441\u043B\u043E\u0432\u0430\u043C \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442",
  "embedding.vectorsLabel": "\u0412\u0435\u043A\u0442\u043E\u0440\u043E\u0432",
  "embedding.summaryTitle": "\u0421\u0432\u043E\u0434\u043A\u0430",
  "embedding.bankRows": "\u0417\u0430\u043F\u0438\u0441\u0435\u0439",
  "embedding.people": "\u041B\u044E\u0434\u0438",
  "embedding.totals": "\u0412\u0441\u0435\u0433\u043E",
  "embedding.updated": "\u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043E",
  "embedding.archived": "\u0430\u0440\u0445\u0438\u0432",
  "embedding.vectorized": "\u0432\u0435\u043A\u0442\u043E\u0440\u044B",
  "embedding.db": "\u0431\u0430\u0437\u0430",
  "embedding.users": "\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439",
  "embedding.assistants": "\u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u043E\u0432",
  "embedding.download": "\u0421\u043A\u0430\u0447\u0430\u0442\u044C \u043C\u043E\u0434\u0435\u043B\u044C",
  "embedding.reindex": "\u041F\u0435\u0440\u0435\u0438\u043D\u0434\u0435\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
  "bank.memoryTitle": "\u041E\u0431\u0449\u0430\u044F \u043F\u0430\u043C\u044F\u0442\u044C",
  "bank.notesTitle": "\u041F\u0430\u043C\u044F\u0442\u044C \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442\u0430",
  "bank.memoryEmpty": "\u041F\u043E\u043A\u0430 \u043F\u0443\u0441\u0442\u043E \u2014 \u0437\u0430\u043F\u0438\u0441\u0438 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F, \u043A\u043E\u0433\u0434\u0430 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442 \u0434\u043E\u043B\u0433\u043E\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u0443\u044E \u043F\u0430\u043C\u044F\u0442\u044C",
  "bank.notesEmpty": "\u041F\u043E\u043A\u0430 \u043F\u0443\u0441\u0442\u043E \u2014 \u0437\u0430\u043C\u0435\u0442\u043A\u0438 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F, \u043A\u043E\u0433\u0434\u0430 \u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442 \u0437\u0430\u043F\u0438\u0448\u0435\u0442 \u0437\u0430\u043C\u0435\u0442\u043A\u0443 \u0441\u0435\u0431\u0435",
  "bank.next": "\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0435"
};
var zh = {
  "nav.title": "\u52A9\u624B",
  "tabs.assistants": "\u52A9\u624B",
  "tabs.users": "\u865A\u62DF\u7528\u6237",
  "tabs.rulesAssistants": "\u52A9\u624B\u5206\u914D",
  "tabs.rulesUsers": "\u7528\u6237\u5206\u914D",
  "tabs.embedding": "\u8BB0\u5FC6\u7BA1\u7406",
  "tabs.models": "\u6A21\u578B",
  "models.hint": "\u7ED9\u52A9\u624B\u6307\u5B9A\u54EA\u4E2A\u6A21\u578B\u3002\u9ED8\u8BA4\u8868\u793A\u4EA4\u7ED9\u4E3B\u673A\u51B3\u5B9A\uFF1B\u6765\u81EA\u5361\u7247\u8868\u793A\u4F7F\u7528\u52A9\u624B\u81EA\u5DF1\u7684\u9009\u62E9\uFF1B\u4E24\u4E2A\u663E\u5F0F\u7B56\u7565\u4F1A\u7ED9\u6240\u6709\u52A9\u624B\u6307\u5B9A\u540C\u4E00\u4E2A\u69FD\u4F4D\u3002",
  "models.policy": "\u52A9\u624B\u4F7F\u7528\u7684\u6A21\u578B",
  "models.policy.inherit": "\u9ED8\u8BA4",
  "models.policy.card": "\u6765\u81EA\u5361\u7247",
  "models.policy.advanced": "\u9AD8\u7EA7",
  "models.policy.simple": "\u7B80\u5316",
  "models.tier.advanced": "\u9AD8\u7EA7\u6A21\u578B",
  "models.tier.simple": "\u7B80\u5316\u6A21\u578B",
  "models.provider": "\u63D0\u4F9B\u65B9",
  "models.model": "\u6A21\u578B",
  "models.effort": "\u63A8\u7406\u7B49\u7EA7",
  "models.notChosen": "\u672A\u9009\u62E9",
  "models.effortDefault": "\u6A21\u578B\u9ED8\u8BA4",
  "models.effortModelDefault": "\u9ED8\u8BA4",
  "models.loading": "\u6B63\u5728\u8BE2\u95EE\u4E3B\u673A\u63D0\u4F9B\u54EA\u4E9B\u6A21\u578B\u2026",
  "models.unavailable": "\u4E3B\u673A\u672A\u62A5\u544A\u6A21\u578B\u76EE\u5F55\uFF0C\u56E0\u6B64\u53EA\u80FD\u4FEE\u6539\u7B56\u7565\u3002",
  "persona.model": "\u6A21\u578B",
  "persona.modelNone": "\u4E0D\u6307\u5B9A",
  "tabs.scrollLeft": "\u5411\u5DE6\u6EDA\u52A8\u6807\u7B7E",
  "tabs.scrollRight": "\u5411\u53F3\u6EDA\u52A8\u6807\u7B7E",
  "common.save": "\u4FDD\u5B58",
  "common.saving": "\u4FDD\u5B58\u4E2D\u2026",
  "common.saved": "\u5DF2\u4FDD\u5B58",
  "common.add": "\u6DFB\u52A0",
  "common.remove": "\u5220\u9664",
  "common.cancel": "\u53D6\u6D88",
  "common.ok": "\u786E\u5B9A",
  "rule.moveUp": "\u4E0A\u79FB\u89C4\u5219",
  "rule.moveDown": "\u4E0B\u79FB\u89C4\u5219",
  "rule.fillLinks": "\u4ECE\u94FE\u63A5\u586B\u5145",
  "rule.fillLinksHelp": "\u8FD9\u91CC\u53EF\u4EE5\u81EA\u52A8\u586B\u5199\u7FA4\u7EC4\u3001\u8BDD\u9898\u548C\u804A\u5929\u3002\u8BF7\u7C98\u8D34\u6240\u9700\u804A\u5929\u4E2D\u4EFB\u610F\u6D88\u606F\u7684\u94FE\u63A5\u3002",
  "common.duplicate": "\u590D\u5236",
  "common.export": "\u5BFC\u51FA",
  "common.import": "\u5BFC\u5165",
  "common.restore": "\u586B\u5145\u9ED8\u8BA4\u503C",
  "common.confirmRestore": "\u7528\u9ED8\u8BA4\u503C\u66FF\u6362\u8BE5\u52A9\u624B\u7684\u6240\u6709\u5B57\u6BB5\uFF1F\u5176\u4ED6\u6761\u76EE\u4E0D\u53D7\u5F71\u54CD\u3002",
  "common.copySuffix": "\u526F\u672C",
  "common.none": "\u2014 \u65E0 \u2014",
  "common.empty": "\u6682\u65E0\u5185\u5BB9",
  "common.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "common.error": "\u51FA\u4E86\u95EE\u9898",
  "persona.id": "\u6807\u8BC6",
  "persona.name": "\u540D\u79F0",
  "persona.icon": "\u56FE\u6807",
  "persona.randomIcon": "\u968F\u673A\u9009\u62E9",
  "persona.role": "\u89D2\u8272",
  "persona.aliases": "\u5176\u4ED6\u540D\u79F0",
  "persona.aliasesPlaceholder": "\u5176\u4ED6\u540D\u79F0\uFF08\u53EF\u7528\u9017\u53F7\u5206\u9694\uFF09",
  "persona.aliasesHint": "\u53EF\u4EE5\u7528\u9017\u53F7\u5206\u9694\u586B\u5199\u591A\u4E2A\u540D\u79F0",
  "persona.rolePreset": "\u63D2\u5165\u89D2\u8272\u9884\u8BBE",
  "persona.infoAssistant": "\u5173\u4E8E\u52A9\u624B\u7684\u8BF4\u660E",
  "persona.infoUser": "\u4E00\u822C\u4FE1\u606F",
  "persona.permission": "\u8BBF\u95EE\u6A21\u5F0F",
  "rule.assignRequired": "\u8BF7\u9009\u62E9\u8BE5\u89C4\u5219\u5206\u914D\u7ED9\u8C01\u3002",
  "rule.assignInvalid": "\u6807\u8BC6\u53EA\u80FD\u5305\u542B\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u77ED\u6A2A\u7EBF\u548C\u4E0B\u5212\u7EBF\u3002",
  "rule.transportInvalid": "\u672A\u77E5\u4F20\u8F93\u65B9\u5F0F\u3002",
  "rule.regexpInvalid": "\u6B63\u5219\u8868\u8FBE\u5F0F\u65E0\u6548\u3002",
  "rule.botsUnavailable": "\u673A\u5668\u4EBA\u5217\u8868\u4E0D\u53EF\u7528\uFF1A\u5BBF\u4E3B\u672A\u62A5\u544A\u4EFB\u4F55\u673A\u5668\u4EBA\u3002",
  "rule.transport": "\u4F20\u8F93",
  "rule.bot": "\u673A\u5668\u4EBA",
  "rule.group": "\u7FA4\u7EC4",
  "rule.chat": "\u804A\u5929",
  "rule.thread": "\u8BDD\u9898",
  "rule.sender": "\u53D1\u9001\u8005",
  "rule.regexp": "\u6B63\u5219",
  "rule.assign": "\u5206\u914D\u7ED9",
  "rule.add": "\u6DFB\u52A0\u89C4\u5219",
  "rule.defaultHint": "\u6CA1\u6709\u6761\u4EF6\u7684\u89C4\u5219\u5C31\u662F\u8BE5\u8F74\u7684\u9ED8\u8BA4\u503C\u3002",
  "transport.telegram": "Telegram",
  "transport.any": "\u4EFB\u610F",
  "rule.anyBot": "\u4EFB\u610F\u673A\u5668\u4EBA",
  "transport.anyHint": "\u4E0D\u9650\u5236\u4F20\u8F93\u65B9\u5F0F\u7684\u89C4\u5219",
  "transport.nodes": "\u8BBE\u5907",
  "transport.web": "\u7F51\u9875",
  "transport.cron": "\u5B9A\u65F6\u4EFB\u52A1",
  "transport.cli": "CLI",
  "transport.unknown": "\u672A\u77E5",
  "transport.discord": "Discord",
  "transport.slack": "Slack",
  "transport.matrix": "Matrix",
  "transport.whatsapp": "WhatsApp",
  "transport.email": "\u7535\u5B50\u90AE\u4EF6",
  "transport.imessage": "iMessage",
  "transport.feishu": "\u98DE\u4E66",
  "transport.dingtalk": "\u9489\u9489",
  "transport.wecom": "\u4F01\u4E1A\u5FAE\u4FE1",
  "transport.wecomApp": "\u4F01\u4E1A\u5FAE\u4FE1\u5E94\u7528",
  "transport.qq": "QQ",
  "transport.weixin": "\u5FAE\u4FE1",
  "link.title": "\u7C98\u8D34\u6D88\u606F\u94FE\u63A5",
  "link.apply": "\u586B\u5165",
  "link.hint": "\u94FE\u63A5\u7528\u4E8E\u586B\u5199\u7FA4\u7EC4/\u804A\u5929\u548C\u8BDD\u9898\uFF1B\u4ECE\u4E2D\u53D6\u51FA chat_id \u548C thread_id\u3002",
  "link.empty": "\u94FE\u63A5\u4E3A\u7A7A\u3002",
  "link.invalid": "\u8FD9\u770B\u8D77\u6765\u4E0D\u50CF\u662F\u94FE\u63A5\u3002",
  "link.notTelegram": "\u53EA\u8BC6\u522B Telegram \u94FE\u63A5\u3002",
  "link.publicChannel": "\u516C\u5F00\u9891\u9053\u94FE\u63A5\u6CA1\u6709\u6570\u5B57\u804A\u5929\u6807\u8BC6\u3002",
  "import.empty": "\u6587\u4EF6\u4E3A\u7A7A\u3002",
  "import.notJson": "\u8FD9\u4E0D\u662F JSON\u3002",
  "import.notObject": "\u6587\u4EF6\u5FC5\u987B\u5305\u542B\u5BF9\u8C61\u3002",
  "import.foreign": "\u8FD9\u662F\u5176\u4ED6\u63D2\u4EF6\u7684\u5BFC\u51FA\u6587\u4EF6\u3002",
  "import.nothing": "\u6587\u4EF6\u91CC\u65E2\u6CA1\u6709\u52A9\u624B\u4E5F\u6CA1\u6709\u7528\u6237\u3002",
  "tabs.details": "\u4FE1\u606F",
  "tabs.preview": "\u6700\u7EC8\u63D0\u793A\u8BCD",
  "tabs.memory": "\u79EF\u7D2F\u7684\u8BB0\u5FC6",
  "memory.forUser": "\u7ED9\u6B64\u7528\u6237\u7684\u8BF4\u660E",
  "memory.forUserHint": "\u8FD9\u91CC\u5199\u52A9\u624B\u9700\u8981\u8BB0\u4F4F\u7684\u901A\u7528\u8BF4\u660E",
  "memory.aboutUser": "\u5173\u4E8E\u7528\u6237",
  "memory.memoryBank": "\u5171\u540C\u8BB0\u5FC6",
  "memory.notesBank": "\u52A9\u624B\u7684\u8BB0\u5FC6",
  "memory.edit": "\u7F16\u8F91",
  "memory.noSummary": "\u6682\u65E0\u6458\u8981",
  "memory.refresh": "\u66F4\u65B0\u6458\u8981",
  "memory.empty": "\u6682\u65E0\u8BB0\u5FC6",
  "memory.emptyHint": "\u5F53\u52A9\u624B\u8BB0\u4F4F\u5185\u5BB9\u65F6\u4F1A\u81EA\u52A8\u51FA\u73B0\u3002",
  "preview.total": "\u603B\u8BA1",
  "preview.ours": "\u6211\u4EEC\u7684\u90E8\u5206",
  "preview.persona": "\u4EBA\u8BBE",
  "preview.memory": "\u8BB0\u5FC6",
  "preview.instructions": "\u8BF4\u660E",
  "preview.fullUnavailable": "\u4EC5\u663E\u793A\u63D2\u4EF6\u90E8\u5206\uFF1A\u65E0\u6CD5\u751F\u6210\u5BBF\u4E3B\u5B8C\u6574\u63D0\u793A\u8BCD",
  "preview.fullInserted": "\u5B8C\u6574\u63D0\u793A\u8BCD\uFF0C\u6211\u4EEC\u7684\u90E8\u5206\u4E3A\u624B\u52A8\u63D2\u5165\uFF08\u5BBF\u4E3B\u65E0\u4F1A\u8BDD\u65F6\u4E0D\u4F1A\u751F\u6210\uFF09",
  "preview.fullAsIs": "\u5BBF\u4E3B\u751F\u6210\u7684\u5B8C\u6574\u63D0\u793A\u8BCD",
  "preview.memoryTruncated": "\u8BB0\u5FC6\u5DF2\u88C1\u526A",
  "preview.forUser": "\u9762\u5411\u7528\u6237",
  "preview.noUser": "\u4E0D\u5E26\u7528\u6237",
  "preview.forAssistant": "\u9762\u5411\u52A9\u624B",
  "preview.noAssistant": "\u4E0D\u5E26\u52A9\u624B",
  "preview.hint": "\u6A21\u578B\u5C06\u770B\u5230\u7684\u5185\u5BB9\uFF0C\u53EA\u8BFB\u3002",
  "preview.loading": "\u6B63\u5728\u751F\u6210\u2026",
  "composer.none": "\u65E0",
  "composer.assistant": "\u52A9\u624B",
  "composer.user": "\u7528\u6237",
  "composer.hint": "\u6B64\u4F1A\u8BDD\u7531\u8C01\u56DE\u7B54",
  "head.youAreTalkingTo": "\u6B63\u5728\u4E0E",
  "embedding.model": "\u6A21\u578B",
  "embedding.cacheDir": "\u7F13\u5B58\u76EE\u5F55",
  "embedding.vectors": "\u4E2A\u5411\u91CF",
  "embedding.downloading": "\u4E0B\u8F7D\u4E2D",
  "embedding.indexing": "\u7D22\u5F15\u4E2D",
  "embedding.ready": "\u5C31\u7EEA",
  "embedding.disabled": "\u5411\u91CF\u641C\u7D22\u5DF2\u5173\u95ED",
  "embedding.disabledHint": "\u5728\u63D2\u4EF6\u914D\u7F6E\u4E2D\u5F00\u542F\u4EE5\u83B7\u5F97\u8BED\u4E49\u641C\u7D22\uFF1B\u5173\u952E\u8BCD\u641C\u7D22\u59CB\u7EC8\u53EF\u7528\u3002",
  "embedding.unknown": "\u72B6\u6001\u672A\u77E5",
  "embedding.unknownValue": "\u672A\u77E5",
  "embedding.downloaded": "\u5DF2\u4E0B\u8F7D",
  "embedding.size": "\u78C1\u76D8\u5927\u5C0F",
  "embedding.dimension": "\u7EF4\u5EA6",
  "embedding.lastRun": "\u4E0A\u6B21\u8FD0\u884C",
  "embedding.rows": "\u884C",
  "embedding.yes": "\u662F",
  "embedding.no": "\u5426",
  "embedding.notDownloadedHint": "\u6A21\u578B\u672A\u4E0B\u8F7D \u2014 \u5411\u91CF\u641C\u7D22\u5173\u95ED\uFF0C\u5173\u952E\u8BCD\u641C\u7D22\u4ECD\u53EF\u7528",
  "embedding.runningNote": "\u5173\u95ED\u6B64\u6807\u7B7E\u9875\u540E\u4ECD\u5728\u670D\u52A1\u5668\u4E0A\u8FD0\u884C",
  "embedding.downloadStarted": "\u4E0B\u8F7D\u5DF2\u5F00\u59CB",
  "embedding.reindexStarted": "\u91CD\u5EFA\u7D22\u5F15\u5DF2\u5F00\u59CB",
  "embedding.alreadyDone": "\u5DF2\u5B8C\u6210",
  "embedding.alreadyRunning": "\u5DF2\u5728\u8FD0\u884C",
  "embedding.legend": "\u72B6\u6001",
  "embedding.status": "\u72B6\u6001",
  "embedding.statusDownloaded": "\u5DF2\u4E0B\u8F7D",
  "embedding.statusNotDownloaded": "\u672A\u4E0B\u8F7D \u2014 \u5411\u91CF\u641C\u7D22\u5173\u95ED\uFF0C\u5173\u952E\u8BCD\u641C\u7D22\u4ECD\u53EF\u7528",
  "embedding.vectorsLabel": "\u5411\u91CF",
  "embedding.summaryTitle": "\u6458\u8981",
  "embedding.bankRows": "\u8BB0\u5F55",
  "embedding.people": "\u5BF9\u8C61",
  "embedding.totals": "\u603B\u8BA1",
  "embedding.updated": "\u66F4\u65B0",
  "embedding.archived": "\u5F52\u6863",
  "embedding.vectorized": "\u5411\u91CF",
  "embedding.db": "\u5E93",
  "embedding.users": "\u7528\u6237",
  "embedding.assistants": "\u52A9\u624B",
  "embedding.download": "\u4E0B\u8F7D\u6A21\u578B",
  "embedding.reindex": "\u91CD\u65B0\u7D22\u5F15",
  "bank.memoryTitle": "\u5171\u540C\u8BB0\u5FC6",
  "bank.notesTitle": "\u52A9\u624B\u7684\u8BB0\u5FC6",
  "bank.memoryEmpty": "\u76EE\u524D\u4E3A\u7A7A\u2014\u2014\u5F53\u52A9\u624B\u4FDD\u5B58\u957F\u671F\u8BB0\u5FC6\u65F6\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u8BB0\u5F55",
  "bank.notesEmpty": "\u76EE\u524D\u4E3A\u7A7A\u2014\u2014\u5F53\u52A9\u624B\u7ED9\u81EA\u5DF1\u5199\u4FBF\u6761\u65F6\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u8BB0\u5F55",
  "bank.next": "\u4E0B\u4E00\u9875"
};
var DICTIONARIES = Object.freeze({ en, ru, zh });

// src/client/styles.js
var CSS = `
/* One row with even gaps: fixed label width, equal select widths and heights, and a
   little air between the row and the composer itself. */
.da-composer { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; margin: 0 0 8px; position: relative; top: 2px; }
/* Hero options use compact host-style menu buttons, not native form controls. */
.da-hero-picker { position: relative; }
.da-hero-picker__button { align-items: center; background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; display: inline-flex; font: inherit; gap: 6px; height: 28px; line-height: 1; padding: 4px 7px; white-space: nowrap; }
.da-hero-picker__button:hover:not(:disabled), .da-hero-picker__button[aria-expanded="true"] { background: rgba(127,127,127,.12); }
.da-hero-picker__button:disabled { cursor: default; opacity: .5; }
.da-hero-picker__label { overflow: hidden; text-overflow: ellipsis; }
.da-hero-picker__chevron { font-size: 14px; line-height: 1; opacity: .75; }
.da-hero-picker__menu { background: var(--dsw-alias-bg-layer-2, #242424); border: 1px solid rgba(127,127,127,.35); border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.28); display: flex; flex-direction: column; gap: 2px; left: 0; min-width: 150px; padding: 4px; position: absolute; top: calc(100% + 3px); z-index: 20; }
.da-hero-picker__option { background: transparent; border: 0; border-radius: 5px; color: inherit; cursor: pointer; font: inherit; padding: 6px 8px; text-align: left; white-space: nowrap; }
.da-hero-picker__option:hover, .da-hero-picker__option[aria-checked="true"] { background: rgba(127,127,127,.16); }
@media (max-width: 560px) {
  .da-composer { align-items: stretch; flex-direction: column; }
  .da-composer__label > span { min-width: 0; }
  .da-composer__select { width: 100%; }
}
.da-composer__error { color: #e05252; }
/* Read-only mode: the same two values as plain labels, no control to click. */
.da-composer__static { font-size: 12px; opacity: .85; }
.da-page { display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; height: 100%; min-height: 0; overflow: hidden; }
.da-page--error { color: #e05252; }
.da-title { font-size: 18px; margin: 0; }
/* Real tabs, the same shape dsh-agent-profiles uses: a bottom rule with the active
   tab sitting on it, rounded at the top only. */
/* The tab bar: arrows at the ends, the strip scrolling between them with no
   visible scrollbar \u2014 the shape dsh-im's settings tabs use. */
.da-tabsbar { align-items: center; border-bottom: 1px solid rgba(127,127,127,.35); display: flex; gap: 4px; min-width: 0; }
.da-tabs__scroll { align-items: center; background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; display: inline-flex; flex: 0 0 26px; height: 28px; justify-content: center; padding: 0; width: 26px; }
.da-tabs__scroll:hover:not(:disabled) { background: rgba(127,127,127,.14); }
.da-tabs__scroll:disabled { cursor: default; opacity: .3; }
.da-tabs__list { display: flex; gap: 3px; min-width: 100%; width: max-content; }
/* One line, always: a second row of tabs eats the vertical space this page is
   fighting for. On a narrow screen the row scrolls sideways instead. */
.da-tabs { display: flex; flex: 1 1 auto; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; scroll-behavior: smooth; scrollbar-width: none; }
.da-tabs::-webkit-scrollbar { display: none; }
.da-tab { flex: 0 0 auto; white-space: nowrap; padding: 4px 11px; margin-bottom: -1px; border: 1px solid transparent; border-bottom: none; border-radius: 8px 8px 0 0; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.da-tab:hover { color: inherit; background: rgba(127,127,127,.08); }
.da-tab-on { border-color: rgba(127,127,127,.35); background: rgba(127,127,127,.12); font-weight: 600; }
.da-panel { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; }
.da-section { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; }
/* The rule list scrolls inside the panel; the add button sits under it, in flow. */
.da-rules { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; padding-right: 2px; }
.da-rules__add { align-self: flex-start; flex: 0 0 auto; }
/* Persona controls are four vertical stacks arranged as columns. */
.da-persona-toolbar { align-items: start; display: grid; gap: 8px; grid-template-columns: auto minmax(150px, 1fr) auto auto; }
.da-persona-toolbar__row { align-items: stretch; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.da-persona-toolbar__row--list { min-width: 0; }
.da-persona-toolbar__row--save { align-items: flex-start; align-self: start; }
.da-persona-toolbar__row--primary > .da-button, .da-persona-toolbar__row--files > .da-button, .da-role-preset-menu > .da-button { align-items: center; display: inline-flex; flex: 0 0 30px; height: 30px; justify-content: center; min-width: 30px; padding: 0; width: 30px; }
.da-persona-toolbar .da-button--square { align-items: center; display: inline-flex; justify-content: center; }
.da-role-preset-menu { position: relative; width: max-content; }
.da-role-preset-menu__popup { background: var(--da-surface, Canvas); border: 1px solid rgba(127,127,127,.35); border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,.2); display: flex; flex-direction: column; left: 0; min-width: 180px; padding: 4px; position: absolute; top: calc(100% + 4px); z-index: 20; }
.da-role-preset-menu__item { background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; font: inherit; padding: 6px 8px; text-align: left; }
.da-role-preset-menu__item:hover, .da-role-preset-menu__item:focus-visible { background: rgba(127,127,127,.12); }
.da-role-preset-menu .da-button--square { height: 30px; min-width: 30px; padding: 0; width: 30px; }
.da-list__title { font-size: 13px; font-weight: 600; margin: 0; padding: 4px 2px; }
.da-list { border: 1px solid rgba(127,127,127,.25); border-radius: 0 0 10px 10px; border-top: none; display: flex; flex-direction: column; min-height: 96px; max-height: 150px; overflow: auto; width: 100%; }
.da-list__empty { padding: 8px; }
.da-item { align-items: center; background: transparent; border: 1px solid transparent; border-radius: 8px; color: inherit; cursor: pointer; display: flex; gap: 6px; margin: 2px 4px; padding: 4px 8px; text-align: left; }
.da-item:hover { background: rgba(127,127,127,.1); }
.da-item--active { background: rgba(127,127,127,.16); border-color: rgba(127,127,127,.45); }
.da-item__icon { font-size: 15px; }
.da-item__name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.da-button--icon { align-items: center; display: flex; justify-content: center; min-width: 30px; padding: 6px 8px; }
.da-icon-field { align-items: center; box-sizing: border-box; display: flex; gap: 4px; max-width: 100%; min-width: 0; overflow: hidden; width: 100%; }
.da-icon-field .da-icon-input { box-sizing: border-box; flex: 1 1 0; min-width: 0; max-width: 100%; width: 0; }
.da-icon-field .da-button { box-sizing: border-box; flex: 0 0 28px; min-width: 28px; padding: 4px 0; width: 28px; }
.da-icon-input { text-align: center; }
.da-field-with-hint { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.da-button--delete { white-space: nowrap; }
.da-persona-toolbar__row--save { gap: 6px; }
/* The save column: one button, its own width, centred against the list. */
.da-col--save { align-items: center; display: flex; flex-direction: column; justify-content: center; }
/* Save button and its status: one under the other, its own width. */
.da-save { align-items: center; display: flex; flex-direction: column; gap: 4px; }
.da-save .da-button { width: auto; white-space: nowrap; }
/* The form area never collapses below half of the panel: with an open inspector the
   buttons used to slide out of reach. Inner scrolling takes over instead. */
.da-details, .da-memory, .da-preview { min-height: max(50%, 220px); }
.da-details { box-sizing: border-box; max-width: 100%; min-width: 0; overflow: hidden; }
.da-memory { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: max(50%, 220px); overflow: auto; }
.da-memcols { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); min-height: 0; overflow: auto; }
.da-memcol { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.da-memcol__title { font-size: 12px; font-weight: 600; margin: 0; opacity: .85; }
.da-memcol__empty { border: 1px dashed rgba(127,127,127,.35); border-radius: 8px; padding: 8px; }
.da-memrow { align-items: stretch; border: 1px solid rgba(127,127,127,.25); border-radius: 8px; display: flex; gap: 6px; padding: 6px; }
.da-summary { align-items: flex-start; display: flex; gap: 6px; justify-content: space-between; }
.da-summary__text { flex: 1 1 auto; font-size: 12px; opacity: .9; overflow-wrap: anywhere; white-space: pre-wrap; }
.da-summary__tools { display: flex; flex: 0 0 auto; gap: 4px; }
.da-summary__rule { border: 0; border-top: 1px solid rgba(127,127,127,.3); margin: 6px 0; width: 100%; }
.da-memrow__order, .da-memrow__tools { display: flex; flex: 0 0 auto; flex-direction: column; gap: 4px; }
.da-button--square { height: 26px; min-width: 26px; padding: 0; width: 26px; }
.da-memrow__body { flex: 1 1 auto; min-width: 0; }
.da-memrow__text { font-size: 12px; overflow-wrap: anywhere; white-space: pre-wrap; }
.da-memrow__edit { display: flex; flex-direction: column; gap: 6px; }
.da-memrow__edit .da-area { min-height: 100px; }
/* Edit-mode buttons: the block is as wide as the field, the two squares sit right. */
.da-memrow__actions { align-items: center; display: flex; gap: 6px; justify-content: flex-end; width: 100%; }
.da-memrow__actions .da-button { flex: 0 0 auto; }
.da-inner-tabs { border-bottom: 1px solid rgba(127,127,127,.35); display: flex; gap: 3px; margin-bottom: 4px; }
.da-preview { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: 0; }
/* The details panel is a column too, so its growing field cannot push past the card. */
.da-details { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: max(50%, 220px); min-width: 0; max-width: 100%; overflow: hidden; }
.da-preview__selects { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.da-area--preview { flex: 1 1 auto; min-height: 160px; resize: none; }
.da-panel { scroll-padding-bottom: 12px; }
/* Captions are content, never an overlay: they hold their line above the field. */
.da-preview > .da-hint, .da-preview > .da-error { flex: 0 0 auto; margin: 0; }
.da-save .da-button { width: auto; white-space: nowrap; }
.da-button--primary { font-weight: 600; }
.da-button--primary:disabled { cursor: default; opacity: .45; }
.da-tab__dirty { margin-left: 5px; opacity: .8; }
.da-glyph { display: block; }
@media (max-width: 620px) {
  .da-persona-toolbar { grid-template-columns: auto minmax(0, 1fr); }
  .da-persona-toolbar__row--list { grid-column: 1 / -1; grid-row: 2; }
  .da-persona-toolbar__row--files { grid-column: 1; grid-row: 3; }
  .da-persona-toolbar__row--save { grid-column: 2; grid-row: 3; }
  .da-grid--user { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .da-grid--user > .da-field:nth-child(3) { grid-column: 1 / -1; }
  .da-persona-role-aliases { grid-template-columns: 1fr; }
  .da-footer { position: static; }
}
/* Cards are content-sized. Only the persona form grows; giving every card
   'flex: 1 1 auto' made the rule cards shrink into each other. */
.da-card { border: 1px solid rgba(127,127,127,.25); border-radius: 10px; display: flex; flex: 0 0 auto; flex-direction: column; gap: 8px; padding: 12px; }
.da-card--form { flex: 1 1 auto; min-height: 0; min-width: 0; max-width: 100%; overflow: hidden; }
.da-card__head { align-items: center; display: flex; gap: 8px; justify-content: space-between; }
.da-card__head code { opacity: .6; font-size: 11px; }
.da-card__actions { align-items: center; display: flex; gap: 4px; }
.da-icon-button { align-items: center; display: inline-flex; justify-content: center; min-height: 28px; min-width: 28px; padding: 4px; }
.da-toolbar__separator { background: rgba(127,127,127,.35); height: 18px; margin: 0 2px; width: 1px; }
.da-link-popup { border: 1px solid rgba(127,127,127,.35); border-radius: 8px; display: flex; flex-direction: column; gap: 6px; padding: 8px; }
.da-link-popup__row { align-items: center; display: flex; gap: 6px; }
.da-link-popup__row .da-input { flex: 1 1 auto; min-width: 0; }
.da-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; min-width: 0; }
.da-input, .da-area { background: rgba(127,127,127,.08); border: 1px solid rgba(127,127,127,.3); border-radius: 8px; color: inherit; font: inherit; padding: 6px 8px; width: 100%; box-sizing: border-box; }
/* The text field takes whatever height is left in the card and scrolls inside,
   so the form reaches the bottom of the window without the page scrolling. */
.da-area { box-sizing: border-box; flex: 1 1 auto; min-height: 0; max-width: 100%; resize: none; overflow: auto; }
.da-button { border: 1px solid rgba(127,127,127,.4); border-radius: 8px; background: rgba(127,127,127,.12); color: inherit; cursor: pointer; padding: 6px 12px; }
.da-button--ghost { border-color: transparent; background: transparent; padding: 2px 6px; }
.da-button:disabled { cursor: default; opacity: .4; }
/* Compact action inside the embedding card: small, never stretched to the row. */
.da-button--compact { flex: 0 0 auto; font-size: 12px; line-height: 1.2; padding: 3px 9px; width: auto; white-space: nowrap; }
/* The embedding card: a fieldset with three label|value rows. */
.da-embedding { border: 0; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; }
.da-embedding legend { font-weight: 600; margin: 0 0 2px; padding: 0; }
.da-embedding__row { align-items: center; display: grid; gap: 8px; grid-template-columns: auto 1fr auto; }
.da-embedding__label { color: rgba(127,127,127,.9); white-space: nowrap; }
/* Read-only bank list: meta line above the body, a rule between cards. */
.da-bank { display: flex; flex-direction: column; }
.da-bank-row { border-bottom: 1px solid rgba(127,127,127,.2); padding: 6px 0; }
.da-bank-row:last-of-type { border-bottom: 0; }
.da-bank-row__meta { align-items: center; color: rgba(127,127,127,.9); display: flex; gap: 8px; }
.da-bank-row__ttl { border: 1px solid rgba(127,127,127,.35); border-radius: 999px; font-size: 0.85em; line-height: 1.2; padding: 0 6px; white-space: nowrap; }
.da-bank-row__body { font-size: 0.9em; margin-top: 2px; }
/* The footer owns a row of its own: sticky at the bottom with an opaque backdrop,
   so the hint under the link field is never covered by the button. */
/* The save row is part of the page, not a raised layer: the theme's layer-1 token
   painted it darker than everything around it, which read as a black band under a grey
   form. Transparent shows the same surface as the cards, and a static position keeps
   the row from covering content it no longer has an opaque background to hide. */
.da-footer { align-items: center; background: transparent; border-top: 1px solid rgba(127,127,127,.2); display: flex; flex: 0 0 auto; justify-content: flex-end; margin-top: 4px; padding: 8px 0 2px; position: static; z-index: 2; }
/* The form's own footer: the button keeps its natural width and sits in the corner. */
.da-status--ok { color: #3fa45b; }
.da-status--warn { color: #c8963e; }
.da-status--error { color: #e05252; }
.da-error { color: #e05252; font-size: 12px; }
.da-hint { font-size: 12px; opacity: .7; margin: 0; }
/* A field that is stored but currently inert (the assistant's model under another policy). */
.da-field--muted .da-field__label { opacity: .55; }
/* The two model slots sit side by side: they are the same three selects twice. */
.da-models__slot { display: grid; gap: 8px; }
@media (min-width: 900px) {
  .da-models__slot { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .da-models__slot > legend { grid-column: 1 / -1; }
}
.da-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); min-width: 0; }
.da-grid--user { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 2fr); }
.da-persona-role-aliases { display: grid; gap: 8px; grid-template-columns: 2fr 3fr; min-width: 0; }
/* Fields that grow sit outside the grid: a grid row is content-sized and would
   pin the textarea to its minimum. */
.da-field--grow { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.da-field--grow .da-area { flex: 1 1 auto; }
.da-link { align-items: end; display: flex; gap: 8px; }
.da-table { border-collapse: collapse; font-size: 12px; width: 100%; }
.da-table th, .da-table td { border-bottom: 1px solid rgba(127,127,127,.25); padding: 6px 8px; text-align: left; }
.da-turn { display: flex; flex-direction: column; gap: 4px; }
.da-head { align-items: center; display: flex; font-size: 12px; gap: 4px; opacity: .8; }
.da-head--assistant { justify-content: flex-start; }
/* A person's own message is right-aligned, so the name follows it. */
.da-head--user { flex-direction: row; justify-content: flex-end; }
`;
var mounted = null;
function mountStyle(documentRef = globalThis.document) {
  if (documentRef === void 0 || documentRef === null) return () => {
  };
  if (mounted !== null) {
    return () => {
    };
  }
  const element = documentRef.createElement("style");
  element.setAttribute("data-plugin", "dsh-assistants");
  element.textContent = CSS;
  documentRef.head.appendChild(element);
  mounted = element;
  return () => {
    try {
      element.remove();
    } catch {
    }
    if (mounted === element) mounted = null;
  };
}

// src/client/mounting.js
var COMPOSER_SLOTS = Object.freeze([
  "conversation.hero.options",
  "conversation.input.left",
  "conversation.input.dock",
  "conversation.input.overlay",
  "conversation.composer.dock",
  "conversation.input.activity"
]);
var SLOT_MISSING = "slot-missing";
function describeError(error) {
  const message = typeof error?.message === "string" && error.message !== "" ? error.message : String(error);
  const stack = typeof error?.stack === "string" ? error.stack.split("\n").slice(1, 4).map((line) => line.trim()).join(" | ") : "";
  const slotMissing = /not registered|no such slot|unknown slot|slot .*does not exist|is not a slot/i.test(message);
  return { kind: slotMissing ? SLOT_MISSING : "error", message, stack };
}
function safeMount(ctx, label, run) {
  try {
    run();
    return { ok: true };
  } catch (error) {
    const detail = describeError(error);
    try {
      console.warn(
        `[dsh-assistants] ${label} failed (${detail.kind}): ${detail.message}${detail.stack ? ` @ ${detail.stack}` : ""}`
      );
    } catch {
    }
    return { ok: false, error: detail };
  }
}
function pickComposerSlot(ctx, warn = null) {
  for (const name of COMPOSER_SLOTS) {
    try {
      let found = false;
      ctx.slots.inject(name, () => {
        found = true;
        return () => {
        };
      });
      if (found) return name;
    } catch {
    }
  }
  if (warn !== null) {
    warn(`none of the composer slots exist (${COMPOSER_SLOTS.join(", ")}): the pickers stay off`);
  }
  return null;
}
var COMPOSER_RETRY_DELAYS = Object.freeze([200, 500, 1e3, 2e3]);
function watchComposerSlot({
  ctx,
  onFound,
  warn = null,
  timer = setTimeout,
  clear = clearTimeout,
  delays = COMPOSER_RETRY_DELAYS
} = {}) {
  const state = { tried: [...COMPOSER_SLOTS], found: null, attempts: 0 };
  const timers = [];
  const unsubscribes = [];
  let warned = false;
  let stopped = false;
  const attempt = () => {
    if (stopped || state.found !== null) return;
    state.attempts += 1;
    const name = pickComposerSlot(ctx, null);
    if (name === null) return;
    state.found = name;
    stopTimers();
    try {
      onFound?.(name);
    } catch {
    }
  };
  function stopTimers() {
    for (const handle of timers.splice(0)) clear(handle);
    for (const off of unsubscribes.splice(0)) {
      try {
        off?.();
      } catch {
      }
    }
  }
  attempt();
  if (state.found === null) {
    for (const name of COMPOSER_SLOTS) {
      try {
        const off = ctx?.slots?.subscribe?.(name, () => attempt());
        if (typeof off === "function") unsubscribes.push(off);
      } catch {
      }
    }
    let elapsed = 0;
    for (const delay of delays) {
      elapsed += delay;
      timers.push(
        timer(() => {
          attempt();
          if (state.found === null && !warned && elapsed >= delays.reduce((sum, value) => sum + value, 0)) {
            warned = true;
            warn?.(`none of the composer slots exist (${COMPOSER_SLOTS.join(", ")}): the pickers stay off`);
          }
        }, elapsed)
      );
    }
  }
  return {
    get tried() {
      return state.tried;
    },
    get found() {
      return state.found;
    },
    get attempts() {
      return state.attempts;
    },
    /** Forget a slot that disappeared: the watcher may look for it again. */
    reset() {
      state.found = null;
    },
    stop: stopTimers
  };
}
function watchSlotEntry({
  ctx,
  slot,
  accept,
  onFound,
  warn = null,
  timer = setTimeout,
  clear = clearTimeout,
  delays = COMPOSER_RETRY_DELAYS
} = {}) {
  const entriesOf = () => {
    try {
      const list = ctx?.slots?.entries?.(slot);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  let found = null;
  let attempts = 0;
  let stopped = false;
  const timers = [];
  const unsubscribes = [];
  const attempt = () => {
    if (stopped || found !== null) return;
    attempts += 1;
    const entry = entriesOf().find((candidate) => {
      try {
        return accept(candidate) === true;
      } catch {
        return false;
      }
    });
    if (entry === void 0) return;
    found = entry;
    for (const handle of timers.splice(0)) clear(handle);
    try {
      onFound?.(entry);
    } catch {
    }
  };
  attempt();
  if (found === null) {
    try {
      const off = ctx?.slots?.subscribe?.(slot, () => attempt());
      if (typeof off === "function") unsubscribes.push(off);
    } catch {
    }
    let elapsed = 0;
    const total = delays.reduce((sum, value) => sum + value, 0);
    for (const delay of delays) {
      elapsed += delay;
      const isLast = elapsed >= total;
      timers.push(
        timer(() => {
          attempt();
          if (found === null && isLast) warn?.(`no ${slot} entry matched: that header stays off`);
        }, elapsed)
      );
    }
  }
  return {
    get found() {
      return found;
    },
    get attempts() {
      return attempts;
    },
    stop() {
      stopped = true;
      for (const handle of timers.splice(0)) clear(handle);
      for (const off of unsubscribes.splice(0)) {
        try {
          off?.();
        } catch {
        }
      }
    }
  };
}

// src/client/index.js
var inject = ["slots", "locale"];
var SETTINGS_ID = "dsh-assistants";
var PICKERS_ID = "dsh-assistants-pickers";
var mounted2 = [];
var failed = [];
function safeMount2(ctx, label, run) {
  const outcome = safeMount(ctx, label, run);
  if (outcome.ok) {
    mounted2.push(label);
    return true;
  }
  failed.push({
    slot: label,
    kind: outcome.error?.kind ?? "error",
    message: outcome.error?.message ?? "unknown failure",
    stack: outcome.error?.stack ?? ""
  });
  return false;
}
function apply(ctx) {
  let t = (key) => key;
  try {
    t = ctx.locale.bind(NS);
  } catch (error) {
    console.warn(`[dsh-assistants] locale unavailable, keys are shown as is: ${error?.message ?? error}`);
  }
  safeMount2(ctx, "dictionaries", () => {
    ctx.effect(() => {
      ctx.locale.register(NS, "en", DICTIONARIES.en);
      ctx.locale.register(NS, "zh", DICTIONARIES.zh);
      return () => {
      };
    }, "dsh-assistants: dictionaries");
  });
  safeMount2(ctx, "ru language", () => {
    ctx.effect(() => {
      try {
        return ctx.locale.addLanguage({ id: "ru", label: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439", fallback: "en" });
      } catch (error) {
        if (!/already/i.test(String(error?.message ?? error))) throw error;
        return () => {
        };
      }
    }, "dsh-assistants: ru language");
  });
  safeMount2(ctx, "ru dictionary", () => {
    ctx.effect(() => {
      ctx.locale.register(NS, "ru", DICTIONARIES.ru);
      return () => {
      };
    }, "dsh-assistants: ru dictionary");
  });
  safeMount2(ctx, "styles", () => ctx.effect(() => mountStyle(), "dsh-assistants: styles"));
  const Page = (props) => (0, import_react10.createElement)(PageBoundary, { ctx }, (0, import_react10.createElement)(AssistantsPage, props));
  safeMount2(ctx, "settings.section", () => {
    ctx.slots.inject(
      "settings.section",
      () => ctx.slots.register(
        {
          name: "settings.section",
          id: SETTINGS_ID,
          order: 30,
          // Without `locale` the host does not inject `t` into the component and the
          // page renders raw keys.
          locale: NS,
          label: () => t("nav.title")
        },
        Page
      )
    );
  });
  let composerMounted = null;
  const hooks = { report: null, reset: null };
  const composerWatch = watchComposerSlot({
    ctx,
    warn: (message) => {
      console.warn(`[dsh-assistants] ${message}`);
    },
    onFound: (name) => {
      const ok = safeMount2(ctx, name, () => {
        ctx.slots.inject(
          name,
          () => ctx.slots.register(
            { name, id: PICKERS_ID, order: 100, label: () => t("composer.hint") },
            AssistantsPicker
          )
        );
      });
      if (ok) {
        composerMounted = name;
        hooks.report?.();
      } else {
        hooks.reset?.();
      }
    }
  });
  let userBeforeMounted = false;
  try {
    ctx.slots.inject("conversation.chat.user.before", () => {
      userBeforeMounted = true;
      mounted2.push("conversation.chat.user.before");
      return ctx.slots.register(
        {
          name: "conversation.chat.user.before",
          priority: -10,
          locale: "chat",
          // the head draws itself, so the claim carries nothing but the intent
          select: () => ({ kind: "user" })
        },
        createTurnHead({ official: null, kind: "user" })
      );
    });
  } catch {
    userBeforeMounted = false;
  }
  const chatNodes = { user: null, assistant: null };
  const chatWatchers = [];
  for (const [key, kind, slotName] of [
    // `turn-process`, not `assistant-step`: the answer node declares its own children
    // (`reasoning.body`, `message.images`) and an inject face, so shadowing it without
    // re-declaring both leaves the official view without its props — the header vanished
    // and the answer lost its images. There is no chain child slot above the answer in
    // 0.2.2, so the name stays above the process line, as it was on 0.2.1.
    ["turn-process", "assistant", "assistant"],
    // 0.2.2 gives the human's head its own slot; the node shadow there would draw a
    // second header above the same bubble
    ...userBeforeMounted ? [] : [["user", "user", "user"]]
  ]) {
    chatWatchers.push(
      watchSlotEntry({
        ctx,
        slot: "conversation.chat.node",
        accept: (entry) => nodeKey(entry) === key,
        warn: (message) => {
          console.warn(`[dsh-assistants] ${message}`);
        },
        onFound: () => {
          const ok = safeMount2(ctx, `conversation.chat.node:${key}`, () => {
            const official = resolveOfficialNode(ctx, key, null);
            if (official === null) throw new Error(`official "${key}" node not found: header stays off`);
            const Head = createTurnHead({ official, kind });
            ctx.slots.inject(
              "conversation.chat.node",
              () => ctx.slots.register(
                { name: "conversation.chat.node", key, priority: -10, locale: "chat" },
                Head
              )
            );
          });
          if (ok) {
            chatNodes[slotName] = key;
            hooks.report?.();
          }
        }
      })
    );
  }
  hooks.reset = () => composerWatch.reset();
  const report = () => reportClient({
    ok: failed.length === 0,
    mounted: mounted2,
    failed,
    // Whether the pickers found a home, and how hard they looked: silence here cost
    // a round when the slot simply mounted later than the plugin.
    composer: { tried: composerWatch.tried, found: composerMounted, attempts: composerWatch.attempts },
    // Which chat headers exist: the assistant one is what went missing in silence.
    chatNodes: { user: chatNodes.user, assistant: chatNodes.assistant, userBefore: userBeforeMounted },
    // One look at what the host actually handed us: a client context without
    // `effect`/`slots` would explain exactly this kind of total failure.
    context: Object.keys(ctx ?? {})
  });
  hooks.report = report;
  try {
    report();
  } catch {
  }
}

    return module.exports;
  }
});
