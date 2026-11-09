/** Host service name consumed by dsh-subagent's child composition. */
export const SUBAGENT_PERSONA_SERVICE = 'subagentPersona';

/**
 * Create the resolver exposed to the host child-agent composition hook.
 *
 * dsh-subagent calls `resolve(assistantId, { parent, child })` only for a fork
 * that names an assistant. The resolver takes the user from the parent session
 * (`userOfParent(parent)`) and returns `promptFor({ assistantId, userId })`;
 * '' for an unknown assistant, which the host turns into PERSONA_UNAVAILABLE.
 * The plugin's own section never renders for a child, so this is the only
 * persona a forked child gets.
 *
 * @param {object} options
 * @param {(parent: object) => ?string} options.userOfParent
 * @param {(pair: {assistantId: string, userId: ?string}) => string} options.promptFor
 * @param {(pair: {child: object, parent: object, assistantId: string, userId: ?string}) => void} options.bindChild
 */
export function createSubagentPersonaResolver({ userOfParent = () => null, promptFor = () => '', bindChild = () => {} } = {}) {
  return {
    async resolve(assistantId, { parent = null, child = null } = {}) {
      let userId = null;
      try {
        userId = userOfParent(parent) ?? null;
      } catch {
        userId = null;
      }
      const selectedAssistantId = typeof assistantId === 'string' ? assistantId : '';
      const text = promptFor({ assistantId: selectedAssistantId, userId });
      if (typeof text === 'string' && text !== '') {
        try { bindChild({ child, parent, assistantId: selectedAssistantId, userId }); } catch {}
        return text;
      }
      return '';
    }
  };
}
