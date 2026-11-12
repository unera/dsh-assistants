// Who is speaking: one fetch per session, and every head draws from the same answer.
//
// The head component used to ask the host for the persona itself (`useEffect` + `useState`).
// That works on the assistant node and silently fails on the user one: on DSH 0.2.2 the
// human's head is rendered through `conversation.chat.user.before`, it is painted once, the
// promise resolves after that paint, and the component is never asked to render again — so
// the answer arrives into nothing. Measured, not guessed: six renders of the user head, all
// with an empty persona, and no second render.
//
// So the data lives outside React: a small store keyed by session, a subscription for
// `useSyncExternalStore`, and the head renders whatever is already there. The first paint may
// have nothing, but the store's change re-renders the head — that is what an external store
// is for, and it does not depend on when the host decides to paint.

import { useSyncExternalStore } from 'react';
import { getDiag } from './api.js';

/** sessionId -> { assistant, user } | null while the answer is on its way */
const personas = new Map();
/** sessionId -> promise, so ten heads do not mean ten requests */
const inflight = new Map();
const listeners = new Set();

function snapshotVersion () {
  return personas.size;
}

function emit () {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // a broken listener must not break the others
    }
  }
}

/** Ask the host once per session; the answer lands in the store and wakes the heads. */
export function ensurePersona (sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return;
  if (personas.has(sessionId) || inflight.has(sessionId)) return;
  const request = Promise.resolve()
    .then(() => getDiag(sessionId))
    .then((answer) => {
      const session = answer?.session ?? null;
      personas.set(sessionId, session === null
        ? null
        : { assistant: session.assistant ?? null, user: session.user ?? null, transport: session.transport });
    })
    .catch(() => {
      personas.set(sessionId, null);
    })
    .finally(() => {
      inflight.delete(sessionId);
      emit();
    });
  inflight.set(sessionId, request);
}

/** Drop the cached answer for a session (after the store changed, a session ended). */
export function forgetPersona (sessionId) {
  if (sessionId === undefined) {
    personas.clear();
    inflight.clear();
  } else {
    personas.delete(String(sessionId));
    inflight.delete(String(sessionId));
  }
  emit();
}

/**
 * The persona for this session, or null while it is unknown. Kicks off the fetch on first
 * use, so a caller only has to say "I need it".
 */
export function usePersona (sessionId) {
  ensurePersona(sessionId);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => personas.get(sessionId) ?? null,
    () => personas.get(sessionId) ?? null
  );
}

export { snapshotVersion };
