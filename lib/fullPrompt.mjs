// The whole system prompt, not just our section.
//
// The host's `systemPrompt` service assembles every registered section: the harness's
// own, the persona profiles, mneme's, ours. `assemble(context)` is what the agent loop
// calls before a step, and it answers with `{sections: [{name, text}], contexts, tools}`.
// The preview joins those the same way the harness does — sections in assembly order,
// separated by a blank line — so the card shows what would really be sent.

/** Our own section's name, so the card can mark it. */
export const OWN_SECTION = 'dsh-assistants:personas';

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
  async function build(context = {}) {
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
    const ours = report.find((section) => section.ours) ?? null;
    return {
      available: true,
      text,
      sections: report,
      ours: ours === null ? null : { name: ours.name, length: ours.length },
      total: text.length
    };
  }

  return { build };
}
