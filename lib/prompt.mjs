// Rendering the one prompt section this plugin owns.
//
// Four sections, in this order, each dropped entirely when empty:
//
//   # кто ты                      — the assistant: prompt plus its general notes
//   # с кем ты общаешься           — the virtual user: prompt plus facts
//   # о том, с кем ты общаешься…   — memory au:<assistant>:<user>
//   # дополнительные сведения…     — memory ua:<user>:<assistant>
//
// The text is a pure function of (personas, memory rows, limit): no I/O, no time,
// so the same state renders the same string and a test can assert it verbatim.

export const SECTION_TITLES = Object.freeze({
  assistant: '# кто ты',
  user: '# с кем ты общаешься',
  aboutUser: '# о том, с кем ты общаешься, у тебя накоплена следующая инфа',
  forUser: '# дополнительные сведения о тебе в контексте этого пользователя'
});

export const DEFAULT_LIMIT = 6000;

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
  limit = DEFAULT_LIMIT
} = {}) {
  const about = [...memoryText(parentAboutUser), memoryText(aboutUser)].filter((part) => part !== '');
  const forThis = [...memoryText(parentForUser), memoryText(forUser)].filter((part) => part !== '');

  // Own pair memory goes last inside its section, so it is closer to the question
  // and therefore weightier than what the parent passed down.
  const sections = [
    { key: 'assistant', text: block(SECTION_TITLES.assistant, [assistant?.prompt ?? '', assistant?.notes ?? '']) },
    { key: 'user', text: block(SECTION_TITLES.user, [user?.prompt ?? '', user?.facts ?? '']) },
    { key: 'aboutUser', text: block(SECTION_TITLES.aboutUser, about) },
    { key: 'forUser', text: block(SECTION_TITLES.forUser, forThis) }
  ].filter((section) => section.text !== '');

  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
  const droppedSections = [];
  let truncated = false;

  // Trim from the end: memory is the cheapest thing to lose, the persona is not.
  while (sections.length > 0) {
    const assembled = sections.map((section) => section.text).join('\n');
    if (assembled.length <= cap) {
      return { text: assembled, droppedSections, length: assembled.length, truncated };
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
