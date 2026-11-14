// The persona of a session, for other plugins.
//
// The voice chat needs one thing from this plugin: what the assistant is called, so the phone's
// screen can show "Кеша" instead of a bare line of text. That is a read of the same resolver the
// admin routes use — not a second opinion about who is talking.
//
// Nothing is cached here: the resolver already keeps a cache and drops it on every store change,
// so a renamed assistant shows up on the next exchange without a restart.

/** @param value - a persona from the store, or null. @returns `{id, name, icon}` or null. */
function personaOf(value) {
  if (!value || typeof value !== 'object') return null;
  const id = typeof value.id === 'string' ? value.id : '';
  if (!id) return null;
  return {
    id,
    name: typeof value.name === 'string' && value.name ? value.name : id,
    icon: typeof value.icon === 'string' ? value.icon : ''
  };
}

/**
 * Build the service.
 *
 * @param options - `resolver` from `createResolver`, and an optional logger.
 * @returns `{personaOf(sessionId), transportOf(sessionId)}`
 */
export function createPersonaService({ resolver, log = null } = {}) {
  if (!resolver || typeof resolver.forSession !== 'function') {
    throw new TypeError('createPersonaService needs a resolver with forSession()');
  }

  return Object.freeze({
    /**
     * Who is talking in this session: the assistant, the user, and how they got here.
     *
     * Synchronous on purpose — it is read while a message is being assembled, and an await there
     * would buy nothing: the resolver already has the answer in memory.
     *
     * @param sessionId - the session to ask about.
     * @returns `{assistant, user, transport}`; both personas are null when nothing is assigned.
     */
    personaOf(sessionId) {
      try {
        const resolved = resolver.forSession(String(sessionId ?? ''));
        return {
          assistant: personaOf(resolved?.assistant),
          user: personaOf(resolved?.user),
          transport: typeof resolved?.transport === 'string' && resolved.transport ? resolved.transport : 'unknown'
        };
      } catch (error) {
        // A caller that shows a label must not fail because a rule is broken: no name is a
        // smaller problem than no answer.
        log?.warn?.(`[dsh-assistants] personaOf(${String(sessionId)}) failed: ${error?.message ?? error}`);
        return { assistant: null, user: null, transport: 'unknown' };
      }
    }
  });
}

export default createPersonaService;
