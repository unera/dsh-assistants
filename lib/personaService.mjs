import { buildPersonaPrompt } from './personaPrompt.mjs';
import { personaDirective, personaDirectiveTitle } from './prompt.mjs';

/** Host service name consumed by the patched subagent_fork implementation. */
export const SUBAGENT_PERSONA_SERVICE = 'subagentPersona';

function sessionIdOf(value) {
  const candidates = [
    value?.session?.id,
    value?.session?.sessionId,
    value?.id,
    value?.agent?.session?.id,
    value?.agent?.session?.sessionId,
    value?.agent?.id
  ];
  return candidates.find((candidate) => typeof candidate === 'string' && candidate !== '') ?? '';
}

/**
 * Create the resolver exposed to the host child-agent composition hook.
 * The hook deliberately accepts one target id; parent/child are context only.
 */
export function createSubagentPersonaResolver({ store, resolver, language = 'ru', limit } = {}) {
  return {
    async resolve(targetId, { parent = null, child = null } = {}) {
      const sessionId = sessionIdOf(parent) || sessionIdOf(child);
      const result = buildPersonaPrompt({ store, resolver, targetId, sessionId, language, limit });
      if (result.ok !== true) {
        throw new Error(`unknown assistant persona: ${result.assistantId ?? targetId ?? ''}`);
      }
      return [
        personaDirectiveTitle(language),
        personaDirective(language),
        result.text
      ].filter(Boolean).join('\n\n');
    }
  };
}
