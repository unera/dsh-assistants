// The pair keys, spelled once.
//
// `au:<assistant>:<user>` is what the assistant knows about the person;
// `ua:<user>:<assistant>` is how that person wants this assistant to answer. The
// host writes them in its own module; the page needs the same spelling to find the
// rows it is editing, so it is duplicated here in one place only.

export function aboutUserKey(assistantId, userId) {
  if (!assistantId || !userId) return null;
  return `au:${assistantId}:${userId}`;
}

export function forUserKey(assistantId, userId) {
  if (!assistantId || !userId) return null;
  return `ua:${userId}:${assistantId}`;
}
