// Rendering the one prompt section this plugin owns.
//
// Prompt sections are rendered in stable groups, each dropped entirely when empty:
//
//   assistant persona → virtual user → directory → howto_start_subagent → pair memory → memory rules
//
// The directory and launch guidance are one logical howto section; persona renders
// can explicitly select only assistant and user sections.
//
// The text is a pure function of (personas, memory rows, limit): no I/O, no time,
// so the same state renders the same string and a test can assert it verbatim.

import { effectiveAliases, effectiveRole } from './model.mjs';

export const SECTION_TITLES = Object.freeze({
  assistant: '# кто ты',
  user: '# с кем ты общаешься',
  directory: '# доступные ассистенты и пользователи',
  subagentRules: '# правила запуска сабагентов',
  aboutUser: '# Дополнительная информация о твоём собеседнике',
  forUser: '# Дополнительные правила',
  memoryRules: '# как вести память'
});

export const SUBAGENT_RULES_TITLE = Object.freeze({
  ru: '# Как запустить дочернего ассистента (сабагент)',
  en: '# How to launch a child assistant (subagent)',
  zh: '# 如何启动子助手（子代理）'
});

/** Title of the generated list of assistants and users. */
export const DIRECTORY_TITLE = Object.freeze({
  ru: '# Список ассистентов и пользователей',
  en: '# Assistants and users',
  zh: '# 助手和用户列表'
});

export const PERSONA_DIRECTIVE_TITLE = Object.freeze({
  ru: '# Действуй как выбранная персона',
  en: '# Act as the selected persona',
  zh: '# 按选定的人格行事'
});

export const PERSONA_DIRECTIVE = Object.freeze({
  ru: 'Веди себя как личность из нижележащего описания: используй её имя, роль, основной prompt и память как свои.',
  en: 'Act as the personality described below: use its name, role, main prompt, and memory as your own.',
  zh: '请按照下方描述的人格行事：将其姓名、角色、主要 prompt 和记忆作为自己的。'
});

/** How to pick an assistant id and launch a subagent with it. */
export const AGENT_DIRECTORY_RULES = Object.freeze({
  ru: '1. Определи id ассистента:\n   - если пользователь явно попросил запустить без ассистента — id нет;\n   - если пользователь назвал имя, роль или дополнительное имя ассистента — найди его в списке выше и возьми его id. Если подходят несколько — спроси пользователя, кого запускать. Если не подходит никто — сообщи об этом пользователю и не запускай сабагента;\n   - если пользователь не сказал, кого запускать, — возьми свой id.\n2. Если id определён — вызови subagent_fork и передай этот id в параметре assistant. Если id нет — вызови subagent_fork без параметра assistant.\n\nОписание ассистента сабагент получит сам: в задание его не копируй.',
  en: '1. Determine the assistant id:\n   - if the user explicitly asked to launch without an assistant, there is no id;\n   - if the user named an assistant by name, role, or alias, find it in the list above and take its id. If several match, ask the user which one to launch. If none matches, tell the user and do not launch the subagent;\n   - if the user did not say whom to launch, take your own id.\n2. If there is an id, call subagent_fork and pass it in the assistant parameter. If there is no id, call subagent_fork without the assistant parameter.\n\nThe subagent receives the assistant description on its own: do not copy it into the task.',
  zh: '1. 确定助手 id：\n   - 如果用户明确要求不带助手启动，则没有 id；\n   - 如果用户说出了助手的名字、角色或别名，在上面的列表中找到它并取其 id。如果有多个匹配，询问用户要启动哪一个。如果没有匹配，告知用户并且不要启动子代理；\n   - 如果用户没有说启动谁，取你自己的 id。\n2. 如果有 id，调用 subagent_fork 并在 assistant 参数中传入该 id。如果没有 id，调用 subagent_fork 时不要传 assistant 参数。\n\n子代理会自动获得助手描述：不要把它复制到任务中。'
});

export const DIRECTORY_LABELS = Object.freeze({
  ru: { assistant: 'ассистент', user: 'пользователь', id: 'id', role: 'роль', aliases: 'дополнительные имена' },
  en: { assistant: 'assistant', user: 'user', id: 'id', role: 'role', aliases: 'aliases' },
  zh: { assistant: '助手', user: '用户', id: 'id', role: '角色', aliases: '别名' }
});

export const PAIR_MEMORY_TITLES = Object.freeze({
  ru: { aboutUser: '# Дополнительная информация о твоём собеседнике', forUser: '# Дополнительные правила' },
  en: { aboutUser: '# Additional information about the person you are speaking with', forUser: '# Additional rules' },
  zh: { aboutUser: '# 关于你的对话对象的补充信息', forUser: '# 附加规则' }
});

export const CONTINUATION_TITLES = Object.freeze({
  ru: '# Далее',
  en: '# Next',
  zh: '# 接下来'
});

export const MEMORY_RULES_TITLES = Object.freeze({
  ru: '# как вести память',
  en: '# How to manage memory',
  zh: '# 如何管理记忆'
});

export const MEMORY_RULES = Object.freeze({
  ru: [
    'Если собеседник сообщает о себе какой-то факт, знание о котором может пригодиться в будущем, то сохрани его при помощи функции pair_memory_save с target=about-user.',
    'Если собеседник просит что-то запомнить или формулирует какое-либо правило на будущее, то сохрани это правило при помощи функции pair_memory_save с target=for-this-user.',
    'Записи делай максимально коротко. Одна запись — одна мысль.\nТолько то, что пригодится позже.'
  ],
  en: [
    'If the person you are speaking with tells you a fact about themselves that may be useful in the future, save it using the pair_memory_save function with target=about-user.',
    'If the person asks you to remember something or states a rule for the future, save that rule using the pair_memory_save function with target=for-this-user.',
    'Keep entries as short as possible. One entry — one idea.\nOnly keep what will be useful later.'
  ],
  zh: [
    '如果对话对象告诉你某个将来可能有用的关于他自己的事实，请使用 pair_memory_save 函数并设置 target=about-user 保存它。',
    '如果对话对象要求你记住某件事，或制定了将来适用的规则，请使用 pair_memory_save 函数并设置 target=for-this-user 保存该规则。',
    '记录要尽可能简短。一条记录只表达一个意思。\n只保留将来有用的内容。'
  ]
});

/** The guidance block for a language tag. */
export function memoryRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_RULES[tag] ?? MEMORY_RULES.ru;
}

export function memoryRulesTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_RULES_TITLES[tag] ?? MEMORY_RULES_TITLES.ru;
}

export function pairMemoryTitles(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return PAIR_MEMORY_TITLES[tag] ?? PAIR_MEMORY_TITLES.ru;
}

export function continuationTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return CONTINUATION_TITLES[tag] ?? CONTINUATION_TITLES.ru;
}

export function agentDirectoryRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return AGENT_DIRECTORY_RULES[tag] ?? AGENT_DIRECTORY_RULES.ru;
}

export function directoryTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return DIRECTORY_TITLE[tag] ?? DIRECTORY_TITLE.ru;
}

export function subagentRulesTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return SUBAGENT_RULES_TITLE[tag] ?? SUBAGENT_RULES_TITLE.ru;
}

export function personaDirectiveTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return PERSONA_DIRECTIVE_TITLE[tag] ?? PERSONA_DIRECTIVE_TITLE.ru;
}

export function personaDirective(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return PERSONA_DIRECTIVE[tag] ?? PERSONA_DIRECTIVE.ru;
}

export function directoryLabels(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return DIRECTORY_LABELS[tag] ?? DIRECTORY_LABELS.ru;
}

export const DEFAULT_LIMIT = 6000;
/** Personas are short and matter most: 2000 characters for the pair. */
export const PERSONA_LIMIT = 2000;
/** Memory is a summary: 4000 characters, and it never borrows the persona's slack. */
export const MEMORY_LIMIT = 4000;

/** How a persona introduces its name and role, per interface language. */
export const NAME_LINES = Object.freeze({
  ru: {
    assistant: (name) => `Твоё имя — ${name}`,
    user: (name) => `Имя — ${name}`
  },
  en: {
    assistant: (name) => `Your name is ${name}`,
    user: (name) => `Name — ${name}`
  },
  zh: {
    assistant: (name) => `你的名字是 ${name}`,
    user: (name) => `名字 — ${name}`
  }
});

export const ROLE_LINES = Object.freeze({
  ru: {
    assistant: (role) => `Твоя роль — ${role}`,
    user: (role) => `Роль — ${role}`
  },
  en: {
    assistant: (role) => `Your role is ${role}`,
    user: (role) => `Role — ${role}`
  },
  zh: {
    assistant: (role) => `你的角色是 ${role}`,
    user: (role) => `角色 — ${role}`
  }
});

/** The assistant's own id, so launching a subagent needs no lookup of oneself. */
export const ID_LINES = Object.freeze({
  ru: { assistant: (id) => `Твой id — ${id}` },
  en: { assistant: (id) => `Your id is ${id}` },
  zh: { assistant: (id) => `你的 id 是 ${id}` }
});

export const ALIASES_LINES = Object.freeze({
  ru: {
    assistant: (aliases) => `Дополнительные имена — ${aliases}`,
    user: (aliases) => `Дополнительные имена — ${aliases}`
  },
  en: {
    assistant: (aliases) => `Additional names — ${aliases}`,
    user: (aliases) => `Additional names — ${aliases}`
  },
  zh: {
    assistant: (aliases) => `别名 — ${aliases}`,
    user: (aliases) => `别名 — ${aliases}`
  }
});

/** Pick the wording for a language tag; unknown tags fall back to Russian. */
export function nameLines(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return NAME_LINES[tag] ?? NAME_LINES.ru;
}

export function roleLines(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return ROLE_LINES[tag] ?? ROLE_LINES.ru;
}

export function idLines(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return ID_LINES[tag] ?? ID_LINES.ru;
}

export function aliasesLines(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return ALIASES_LINES[tag] ?? ALIASES_LINES.ru;
}

function block(title, parts) {
  const body = parts
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part !== '')
    .join('\n\n');
  if (body === '') return '';
  return `${title}\n\n${body}\n`;
}

function pairMemoryBlock(title, parts) {
  return block(title, parts) || `${title}\n`;
}

function directoryText(assistants, users, language) {
  const labels = directoryLabels(language);
  const list = [
    ...(Array.isArray(assistants) ? assistants : []).map((entry) => ({ kind: 'assistant', entry })),
    ...(Array.isArray(users) ? users : []).map((entry) => ({ kind: 'user', entry }))
  ];
  if (list.length === 0) return '';
  const lines = list.map(({ kind, entry }) => {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (name === '') return '';
    const role = effectiveRole(entry);
    const aliases = effectiveAliases(entry);
    const label = kind === 'assistant' ? labels.assistant : labels.user;
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    return `- ${name} (${label}; ${labels.id}: ${id}; ${labels.role}: ${role}; ${labels.aliases}: ${aliases})`;
  }).filter(Boolean);
  return lines.join('\n');
}

function memoryText(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list
    .map((row) => (typeof row === 'string' ? row.trim() : String(row?.text ?? '').trim()))
    .filter((line) => line !== '')
    .map((line) => `- ${line}`)
    .join('\n');
}

/**
 * @param {object} options
 * @param {?object} options.assistant normalized assistant persona
 * @param {?object} options.user normalized user persona
 * @param {object[]} [options.aboutUser] rows for `au:<assistant>:<user>`
 * @param {object[]} [options.forUser] rows for `ua:<user>:<assistant>`
 * @param {object[]} [options.parentAboutUser] parent-pair rows (subagents)
 * @param {object[]} [options.parentForUser] parent-pair rows (subagents)
 * @param {number} [options.limit]
 * @returns {{text: string, droppedSections: string[], length: number, truncated: boolean}}
 */
export function renderPrompt({
  assistant = null,
  user = null,
  aboutUser = [],
  forUser = [],
  parentAboutUser = [],
  parentForUser = [],
  availableAssistants = [],
  availableUsers = [],
  aboutSummary = null,
  forSummary = null,
  limit = DEFAULT_LIMIT,
  language = 'ru',
  includeMemoryRules = true,
  includePersonaDirective = false,
  sections = null
} = {}) {
  // A summary replaces the raw list: same section, same slot, much shorter text.
  // Without one the raw rows are printed as before, so an empty summary never hides
  // what the assistant already knows.
  const summaryText = (summary) =>
    typeof summary === 'string'
      ? summary.trim()
      : typeof summary?.text === 'string'
        ? summary.text.trim()
        : '';
  const requestedSections = Array.isArray(sections)
    ? new Set(sections.map((section) => String(section)))
    : null;
  const enabled = (section) => requestedSections === null || requestedSections.has(section);
  const hasAssistant = enabled('assistant') && assistant !== null && assistant !== undefined;
  const hasUser = enabled('user') && user !== null && user !== undefined;
  const hasDirectory = enabled('directory') && (hasAssistant || hasUser);
  const hasHowto = enabled('howto_start_subagent') && hasAssistant;
  const pairTitles = pairMemoryTitles(language);
  const continuation = continuationTitle(language);
  const aboutSummaryText = summaryText(aboutSummary);
  const forSummaryText = summaryText(forSummary);
  const about = hasAssistant && hasUser
    ? (aboutSummaryText === ''
      ? [...memoryText(parentAboutUser), memoryText(aboutUser)].filter((part) => part !== '')
      : [aboutSummaryText])
    : [];
  const forThis = hasAssistant && hasUser
    ? (forSummaryText === ''
      ? [...memoryText(parentForUser), memoryText(forUser)].filter((part) => part !== '')
      : [forSummaryText])
    : [];

  // Own pair memory goes last inside its section, so it is closer to the question
  // and therefore weightier than what the parent passed down.
  // The name is a field, not part of the text: two assistants with the same prompt
  // must still produce different prompts, and that difference is the name.
  const lines = nameLines(language);
  const roles = roleLines(language);
  const aliases = aliasesLines(language);
  const ids = idLines(language);
  const idOf = (persona) => (typeof persona?.id === 'string' ? persona.id.trim() : '');
  const nameOf = (persona) => {
    const name = typeof persona?.name === 'string' ? persona.name.trim() : '';
    return name === '' ? '' : name;
  };
  const roleOf = (persona) => {
    const role = effectiveRole(persona);
    return role === '' ? '' : role;
  };
  const aliasesOf = (persona) => {
    const value = typeof persona?.aliases === 'string' ? persona.aliases.trim() : '';
    return value === '' ? '' : value;
  };
  // Keep the configured assistant prompt as the persona body. Reading it here,
  // rather than from a derived display field, makes the direct and tool renders
  // use exactly the same source and keeps an empty prompt harmless.
  const promptOf = (persona) => typeof persona?.prompt === 'string' ? persona.prompt : '';

  const renderedSections = [
    ...(hasAssistant ? [
      ...(includePersonaDirective ? [{
        key: 'assistantDirective',
        text: block(personaDirectiveTitle(language), [personaDirective(language)])
      }] : []), {
      key: 'assistant',
      text: block(SECTION_TITLES.assistant, [
        nameOf(assistant) === '' ? '' : lines.assistant(nameOf(assistant)),
        roleOf(assistant) === '' ? '' : roles.assistant(roleOf(assistant)),
        idOf(assistant) === '' ? '' : ids.assistant(idOf(assistant)),
        aliasesOf(assistant) === '' ? '' : aliases.assistant(aliasesOf(assistant)),
        promptOf(assistant)
      ])
    }] : []),
    ...(hasUser ? [{
      key: 'user',
      text: block(SECTION_TITLES.user, [
        nameOf(user) === '' ? '' : lines.user(nameOf(user)),
        roleOf(user) === '' ? '' : roles.user(roleOf(user)),
        aliasesOf(user) === '' ? '' : aliases.user(aliasesOf(user)),
        user?.prompt ?? ''
      ])
    }] : []),
    ...(hasDirectory ? [{
      key: 'directory',
      text: block(directoryTitle(language), [directoryText(availableAssistants, availableUsers, language)])
    }] : []),
    ...(hasHowto ? [{
      key: 'howto_start_subagent',
      text: block(subagentRulesTitle(language), [agentDirectoryRules(language)])
    }] : []),
    ...(hasAssistant && hasUser ? [
      { key: 'aboutUser', text: pairMemoryBlock(pairTitles.aboutUser, about) },
      { key: 'forUser', text: pairMemoryBlock(pairTitles.forUser, forThis) }
    ] : []),
    ...(includeMemoryRules && enabled('memoryRules') && (hasAssistant || hasUser)
      ? [{ key: 'memoryRules', text: block(memoryRulesTitle(language), memoryRules(language)) }]
      : [])
  ].filter((section) => section.text !== '');
  if (renderedSections.length > 0) {
    renderedSections.push({ key: 'continuation', text: `${continuation}\n` });
  }

  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
  const droppedSections = [];
  let truncated = false;

  /** Cut on a sentence boundary when there is one, otherwise on a space. */
  const cutAtBoundary = (text, limit) => {
    if (text.length <= limit) return text;
    const room = Math.max(0, limit);
    const window = text.slice(0, room);
    const stop = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '), window.lastIndexOf('\n'));
    if (stop > room * 0.4) return window.slice(0, stop + 1).trimEnd().slice(0, room);
    const space = window.lastIndexOf(' ');
    const body = (space > room * 0.4 ? window.slice(0, space) : window).trimEnd();
    // The ellipsis is part of the budget, not an extra character.
    return `${body.slice(0, Math.max(0, room - 1))}…`.slice(0, room);
  };

  // Personas are the two persona sections; the guidance block is instructions, small
  // and fixed, counted only toward the total so it cannot eat the persona budget.
  const personaKeys = new Set(['assistant', 'user']);
  const instructionKeys = new Set(['assistantDirective', 'directory', 'howto_start_subagent', 'memoryRules', 'continuation']);
  const personaSections = renderedSections.filter((section) => personaKeys.has(section.key));
  const instructionSections = renderedSections.filter((section) => instructionKeys.has(section.key));
  const leadingInstructions = instructionSections.filter((section) => section.key === 'assistantDirective');
  const preMemoryInstructions = instructionSections.filter(
    (section) => section.key !== 'memoryRules' && section.key !== 'continuation' && section.key !== 'assistantDirective'
  );
  const postMemoryInstructions = instructionSections.filter(
    (section) => section.key === 'memoryRules' || section.key === 'continuation'
  );
  const memorySections = renderedSections.filter(
    (section) => !personaKeys.has(section.key) && !instructionKeys.has(section.key)
  );

  // 1. Personas: capped at 2000, cut at a boundary if they exceed it. Never trimmed
  //    to make room for memory — they are short and they are what makes the persona.
  const personaRaw = personaSections.map((section) => section.text).join('\n');
  const personaText =
    personaRaw.length > PERSONA_LIMIT ? cutAtBoundary(personaRaw, PERSONA_LIMIT) : personaRaw;
  if (personaRaw.length > PERSONA_LIMIT) {
    truncated = true;
    droppedSections.push('persona:truncated');
  }

  // 2. Memory gets 4000, and does not take the persona's unused room.
  let memoryBody = memorySections.map((section) => section.text).join('\n');
  const memoryRaw = memoryBody;
  if (memoryBody.length > MEMORY_LIMIT) {
    truncated = true;
    memoryBody = `${cutAtBoundary(memoryBody, MEMORY_LIMIT)}\n`;
  }

  // 3. The whole section never exceeds the configured cap, and what gives way is
  //    memory — the personas stay as they are.
  const leadingInstructionText = leadingInstructions.map((section) => section.text).join('\n');
  const instructionText = preMemoryInstructions.map((section) => section.text).join('\n');
  const trailingInstructionText = postMemoryInstructions.map((section) => section.text).join('\n');
  const fit = (persona, memory) => {
    const assembled = [leadingInstructionText, persona, instructionText, memory, trailingInstructionText]
      .filter((part) => part !== '').join('\n');
    return assembled.length <= cap ? assembled : null;
  };
  if (fit(personaText, memoryBody) === null) {
    truncated = true;
    const personaPart = [leadingInstructionText, personaText, instructionText]
      .filter((part) => part !== '').map((part) => `${part}\n`).join('');
    const room = Math.max(0, cap - personaPart.length);
    memoryBody = room === 0 ? '' : `${cutAtBoundary(memoryBody, room)}\n`;
  }

  let text = [leadingInstructionText, personaText, instructionText, memoryBody, trailingInstructionText]
    .filter((part) => part !== '').join('\n');
  // Last guard: the newlines between blocks are part of the budget too.
  if (text.length > cap) {
    const overflow = text.length - cap;
    const keep = Math.max(0, memoryBody.length - overflow);
    memoryBody = keep === 0 ? '' : `${cutAtBoundary(memoryBody, keep)}\n`;
    text = [leadingInstructionText, personaText, instructionText, memoryBody, trailingInstructionText]
      .filter((part) => part !== '').join('\n');
    if (text.length > cap) {
      // Only memory may shrink; if even the rest is over budget, the tail is cut and
      // the numbers below say by how much.
      text = text.slice(0, cap);
    }
  }
  if (text === '') return { text: '', droppedSections, length: 0, truncated };

  return {
    text,
    // Numbers instead of vague flags: what each group weighed and against what limit.
    budget: {
      personaChars: personaText.length,
      personaLimit: PERSONA_LIMIT,
      personaTruncated: personaRaw.length > PERSONA_LIMIT,
      memoryChars: Math.min(memoryBody.length, memoryRaw.length),
      memoryLimit: MEMORY_LIMIT,
      memoryTruncated: memoryRaw.length > MEMORY_LIMIT || memoryBody.length < memoryRaw.length,
      totalChars: text.length,
      totalLimit: cap
    },
    // What went into the text and how much each piece took: the preview route
    // reports this so the card can show the composition, not just the string.
    parts: [
      ...personaSections.map((section) => ({ kind: section.key, length: section.text.length })),
      ...instructionSections.map((section) => ({ kind: section.key, length: section.text.length })),
      ...memorySections.map((section) => ({ kind: section.key, length: section.text.length }))
    ],
    droppedSections,
    length: text.length,
    truncated
  };
}
