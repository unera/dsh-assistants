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
 */
export function createSubagentPersonaResolver({ userOfParent = () => null, promptFor = () => '' } = {}) {
  return {
    async resolve(assistantId, { parent = null } = {}) {
      let userId = null;
      try {
        userId = userOfParent(parent) ?? null;
      } catch {
        userId = null;
      }
      const text = promptFor({ assistantId: typeof assistantId === 'string' ? assistantId : '', userId });
      return typeof text === 'string' ? text : '';
    }
  };
}
