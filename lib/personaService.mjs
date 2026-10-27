/** Host service name consumed by dsh-subagent's child composition. */
export const SUBAGENT_PERSONA_SERVICE = 'subagentPersona';

/**
 * Create the resolver exposed to the host child-agent composition hook.
 *
 * dsh-subagent calls `resolve(assistantId, { parent, child })` only for a fork
 * that names an assistant, while it composes the child (`child` is the child
 * agent's ctx). The resolver:
 *  - takes the user from the parent session (`userOfParent(parent)`),
 *  - returns `promptFor({ assistantId, userId })` — '' for an unknown assistant,
 *    which the host turns into PERSONA_UNAVAILABLE,
 *  - marks the child, so the plugin's own section stays empty for it: the
 *    persona arrives as `deployment:persona-prefix` instead.
 *
 * @param {object} options
 * @param {(parent: object) => ?string} options.userOfParent
 * @param {(pair: {assistantId: string, userId: ?string}) => string} options.promptFor
 */
export function createSubagentPersonaResolver({ userOfParent = () => null, promptFor = () => '' } = {}) {
  const personaChildren = new WeakSet();

  return {
    async resolve(assistantId, { parent = null, child = null } = {}) {
      let userId = null;
      try {
        userId = userOfParent(parent) ?? null;
      } catch {
        userId = null;
      }
      const text = promptFor({ assistantId: typeof assistantId === 'string' ? assistantId : '', userId });
      const prompt = typeof text === 'string' ? text : '';
      if (prompt !== '' && child !== null && typeof child === 'object') personaChildren.add(child);
      return prompt;
    },

    /** True for a child whose persona came from `resolve` (by agent or its ctx). */
    owns(agent) {
      if (agent === null || agent === undefined || typeof agent !== 'object') return false;
      if (personaChildren.has(agent)) return true;
      const ctx = agent.ctx;
      return ctx !== null && typeof ctx === 'object' && personaChildren.has(ctx);
    }
  };
}
