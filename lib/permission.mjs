// Applying the virtual user's access mode to a session.
//
// The host owns the decision: `@deepseek-ai/dsh-permission-presets` registers the
// `permissionPresets` service with `current(session)` and `set(session, name)` —
// the same two calls its own `/permission` command makes. This wrapper keeps the
// engine synchronous about decisions and honest about outcomes: every call answers
// `applied`, `already`, `pending` or `error`, and never throws into a hook chain.
//
// A session the host does not know yet is `pending`, not an error: the plugin is
// mounted before sessions exist, and one line per session at boot was pure noise.
const NO_SERVICE = 'permission-service-unavailable';

function currentOf(service, session) {
  try {
    const value = typeof service.current === 'function' ? service.current(session) : null;
    return typeof value === 'string' && value !== '' ? value : null;
  } catch {
    return null;
  }
}

export function createPermissionApplier({ resolveService = () => null, resolveSession = () => null, log = null } = {}) {
  const warned = new Set();

  function warnOnce(key, message) {
    if (warned.has(key)) return;
    warned.add(key);
    log?.warn?.(message);
  }

  return {
    available() {
      const service = resolveService();
      return service !== null && service !== undefined && typeof service.set === 'function';
    },

    catalogue() {
      const service = resolveService();
      if (service === null || service === undefined) return [];
      const names = service.names;
      if (Array.isArray(names)) return names.filter((name) => typeof name === 'string');
      if (names instanceof Set) return [...names].filter((name) => typeof name === 'string');
      return [];
    },

    /**
     * @param {string} sessionId
     * @param {?string} preset preset name from the user persona, null = do not touch
     * @returns {{result: string, reason?: string}}
     */
    apply(sessionId, preset) {
      if (preset === null || preset === undefined || preset === '') return { result: 'skipped' };
      const service = resolveService();
      if (service === null || service === undefined || typeof service.set !== 'function') {
        warnOnce(NO_SERVICE, `[dsh-assistants] no permissionPresets service: ${NO_SERVICE}`);
        return { result: 'error', reason: NO_SERVICE };
      }
      const session = resolveSession(sessionId);
      if (session === null || session === undefined) return { result: 'pending', reason: 'session-unknown' };
      const current = currentOf(service, session);
      if (current === preset) return { result: 'already' };
      try {
        service.set(session, preset);
        return { result: 'applied' };
      } catch (error) {
        return { result: 'error', reason: error?.message ?? String(error) };
      }
    }
  };
}
