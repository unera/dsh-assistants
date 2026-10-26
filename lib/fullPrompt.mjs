// The whole system prompt, not just our section.
//
// The host's `systemPrompt` service assembles every registered section: the harness's
// own, the persona profiles, mneme's, ours. `assemble(context)` is what the agent loop
// calls before a step, and it answers with `{sections: [{name, text}], contexts, tools}`.
// The preview joins those the same way the harness does — sections in assembly order,
// separated by a blank line — so the card shows what would really be sent.

/** Our own section's name, so the card can mark it. */
export const OWN_SECTION = 'dsh-assistants:personas';

/** Sections that come before ours in the host's own ordering. */
const PERSONA_ANCHORS = ['harness:identity', 'deployment:persona-prefix', 'deployment:persona-suffix'];

/**
 * @param {object} options
 * @param {Function} options.resolveService `() => systemPrompt | null`
 * @param {object} [options.log]
 */
export function createFullPromptPreview({ resolveService = () => null, log = null } = {}) {
  const service = () => {
    try {
      return typeof resolveService === 'function' ? resolveService() : null;
    } catch {
      return null;
    }
  };

  /**
   * @returns {Promise<{available: boolean, text?: string, sections?: object[], error?: string, message?: string}>}
   */
  /**
   * @param {object} context assembly context
   * @param {object} [ours] `{text, name, order}` — our own render, inserted here
   */
  async function build(context = {}, ours = null) {
    const systemPrompt = service();
    if (systemPrompt === null || systemPrompt === undefined || typeof systemPrompt.assemble !== 'function') {
      return { available: false, error: 'system-prompt-unavailable' };
    }
    let assembly;
    try {
      assembly = await systemPrompt.assemble(context);
    } catch (error) {
      const message = String(error?.message ?? error);
      log?.warn?.(`[dsh-assistants] full prompt assembly failed: ${message}`);
      return { available: false, error: 'assemble-failed', message };
    }
    const sections = Array.isArray(assembly?.sections) ? assembly.sections : [];
    if (sections.length === 0) return { available: false, error: 'no-sections' };
    // Sections that exist but are all empty mean the same thing as none at all.
    const parts = [];
    const report = [];
    for (const section of sections) {
      const text = typeof section?.text === 'string' ? section.text : '';
      if (text === '') continue;
      parts.push(text);
      report.push({
        name: String(section?.name ?? ''),
        length: text.length,
        ours: section?.name === OWN_SECTION
      });
    }
    const text = parts.join('\n\n');
    if (text === '') return { available: false, error: 'empty-assembly' };
    const oursText = typeof ours?.text === 'string' ? ours.text.trim() : '';
    if (oursText === '') {
      const found = report.find((section) => section.ours) ?? null;
      return {
        available: true,
        text: parts.join('\n\n'),
        sections: report,
        ours: found === null ? null : { name: found.name, length: found.length },
        inserted: false,
        total: parts.join('\n\n').length
      };
    }

    // The host cannot render our section without an agent (`text(context)` reads the
    // session), so the assembled prompt has none. We insert our own render at the
    // place the host would have put it: after the persona blocks, before the rest.
    const anchor = report.reduce(
      (last, section, index) => (PERSONA_ANCHORS.includes(section.name) ? index : last),
      -1
    );
    const at = anchor + 1 > report.length ? report.length : anchor + 1;
    const insertedSections = [
      ...report.slice(0, at),
      { name: OWN_SECTION, length: oursText.length, ours: true, inserted: true },
      ...report.slice(at)
    ];
    const insertedParts = [
      ...parts.slice(0, at),
      oursText,
      ...parts.slice(at)
    ];
    const insertedText = insertedParts.join('\n\n');
    return {
      available: true,
      text: insertedText,
      sections: insertedSections,
      ours: { name: OWN_SECTION, length: oursText.length, inserted: true },
      inserted: true,
      placedAfter: at === 0 ? null : insertedSections[at - 1].name,
      total: insertedText.length
    };
  }

  return { build };
}
