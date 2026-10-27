/** Host service name consumed by the patched subagent_fork implementation. */
export const SUBAGENT_PERSONA_SERVICE = 'subagentPersona';

export const SUBAGENT_PERSONA_PROMPT = '------------------\nsubagentPersona prompt\n------------------';

/**
 * Create the resolver exposed to the host child-agent composition hook.
 * The marker is intentionally independent of all resolver inputs.
 */
export function createSubagentPersonaResolver() {
  return {
    async resolve() {
      return SUBAGENT_PERSONA_PROMPT;
    }
  };
}
