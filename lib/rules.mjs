// Rule matching.
//
// Two independent axes, each with its own ordered list. A rule is a bag of
// conditions plus `assign`; every condition present has to hold, and a condition
// the session cannot answer (no `bot_id` on a web session) makes the rule miss.
// First match wins; a rule with no conditions is the axis default.

/**
 * @param {object} rule normalized rule from `lib/model.mjs`
 * @param {object} context `{transport, botId, groupId, chatId, senderId, conversation}`;
 *   any field may be null when the session cannot provide it
 * @returns {boolean}
 */
export function ruleMatches(rule, context) {
  if (rule === null || typeof rule !== 'object') return false;
  const conditions = rule.conditions ?? {};
  const keys = Object.keys(conditions);
  if (keys.length === 0) return true;

  const session = normalizeContext(context);

  for (const key of keys) {
    const expected = conditions[key];
    if (key === 'regexp') {
      if (session.conversation === null) return false;
      if (!expected.test(session.conversation)) return false;
      continue;
    }
    const actual = session[key];
    if (actual === null || actual === undefined) return false;
    if (String(actual) !== String(expected)) return false;
  }
  return true;
}

function normalizeContext(context) {
  const value = context ?? {};
  return {
    transport: typeof value.transport === 'string' && value.transport !== '' ? value.transport : null,
    bot_id: value.botId ?? null,
    group_id: value.groupId ?? null,
    chat_id: value.chatId ?? null,
    thread_id: value.threadId ?? null,
    sender_id: value.senderId ?? null,
    conversation: value.conversation ?? null
  };
}

/**
 * Resolve one axis.
 *
 * @param {object[]} rules ordered rules of this axis
 * @param {object} context session context
 * @param {?string} fallback persona id used when no rule matched
 * @returns {{assign: ?string, ruleIndex: ?number, reason: string}}
 *   `ruleIndex` is 1-based for humans; `reason` is what the log line prints
 */
export function resolveAxis(rules, context, fallback) {
  const list = Array.isArray(rules) ? rules : [];
  for (const [index, rule] of list.entries()) {
    if (!ruleMatches(rule, context)) continue;
    return {
      assign: rule.assign ?? null,
      ruleIndex: index + 1,
      reason: rule.isDefault === true ? 'default-rule' : rule.description || 'matched'
    };
  }
  return {
    assign: fallback ?? null,
    ruleIndex: null,
    reason: fallback ? 'fallback' : 'no-rule-matched'
  };
}
