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
 * Memory now lives in SQLite; the rows are read from `memoryStore`, not from the
 * JSON state. The render shape is unchanged: each row is `{id, text}`.
 *
 * @param {object} options
 * @param {object} options.memoryStore SQLite memory store from `lib/memory-store.mjs`
 * @param {object} options.resolved result of `resolver.forSession`
 * @param {?object} [options.parent] parent session's resolved pair
 */
export function memoriesFor({ memoryStore, resolved, parent = null }) {
  const assistantId = resolved?.assistant?.id ?? null;
  const userId = resolved?.user?.id ?? null;
  const own = pairKeys(assistantId, userId);

  const parentAssistantId = parent?.assistant?.id ?? null;
  const parentUserId = parent?.user?.id ?? null;
  const samePair = assistantId !== null && assistantId === parentAssistantId && userId !== null && userId === parentUserId;

  // `au` is keyed by the user alone, so the facts are shared across assistants and
  // there is no separate "parent's facts" to add; `ua` stays per pair. A missing
  // persona means no pair at all (the prompt renders memory only when both personas
  // exist), so the result is empty rather than the `u-nouser` bucket. No store means
  // no memory.
  const readAbout = (uid) =>
    uid === null || memoryStore === null || memoryStore === undefined
      ? []
      : memoryStore.list({ userId: uid, bucket: 'au' }).map((row) => ({ id: row.id, text: row.body }));
  const readFor = (aid, uid) =>
    aid === null || uid === null || memoryStore === null || memoryStore === undefined
      ? []
      : memoryStore.list({ userId: uid, assistantId: aid, bucket: 'ua' }).map((row) => ({ id: row.id, text: row.body }));

  return {
    keys: own,
    aboutUser: readAbout(userId),
    forUser: readFor(assistantId, userId),
    parentAboutUser: [],
    parentForUser: samePair || parentAssistantId === null || parentUserId === null
      ? []
      : readFor(parentAssistantId, parentUserId)
  };
}
