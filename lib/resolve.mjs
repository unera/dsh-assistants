// Session → (assistant, user).
//
// The ladder per axis: an explicit per-session choice made by a human, then the
// ordered rules, then the axis default. Both axes are resolved independently and
// both write their own log line, so "why did this session get Ada" is always one
// `grep` away.

import { findById } from './model.mjs';
import { resolveAxis } from './rules.mjs';

/**
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.identity resolver from `lib/identity.mjs`
 * @param {object} [options.log]
 */
export function createResolver({ store, identity, log = null } = {}) {
  const cache = new Map();

  function compute(sessionId) {
    const state = store.state;
    const context = identity.resolveSync(sessionId);
    const manual = state.sessions[String(sessionId)] ?? null;

    // An explicit "none" chosen in the pickers is a decision, not an absent field: the
    // rules must not fill it in afterwards.
    const explicitNone = manual?.none === true;
    const noneAssistant = explicitNone || manual?.noneAssistant === true;
    const noneUser = explicitNone || manual?.noneUser === true;
    const assistantAxis = noneAssistant
      ? { assign: null, ruleIndex: null, reason: 'picker-none' }
      : manual?.assistant !== undefined
        ? { assign: manual.assistant, ruleIndex: null, reason: 'manual' }
        : resolveAxis(state.rules.assistants, context, state.defaults.assistant);
    const userAxis = noneUser
      ? { assign: null, ruleIndex: null, reason: 'picker-none' }
      : manual?.user !== undefined
        ? { assign: manual.user, ruleIndex: null, reason: 'manual' }
        : resolveAxis(state.rules.users, context, state.defaults.user);

    const assistant = findById(state.assistants, assistantAxis.assign);
    const user = findById(state.users, userAxis.assign);

    const resolved = {
      sessionId: String(sessionId),
      transport: context.transport,
      context,
      assistant,
      user,
      assistantAxis,
      userAxis
    };

    logLine(resolved, 'assistant', assistant, assistantAxis);
    logLine(resolved, 'user', user, userAxis);
    return resolved;
  }

  function logLine(resolved, axis, persona, decision) {
    const id = persona?.id ?? '-';
    const name = persona?.name ? ` (${persona.name})` : '';
    const rule = decision.ruleIndex === null ? decision.reason : `#${decision.ruleIndex}`;
    const reason = decision.ruleIndex === null ? '' : ` ${decision.reason}`;
    log?.info?.(
      `[dsh-assistants] session=${resolved.sessionId} transport=${resolved.transport} ` +
        `${axis}=${id}${name} rule=${rule}${reason}`
    );
  }

  return {
    /** Cached resolution for a session; recomputed when the store changes. */
    forSession(sessionId) {
      const key = String(sessionId ?? '');
      if (key === '') return compute(key);
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const resolved = compute(key);
      // An unknown transport is a guess by omission: caching it would keep the
      // session wrong even after its identity becomes known.
      if (resolved.transport !== 'unknown') cache.set(key, resolved);
      return resolved;
    },
    /** Drop the cache: called on every store change and when a session ends. */
    invalidate(sessionId) {
      if (sessionId === undefined) cache.clear();
      else cache.delete(String(sessionId));
    },
    /** Raw context for the diag route. */
    contextOf(sessionId) {
      return identity.resolveSync(sessionId);
    }
  };
}
