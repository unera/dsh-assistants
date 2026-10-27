// Rendering the one prompt section this plugin owns.
//
// Four sections, in this order, each dropped entirely when empty:
//
//   # кто ты                      — the assistant's own text
//   # с кем ты общаешься           — the virtual user's text
//   # о том, с кем ты общаешься…   — memory au:<assistant>:<user>
//   # дополнительные сведения…     — memory ua:<user>:<assistant>
//
// The text is a pure function of (personas, memory rows, limit): no I/O, no time,
// so the same state renders the same string and a test can assert it verbatim.

import { effectiveAliases, effectiveRole } from './model.mjs';

export const SECTION_TITLES = Object.freeze({
  assistant: '# кто ты',
  user: '# с кем ты общаешься',
  directory: '# доступные ассистенты и пользователи',
  aboutUser: '# о том, с кем ты общаешься, у тебя накоплена следующая инфа',
  forUser: '# дополнительные сведения о тебе в контексте этого пользователя',
  memoryRules: '# как вести память'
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

/** Short guidance so the assistant knows when and how to write memory. */
export const AGENT_DIRECTORY_RULES = Object.freeze({
  ru: 'Сначала ответь на текущий вопрос или подтверди текущее состояние, и только потом выполняй новое задание пользователя. Сабагентов можно запускать по имени, роли или дополнительному имени; имя, роль и alias используются только для поиска одного assistant id; если совпадений несколько, уточни, кого выбрать; если persona не указана — используй свой assistant id. Вызови tool persona_prompt с одним assistant id: он возвращает готовый base prompt выбранной persona с памятью au:/ua: и уже демотированными заголовками только H2+. Вставь результат дословно: не интерпретируй «без H1» и не применяй regex. Итоговый prompt: сначала H1 «# Действуй как выбранная персона», затем verbatim base prompt, затем H1 «# Задание и правила» и task/rules; вызови обычный subagent_fork с одним assistant id и одним prompt. Вебформа и preview показывают output плагина, а окончательный host prompt формируется только при вызове subagent, поэтому task section может отсутствовать в preview. Не дублируй system prompt и не переключай preset.',
  en: 'First answer the current question or confirm the current state; only then perform the user’s new task. Names, roles, and aliases are only lookup keys for one assistant id; if several match, ask which one; if no persona is specified, use your own assistant id. Call the persona_prompt tool with one assistant id: it returns the selected persona’s ready base prompt with au:/ua: memory and headings already demoted to H2+. Insert the result verbatim: do not interpret “without H1” and do not apply a regex. Final prompt: first H1 “# Act as the selected persona”, then the verbatim base prompt, then H1 “# Task and rules” with task/rules; call ordinary subagent_fork with one assistant id and one prompt. The web form and preview show plugin output, while the final host prompt is formed only when the subagent is called, so the task section may be absent from preview. Do not duplicate the system prompt or switch presets.',
  zh: '先回答当前问题或确认当前状态，然后才执行用户的新任务。姓名、角色和别名只用于查找一个 assistant id；如果匹配多个，先询问选择哪个；未指定 persona 时使用自己的 assistant id。用一个 assistant id 调用 persona_prompt 工具：它返回包含 au:/ua: 记忆且标题已降为 H2+ 的选定 persona 完整 base prompt。逐字插入结果：不要自行解释“无 H1”，也不要应用正则。最终 prompt：先放 H1“# 按选定的人格行事”，再逐字放入 base prompt，最后放 H1“# 任务和规则”及任务/规则；用一个 assistant id 和一个 prompt 调用普通 subagent_fork。网页表单和 preview 展示的是插件输出，最终 host prompt 只在调用 subagent 时生成，因此 preview 中可能没有 task section。不要重复 system prompt，也不要切换 preset。'
});

export const MEMORY_RULES = Object.freeze({
  ru: [
    'Факт о человеке → memory_save с target=about-user: короткая суть, одна запись — одна мысль.',
    'Правило, как отвечать этому человеку → memory_save с target=for-this-user.',
    'Без воды и без пересказа разговора: только то, что пригодится позже.',
    'Ручных обновлений не нужно: сводка пересобирается сама после записи.'
  ],
  en: [
    'A fact about the person → memory_save with target=about-user: short, one idea per entry.',
    'A rule for how to answer this person → memory_save with target=for-this-user.',
    'No filler and no retelling of the conversation: only what will be useful later.',
    'Nothing to update by hand: the summary is rebuilt after a write.'
  ],
  zh: [
    '关于此人的事实 → memory_save，target=about-user：简短，一条一个意思。',
    '关于如何回答此人的规则 → memory_save，target=for-this-user。',
    '不要空话，也不要复述对话：只记以后有用的内容。',
    '无需手动更新：写入后摘要会自动重建。'
  ]
});

/** The guidance block for a language tag. */
export function memoryRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_RULES[tag] ?? MEMORY_RULES.ru;
}

export function agentDirectoryRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return AGENT_DIRECTORY_RULES[tag] ?? AGENT_DIRECTORY_RULES.ru;
}

export function personaDirectiveTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return PERSONA_DIRECTIVE_TITLE[tag] ?? PERSONA_DIRECTIVE_TITLE.ru;
}

export function personaDirective(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return PERSONA_DIRECTIVE[tag] ?? PERSONA_DIRECTIVE.ru;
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

function directoryText(assistants, users, language) {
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
    const label = kind === 'assistant' ? 'assistant' : 'user';
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    return `- ${name} (${label}; id: ${id}; role: ${role}; aliases: ${aliases})`;
  }).filter(Boolean);
  return [personaDirective(language), agentDirectoryRules(language), ...lines].join('\n');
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
  includeMemoryRules = true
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
  const aboutSummaryText = summaryText(aboutSummary);
  const forSummaryText = summaryText(forSummary);
  const about = aboutSummaryText === ''
    ? [...memoryText(parentAboutUser), memoryText(aboutUser)].filter((part) => part !== '')
    : [aboutSummaryText];
  const forThis = forSummaryText === ''
    ? [...memoryText(parentForUser), memoryText(forUser)].filter((part) => part !== '')
    : [forSummaryText];

  // Own pair memory goes last inside its section, so it is closer to the question
  // and therefore weightier than what the parent passed down.
  // The name is a field, not part of the text: two assistants with the same prompt
  // must still produce different prompts, and that difference is the name.
  const lines = nameLines(language);
  const roles = roleLines(language);
  const aliases = aliasesLines(language);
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

  const sections = [
    {
      key: 'directory',
      text: block(SECTION_TITLES.directory, [directoryText(availableAssistants, availableUsers, language)])
    },
    {
      key: 'assistant',
      text: block(SECTION_TITLES.assistant, [
        nameOf(assistant) === '' ? '' : lines.assistant(nameOf(assistant)),
        roleOf(assistant) === '' ? '' : roles.assistant(roleOf(assistant)),
        aliasesOf(assistant) === '' ? '' : aliases.assistant(aliasesOf(assistant)),
        assistant?.prompt ?? ''
      ])
    },
    {
      key: 'user',
      text: block(SECTION_TITLES.user, [
        nameOf(user) === '' ? '' : lines.user(nameOf(user)),
        roleOf(user) === '' ? '' : roles.user(roleOf(user)),
        aliasesOf(user) === '' ? '' : aliases.user(aliasesOf(user)),
        user?.prompt ?? ''
      ])
    },
    { key: 'aboutUser', text: block(SECTION_TITLES.aboutUser, about) },
    { key: 'forUser', text: block(SECTION_TITLES.forUser, forThis) },
    {
      key: 'memoryRules',
      text: includeMemoryRules ? block(SECTION_TITLES.memoryRules, memoryRules(language)) : ''
    }
  ].filter((section) => section.text !== '');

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
  const instructionKeys = new Set(['directory', 'memoryRules']);
  const personaSections = sections.filter((section) => personaKeys.has(section.key));
  const instructionSections = sections.filter((section) => instructionKeys.has(section.key));
  const memorySections = sections.filter(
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
  const instructionText = instructionSections.map((section) => section.text).join('\n');
  const fit = (persona, memory) => {
    const assembled = [persona, instructionText, memory].filter((part) => part !== '').join('\n');
    return assembled.length <= cap ? assembled : null;
  };
  if (fit(personaText, memoryBody) === null) {
    truncated = true;
    const personaPart = [personaText, instructionText].filter((part) => part !== '').map((part) => `${part}\n`).join('');
    const room = Math.max(0, cap - personaPart.length);
    memoryBody = room === 0 ? '' : `${cutAtBoundary(memoryBody, room)}\n`;
  }

  let text = [personaText, instructionText, memoryBody].filter((part) => part !== '').join('\n');
  // Last guard: the newlines between blocks are part of the budget too.
  if (text.length > cap) {
    const overflow = text.length - cap;
    const keep = Math.max(0, memoryBody.length - overflow);
    memoryBody = keep === 0 ? '' : `${cutAtBoundary(memoryBody, keep)}\n`;
    text = [personaText, instructionText, memoryBody].filter((part) => part !== '').join('\n');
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
