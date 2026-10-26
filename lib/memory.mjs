// Pair memory.
//
// Two buckets only, and both are keyed by the pair, because the interesting thing
// is never "what is known about a person in general" but "what does *this*
// assistant know about *this* person" and "how does *this* person want *this*
// assistant to behave". That is why Ada's knowledge of Marish never leaks to
// Kesha.
//
import { renderPrompt } from './prompt.mjs';

// `au:` — the assistant about the user
// `ua:` — the user about the assistant (how to answer this person)
//
// Subagents do not write memory: a delegated worker's opinion of the person is
// not the assistant's opinion. They do read, and they read their own pair on top
// of the parent's.

export const MEMORY_TARGETS = Object.freeze(['about-user', 'for-this-user']);

const TARGET_TO_KIND = Object.freeze({
  'about-user': 'au',
  'for-this-user': 'ua'
});

/** `au:<assistant>:<user>` */
export function aboutUserKey(assistantId, userId) {
  return `au:${assistantId}:${userId}`;
}

/** `ua:<user>:<assistant>` */
export function forUserKey(assistantId, userId) {
  return `ua:${userId}:${assistantId}`;
}

/** Both keys of the pair, in reading order. */
export function pairKeys(assistantId, userId) {
  if (!assistantId || !userId) return { about: null, forUser: null };
  return { about: aboutUserKey(assistantId, userId), forUser: forUserKey(assistantId, userId) };
}

/** Render the pair through the prompt renderer: one place, no second copy of it. */
export function renderPair({
  assistant,
  user,
  aboutUser = [],
  forUser = [],
  aboutSummary = null,
  forSummary = null,
  limit = undefined
} = {}) {
  return renderPrompt({ assistant, user, aboutUser, forUser, aboutSummary, forSummary, limit });
}

/** Map the tool's `target` argument to the bucket kind it writes. */
export function kindOfTarget(target) {
  const value = typeof target === 'string' ? target.trim() : '';
  if (value === '') return 'au';
  return TARGET_TO_KIND[value] ?? null;
}

/** Human-readable name of a key, for the tool's reply and for the card. */
export function describeKey(key) {
  const [kind] = String(key).split(':');
  return kind === 'ua' ? 'for this user' : 'about this user';
}

/**
 * Everything the prompt needs for one session, including the parent pair when the
 * session is a subagent's.
 *
 * @param {object} options
 * @param {object} options.store
 * @param {object} options.resolved result of `resolver.forSession`
 * @param {?object} [options.parent] parent session's resolved pair
 */
export function memoriesFor({ store, resolved, parent = null }) {
  const assistantId = resolved?.assistant?.id ?? null;
  const userId = resolved?.user?.id ?? null;
  const own = pairKeys(assistantId, userId);

  const parentKeys = pairKeys(parent?.assistant?.id ?? null, parent?.user?.id ?? null);
  const samePair = own.about !== null && own.about === parentKeys.about;

  return {
    keys: own,
    aboutUser: own.about === null ? [] : store.memoryOf(own.about),
    forUser: own.forUser === null ? [] : store.memoryOf(own.forUser),
    parentAboutUser: parentKeys.about === null || samePair ? [] : store.memoryOf(parentKeys.about),
    parentForUser: parentKeys.forUser === null || samePair ? [] : store.memoryOf(parentKeys.forUser)
  };
}
