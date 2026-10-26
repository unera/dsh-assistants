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

export const SECTION_TITLES = Object.freeze({
  assistant: '# кто ты',
  user: '# с кем ты общаешься',
  aboutUser: '# о том, с кем ты общаешься, у тебя накоплена следующая инфа',
  forUser: '# дополнительные сведения о тебе в контексте этого пользователя',
  memoryRules: '# как вести память'
});

/** Short guidance so the assistant knows when and how to write memory. */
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

export const DEFAULT_LIMIT = 6000;

/** How a persona introduces itself, per interface language. */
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

/** Pick the wording for a language tag; unknown tags fall back to Russian. */
export function nameLines(language = 'ru') {
  const tag = String(language ?? 'ru').slice(0, 2).toLowerCase();
  return NAME_LINES[tag] ?? NAME_LINES.ru;
}

function block(title, parts) {
  const body = parts
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part !== '')
    .join('\n\n');
  if (body === '') return '';
  return `${title}\n\n${body}\n`;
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
  const nameOf = (persona) => {
    const name = typeof persona?.name === 'string' ? persona.name.trim() : '';
    return name === '' ? '' : name;
  };

  const sections = [
    {
      key: 'assistant',
      text: block(SECTION_TITLES.assistant, [
        nameOf(assistant) === '' ? '' : lines.assistant(nameOf(assistant)),
        assistant?.prompt ?? ''
      ])
    },
    {
      key: 'user',
      text: block(SECTION_TITLES.user, [nameOf(user) === '' ? '' : lines.user(nameOf(user)), user?.prompt ?? ''])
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

  // Trim from the end: memory is the cheapest thing to lose, the persona is not.
  while (sections.length > 0) {
    const assembled = sections.map((section) => section.text).join('\n');
    if (assembled.length <= cap) {
      return {
        text: assembled,
        // What went into the text and how much each piece took: the preview route
        // reports this so the card can show the composition, not just the string.
        parts: sections.map((section) => ({ kind: section.key, length: section.text.length })),
        droppedSections,
        length: assembled.length,
        truncated
      };
    }
    truncated = true;
    const removed = sections.pop();
    droppedSections.unshift(removed.key);
    if (sections.length === 0) break;
    const head = sections[0];
    if (sections.length === 1 && head.text.length > cap) {
      // Even the assistant persona alone does not fit: cut it, say so in the text.
      const marker = '\n…[truncated]';
      sections[0] = { ...head, text: head.text.slice(0, Math.max(0, cap - marker.length)) + marker };
      const text = sections[0].text;
      return { text, droppedSections, length: text.length, truncated: true };
    }
  }

  return { text: '', droppedSections, length: 0, truncated };
}
