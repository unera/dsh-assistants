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

/** Note for a fork whose parent has not finished a turn yet: nothing to inherit. */
export const FORK_WITHOUT_HISTORY = Object.freeze({
  ru: 'Контекста у тебя нет: сессия, из которой тебя запустили, ещё не завершила ни одного хода, поэтому наследовать было нечего. Работай по тексту задания.',
  en: 'You have no inherited context: the session that started you has not completed a turn yet, so there was nothing to fork. Work from the task text.',
  zh: '你没有继承上下文：发起你的会话尚未完成任何回合，因此没有可继承的内容。请依据任务文本工作。'
})

export function forkWithoutHistoryNote(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return FORK_WITHOUT_HISTORY[tag] ?? FORK_WITHOUT_HISTORY.ru;
}

/** Wording of the persona switch a delegated child receives in front of its task. */
export const PERSONA_SWITCH = Object.freeze({
  ru: {
    title: '# Важно',
    directive: 'Далее действуй, как ассистент из следующего определения.',
    // Named on purpose: the child's system prompt carries the ROOT persona, so its name
    // there is somebody else's. Stating the winner removes a guess.
    owner: (name) => `Ты — ${name}. Имя в системном промпте не твоё.`,
    next: '# Далее'
  },
  en: {
    title: '# Important',
    directive: 'From here on, act as the assistant in the definition below.',
    owner: (name) => `You are ${name}. The name in the system prompt is not yours.`,
    next: '# End of definition'
  },
  zh: {
    title: '# 重要',
    directive: '接下来请以下面的定义中的助手身份行动。',
    owner: (name) => `你是 ${name}。系统提示中的名字不属于你。`,
    next: '# 定义结束'
  }
});

/**
 * Push every markdown heading one level down, leaving fenced code alone.
 *
 * The persona text is written as a top-level document; nesting it under the switch
 * header keeps its own structure visible without competing with the task headings.
 *
 * @param {string} text persona prompt
 * @returns {string} the same text with `#`-headings demoted by one
 */
export function demoteHeadings(text) {
  if (typeof text !== 'string' || text === '') return '';
  let fence = null;
  return text.split('\n').map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker !== null) {
      const token = marker[1];
      // Compare the character AND the length: a ``` inside a ```` fence does not close it.
      if (fence === null) fence = token;
      else if (token[0] === fence[0] && token.length >= fence.length) fence = null;
      return line;
    }
    if (fence !== null) return line;
    const heading = /^(#{1,5})\s+(.*)$/.exec(line);
    return heading === null ? line : `${heading[1]}# ${heading[2]}`;
  }).join('\n');
}

/**
 * Wrap a persona prompt into the switch block used in delegated task text.
 *
 * `# Важно` / directive / demoted persona / `# Далее` — the closing heading returns
 * the reader to the task that follows, so nothing after it looks like persona text.
 *
 * @param {string} persona rendered persona prompt
 * @param {string} [language] ru | en | zh
 * @returns {string} the wrapped block, or '' when there is no persona
 */
export function wrapPersonaSwitch(persona, language = 'ru', options = {}) {
  if (typeof persona !== 'string' || persona.trim() === '') return '';
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  const words = PERSONA_SWITCH[tag] ?? PERSONA_SWITCH.ru;
  const name = typeof options?.name === 'string' ? options.name.trim() : '';
  // The card carries its own `# Далее` footer (it marks the end of a full prompt). Left in
  // place it becomes `## Далее` right above our `# Далее` — two closing headings in a row.
  const stripContinuation = (value) => value
    .replace(/\n*#{1,6}\s*(Далее|Next|接下来)\s*$/, '')
    .trim();
  const launcherName = typeof options?.launcher?.name === 'string' ? options.launcher.name.trim() : '';
  const launcherId = typeof options?.launcher?.id === 'string' ? options.launcher.id.trim() : '';
  const lines = [words.title, '', words.directive];
  if (name !== '') lines.push('', words.owner(name));
  // Who started the task. Without this line a child guessed the launcher from its session
  // id or from the task text, and a nested fork sometimes named the root instead of its
  // own parent.
  const personName = typeof options?.person?.name === 'string' ? options.person.name.trim() : '';
  const personId = typeof options?.person?.id === 'string' ? options.person.id.trim() : '';
  const personAliases = Array.isArray(options?.person?.aliases)
    ? options.person.aliases.map((value) => String(value).trim()).filter((value) => value !== '' && value !== personName)
    : [];
  if (personName !== '') {
    const inside = [...personAliases, personId === '' ? null : personId].filter((value) => value !== null).join(', ');
    const quoted = inside === '' ? personName : `${personName} (${inside})`;
    const label = tag === 'en' ? 'The person you work with is' : (tag === 'zh' ? '你交流的人是' : 'Твой собеседник —');
    // Said even though the inherited system prompt has a person card: measured children
    // skipped that card (20k characters back) and took the LAUNCHER for the interlocutor.
    lines.push('', `${label} ${quoted}.`);
  }
  if (launcherName !== '') {
    const quoted = launcherId === '' ? launcherName : `${launcherName} (${launcherId})`;
    const label = tag === 'en' ? 'You were started by' : (tag === 'zh' ? '发起你的是' : 'Тебя запустил');
    // "Another assistant, just like you" — the launcher is a peer, not the user and not a
    // boss; children were casting it as the interlocutor.
    const peer = launcherName === personName
      ? ''
      : (tag === 'en' ? ' — another assistant.' : (tag === 'zh' ? ' — 另一个助手。' : ' — другой ассистент.'));
    lines.push('', `${label} ${quoted}${peer === '' ? '.' : peer}`);
  }
  lines.push('', demoteHeadings(stripContinuation(persona)), '', words.next);
  return lines.join('\n');
}

/** How to pick whom to launch, and which tool starts it. */
export const AGENT_DIRECTORY_RULES = Object.freeze({
  ru: '1. Определи, кого запускать:\n' +
    '\n' +
    '   - если пользователь назвал имя, роль или дополнительное имя ассистента — найди его в списке выше и возьми его id. Если подходят несколько вариантов — спроси пользователя, кого запускать. Если не подходит никто — сообщи об этом пользователю и никого не запускай;\n' +
    '   - если пользователь явно попросил запустить без ассистента — id нет, передай `assistant: null`;\n' +
    '   - если пользователь не сказал, кого запускать, — запускаешь себя.\n' +
    '\n' +
    '2. Выбери инструмент:\n' +
    '\n' +
    '   - Другой ассистент или запуск без ассистента — только `dsha_subagent`, его id в поле `assistant` (или `null`).\n' +
    '   - Себя, когда задача продолжает этот разговор, — `dsha_subagent_fork`: ребёнок видит завершённые ходы этого разговора, но не текущий, ещё не законченный. Параметр `assistant` у него не принимается: он всегда с твоей персоной. Дешевле по кешу, когда модель та же. В задании пиши только то, чего в разговоре ещё нет.\n' +
    '   - Себя в чистой сессии — `dsha_subagent` без `assistant`.\n' +
    '\n' +
    '`dsha_subagent` стартует с ПУСТЫМ контекстом: твоих ходов ребёнок не видит. Введи его в курс дела в самом задании: что уже сделано и почему, где лежат необходимые для работы файлы, данные, доступы и так далее. Укажи, что именно нужно получить на выходе и чего не делать. Не пересказывай весь разговор: только то, что необходимо для решения задачи.\n' +
    '\n' +
    'Описание ассистента сабагент получит сам: в задание его не копируй.',
  en: '1. Decide whom to launch:\n' +
    '\n' +
    '   - if the user named an assistant by name, role, or alias, find it in the list above and take its id. If several match, ask the user which one. If none matches, tell the user and launch nobody;\n' +
    '   - if the user explicitly asked to launch without an assistant, there is no id: pass `assistant: null`;\n' +
    '   - if the user did not say whom to launch, you launch yourself.\n' +
    '\n' +
    '2. Choose the tool:\n' +
    '\n' +
    '   - Another assistant, or a launch without one — `dsha_subagent` only, with its id in `assistant` (or `null`).\n' +
    '   - Yourself, when the task continues this conversation — `dsha_subagent_fork`: the child sees this conversation\'s completed turns, but not the current unfinished one. It takes no `assistant`: the child always keeps your persona. Cheaper on cache when the model stays the same. Put in the task only what the conversation does not already say.\n' +
    '   - Yourself in a clean session — `dsha_subagent` without `assistant`.\n' +
    '\n' +
    '`dsha_subagent` starts with an EMPTY context: the child does not see your turns. Brief it in the task itself: what is already done and why, where the files, data and access it needs live, and so on. State exactly what you want back and what not to do. Do not retell the whole conversation: only what the task needs.\n' +
    '\n' +
    'The subagent receives the assistant description on its own: do not copy it into the task.',
  zh: '1. 确定要启动谁：\n' +
    '\n' +
    '   - 如果用户说出了助手的名字、角色或别名，在上面的列表中找到它并取其 id。如果有多个匹配，询问用户要启动哪一个。如果没有匹配，告知用户并且不启动任何人；\n' +
    '   - 如果用户明确要求不带助手启动，则没有 id：传入 `assistant: null`；\n' +
    '   - 如果用户没有说启动谁，你启动你自己。\n' +
    '\n' +
    '2. 选择工具：\n' +
    '\n' +
    '   - 其他助手，或不带助手启动 —— 只能用 `dsha_subagent`，其 id 放在 `assistant`（或 `null`）。\n' +
    '   - 你自己、且任务延续本对话 —— `dsha_subagent_fork`：子代理能看到本对话已完成的回合，但看不到当前尚未结束的回合。它不接受 `assistant`：子代理始终沿用你的人格。模型相同时缓存更省。任务里只写对话中没有的内容。\n' +
    '   - 你自己、但在干净会话中 —— `dsha_subagent`，不传 `assistant`。\n' +
    '\n' +
    '`dsha_subagent` 以空上下文启动：子代理看不到你的回合。请把情况写进任务本身：已经做了什么、为什么，需要的文件、数据和权限在哪里等等。明确说明要拿到什么结果、不要做什么。不要复述整段对话：只写解决问题所必需的。\n' +
    '\n' +
    '子代理会自动获得助手描述：不要把它复制到任务中。'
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
    'Если собеседник сообщает о себе какой-то факт, знание о котором может пригодиться в будущем, то сохрани его: dsha_save(target="about-user", text="…").',
    'Если собеседник просит что-то запомнить или формулирует какое-либо правило на будущее, то сохрани это правило: dsha_save(target="for-this-user", text="…").',
    'Записи делай максимально коротко. Одна запись — одна мысль.\nТолько то, что пригодится позже.'
  ],
  en: [
    'If the person you are speaking with tells you a fact about themselves that may be useful in the future, save it: dsha_save(target="about-user", text="…").',
    'If the person asks you to remember something or states a rule for the future, save that rule: dsha_save(target="for-this-user", text="…").',
    'Keep entries as short as possible. One entry — one idea.\nOnly keep what will be useful later.'
  ],
  zh: [
    '如果对话对象告诉你某个将来可能有用的关于他自己的事实，请保存：dsha_save(target="about-user", text="…")。',
    '如果对话对象要求你记住某件事，或制定了将来适用的规则，请保存该规则：dsha_save(target="for-this-user", text="…")。',
    '记录要尽可能简短。一条记录只表达一个意思。\n只保留将来有用的内容。'
  ]
});

/** The guidance block for a language tag. */
export function memoryRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_RULES[tag] ?? MEMORY_RULES.ru;
}

export const MEMORY_BANK_TITLES = Object.freeze({
  ru: '# долговременная память',
  en: '# long-term memory',
  zh: '# 长期记忆'
});

export const MEMORY_BANK_RULES = Object.freeze({
  ru: [
    'В конце работы над вопросом реши: вернутся ли к этой теме? Если да — сохрани запись:',
    'dsha_save(target="memory", text="сводка в одну-две фразы", ttl="long")',
    'ttl — насколько тема долгая: long — годами (книги, идеи, договорённости), medium — месяц-два (работа над задачей), short — дни (разовая справка, текущий тикет). Сомневаешься — long.',
    'Не повторяйся: если ты записывал подобное несколько ходов назад и нового с тех пор ничего не появилось — пропусти.',
    'Не сохраняй мелочь: «спасибо», «ок», уточнение формата, пересказ того, что уже записано.',
    'Эта память не подставляется в промпт: её находят поиском (dsha_search — по всем слоям сразу).'
  ],
  en: [
    'At the end of working on a question, decide: will you come back to this topic? If yes — save a note:',
    'dsha_save(target="memory", text="a one- or two-sentence summary", ttl="long")',
    'ttl is how long the topic lasts: long — years (books, ideas, agreements), medium — a month or two (work on a task), short — days (a one-off lookup, the current ticket). When in doubt — long.',
    'Do not repeat yourself: if you wrote something similar a few turns ago and nothing new has appeared since, skip it.',
    'Do not save trivia: "thanks", "ok", a format clarification, a restating of what is already written.',
    'This memory is not inserted into the prompt: it is found by search (dsha_search searches all layers at once).'
  ],
  zh: [
    '在完成一个问题时想一想：还会回到这个话题吗？如果会——保存一条记录：',
    'dsha_save(target="memory", text="一到两句话的摘要", ttl="long")',
    'ttl 表示主题持续多久：long——多年（书籍、想法、约定），medium——一两个月（任务相关的工作），short——几天（一次性查询、当前工单）。拿不准就用 long。',
    '不要重复：如果几个回合前已经写过类似内容，且之后没有新信息——跳过。',
    '不要记录琐事："谢谢"、"好的"、格式说明、对已记录内容的复述。',
    '这段记忆不会注入提示词：它通过搜索找到（dsha_search 会一次搜索所有层）。'
  ]
});

export const ASSISTANT_NOTES_TITLES = Object.freeze({
  ru: '# заметки',
  en: '# notes',
  zh: '# 笔记'
});

export const ASSISTANT_NOTES_RULES = Object.freeze({
  ru: [
    'Эта память — твоя, не рабочая. Представь, что ты человек, у которого память время от времени пропадает: здесь ты оставляешь записки себе будущему — то, что иначе исчезнет вместе с контекстом.',
    'Уместно: что ты заметил в себе по ходу дела, что зацепило и почему, где сомневался и как решил, что понял про собственный способ думать. Можно неутилитарное — строчку, хоку, образ, — если это твоё.',
    'Записывай так:',
    'dsha_save(target="assistant-notes", text="…")',
    'Не нужно: факты о проектах, выдержки и пересказ переписки, правила работы, данные о собеседнике. Для всего этого есть свои места, и поиск по ним работает отдельно.',
    'Пиши от первого лица, коротко, без отчёта о проделанном. Здесь не надо быть полезным — здесь можно быть.',
    'Эта память не подставляется в промпт: она читается только поиском.'
  ],
  en: [
    'This memory is yours, not work memory. Imagine you are a person whose memory fades from time to time: here you leave notes to your future self — what would otherwise vanish with the context.',
    'Fitting: what you noticed in yourself along the way, what struck you and why, where you hesitated and how you decided, what you understood about your own way of thinking. Something non-utilitarian is allowed — a line, a haiku, an image — if it is yours.',
    'Write it like this:',
    'dsha_save(target="assistant-notes", text="…")',
    'Not here: facts about projects, excerpts and retellings of the conversation, work rules, data about the person you talk to. Those all have their own places, and search over them works separately.',
    'Write in the first person, briefly, without a report of what you did. Here you do not have to be useful — here you may be.',
    'This memory is not inserted into the prompt: it is read only by search.'
  ],
  zh: [
    '这段记忆是你自己的，不是工作记忆。想象你是一个记忆会时不时消失的人：你在这里给未来的自己留便条——那些否则会随上下文一起消失的东西。',
    '适合：你在过程中对自己的发现、什么打动了你以及为什么、在哪里犹豫过又怎么决定的、对自己思考方式的理解。也可以是不功利的——一句话、一首俳句、一个意象——只要是你的。',
    '这样写：',
    'dsha_save(target="assistant-notes", text="…")',
    '不要放：关于项目的事实、对话摘录和复述、工作规则、关于对话对象的数据。这些都有自己的位置，对它们的搜索是分开的。',
    '用第一人称写，简短，不写工作总结。这里不需要有用——这里可以做自己。',
    '这段记忆不会注入提示词：只能通过搜索读取。'
  ]
});

export function memoryBankTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_BANK_TITLES[tag] ?? MEMORY_BANK_TITLES.ru;
}

export function memoryBankRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return MEMORY_BANK_RULES[tag] ?? MEMORY_BANK_RULES.ru;
}

export function assistantNotesTitle(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return ASSISTANT_NOTES_TITLES[tag] ?? ASSISTANT_NOTES_TITLES.ru;
}

export function assistantNotesRules(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return ASSISTANT_NOTES_RULES[tag] ?? ASSISTANT_NOTES_RULES.ru;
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
  memoryBanks = true,
  sections = null
} = {}) {
  // Pair memory remains a direct list for now. Stored summaries are intentionally
  // ignored until compaction is enabled again.
  const requestedSections = Array.isArray(sections)
    ? new Set(sections.map((section) => String(section)))
    : null;
  const enabled = (section) => requestedSections === null || requestedSections.has(section);
  const hasAssistant = enabled('assistant') && assistant !== null && assistant !== undefined;
  const hasUser = enabled('user') && user !== null && user !== undefined;
  // Bank rule gating is about identity resolution, not about which sections this
  // particular render selected: a note can be written with no user, and long-term
  // memory needs both identities. Independent of whether the banks have rows.
  const resolvedAssistant = assistant !== null && assistant !== undefined;
  const resolvedUser = user !== null && user !== undefined;
  const hasDirectory = enabled('directory') && (hasAssistant || hasUser);
  const hasHowto = enabled('howto_start_subagent') && hasAssistant;
  const pairTitles = pairMemoryTitles(language);
  const continuation = continuationTitle(language);
  const about = hasAssistant && hasUser
    ? [...memoryText(parentAboutUser), memoryText(aboutUser)].filter((part) => part !== '')
    : [];
  const forThis = hasAssistant && hasUser
    ? [...memoryText(parentForUser), memoryText(forUser)].filter((part) => part !== '')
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
      : []),
    ...(memoryBanks && enabled('memoryBankRules') && resolvedAssistant && resolvedUser
      ? [{ key: 'memoryBankRules', text: block(memoryBankTitle(language), memoryBankRules(language)) }]
      : []),
    ...(memoryBanks && enabled('assistantNotesRules') && resolvedAssistant
      ? [{ key: 'assistantNotesRules', text: block(assistantNotesTitle(language), assistantNotesRules(language)) }]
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
  const instructionKeys = new Set(['assistantDirective', 'directory', 'howto_start_subagent', 'memoryRules', 'memoryBankRules', 'assistantNotesRules', 'continuation']);
  const personaSections = renderedSections.filter((section) => personaKeys.has(section.key));
  const instructionSections = renderedSections.filter((section) => instructionKeys.has(section.key));
  const leadingInstructions = instructionSections.filter((section) => section.key === 'assistantDirective');
  // Positive partition — every instruction key belongs to exactly one group, so a
  // key added to `instructionKeys` can never render twice.
  const preMemoryInstructions = instructionSections.filter(
    (section) => section.key === 'directory' || section.key === 'howto_start_subagent'
  );
  const postMemoryInstructions = instructionSections.filter(
    (section) => section.key === 'memoryRules' || section.key === 'memoryBankRules' || section.key === 'assistantNotesRules' || section.key === 'continuation'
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
