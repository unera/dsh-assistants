// The single place that maps the public bucket vocabulary to the short internal
// storage keys. Everything else — tools, prompt text, docs, search results — goes
// through these two functions, so a change to the naming stays in one file.
//
//   about-user      → au   (facts about the user, shared across assistants)
//   for-this-user   → ua   (how this assistant answers this user)
//   memory          → mem  (long-term searchable episodes, user-scoped)
//   assistant-notes → an   (the assistant's own notes, assistant-scoped)

export const BUCKET_BY_NAME = Object.freeze({
  'about-user': 'au',
  'for-this-user': 'ua',
  'memory': 'mem',
  'assistant-notes': 'an'
});

export const BUCKET_NAME_BY_KEY = Object.freeze({
  au: 'about-user',
  ua: 'for-this-user',
  mem: 'memory',
  an: 'assistant-notes'
});

/** Public names, in the order tools and docs should present them. */
export const BUCKET_NAMES = Object.freeze(Object.keys(BUCKET_BY_NAME));

/**
 * Public bucket name → internal key. `au`/`ua` are accepted as deprecated value
 * aliases for one release (an alias inside one parameter, not a second tool name —
 * it cannot shadow dsh-mneme). Returns `null` for empty, `undefined` for unknown.
 */
export function bucketKeyOf(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return null;
  if (BUCKET_BY_NAME[text] !== undefined) return BUCKET_BY_NAME[text];
  if (text === 'au' || text === 'ua') return text;
  return undefined;
}

/** Internal key → public name. Unknown keys pass through unchanged. */
export function bucketNameOf(key) {
  return BUCKET_NAME_BY_KEY[key] ?? String(key ?? '');
}
