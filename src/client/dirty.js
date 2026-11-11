// What has changed, and what a save sends.
//
// The page keeps one draft per collection; `null` means "untouched, use what the
// host returned". Everything here is pure so the rules can be tested without a
// browser: a field change makes a tab dirty, choosing another entry does not, and a
// save clears everything at once.

import { buildSavePayload, memoryPayload } from './format.js';

/** The four collections the page can change, in tab order. */
export const COLLECTIONS = Object.freeze([
  { id: 'assistants', label: 'tabs.assistants' },
  { id: 'users', label: 'tabs.users' },
  { id: 'rulesAssistants', label: 'tabs.rulesAssistants' },
  { id: 'rulesUsers', label: 'tabs.rulesUsers' }
]);

/** A draft with nothing edited. */
export const EMPTY_DRAFT = Object.freeze({ assistants: null, users: null, rules: null, memory: null, summaries: null, models: null });

const same = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

/**
 * Which collections differ from what the host has.
 *
 * @param {object} baseline `{assistants, users, rules}` as returned by `/__as/state`
 * @param {object} draft    `{assistants, users, rules}`, `null` per untouched collection
 * @returns {string[]} ids from COLLECTIONS
 */
export function changedTabs(baseline, draft) {
  const base = baseline ?? {};
  const edited = draft ?? {};
  const changed = [];

  if (edited.assistants !== null && edited.assistants !== undefined && !same(base.assistants, edited.assistants)) {
    changed.push('assistants');
  }
  if (edited.users !== null && edited.users !== undefined && !same(base.users, edited.users)) {
    changed.push('users');
  }
  if (edited.rules !== null && edited.rules !== undefined && !same(base.rules, edited.rules)) {
    // The two rule lists live in one draft object but are two tabs.
    if (!same(base.rules?.assistants, edited.rules?.assistants)) changed.push('rulesAssistants');
    if (!same(base.rules?.users, edited.rules?.users)) changed.push('rulesUsers');
  }
  if (edited.memory !== null && edited.memory !== undefined && !same(base.memory, edited.memory)) {
    changed.push('memory');
  }
  if (edited.summaries !== null && edited.summaries !== undefined && !same(base.summaries, edited.summaries)) {
    changed.push('memory');
  }
  if (edited.models !== null && edited.models !== undefined && !same(base.models, edited.models)) {
    changed.push('models');
  }
  return changed;
}

/** The values a save would use: the draft where it exists, the baseline elsewhere. */
export function effective(baseline, draft) {
  const base = baseline ?? {};
  const edited = draft ?? {};
  return {
    assistants: edited.assistants ?? base.assistants ?? [],
    users: edited.users ?? base.users ?? [],
    rules: {
      assistants: edited.rules?.assistants ?? base.rules?.assistants ?? [],
      users: edited.rules?.users ?? base.rules?.users ?? []
    },
    defaults: {
      assistant: base.defaults?.assistant ?? null,
      user: base.defaults?.user ?? null
    },
    memory: edited.memory ?? base.memory ?? {},
    summaries: edited.summaries ?? base.summaries ?? {},
    models: edited.models ?? base.models ?? null
  };
}

/** One payload with all four collections, ready for `POST /__as/save`. */
export function fullPayload(baseline, draft) {
  const values = effective(baseline, draft);
  const payload = buildSavePayload({
    assistants: values.assistants,
    users: values.users,
    rules: values.rules,
    defaults: values.defaults,
    models: values.models
  });
  // The memory lists are edited in place (order, text), so they travel with the same
  // save; without them a reorder would be lost on the next reload.
  payload.memory = memoryPayload(values.memory);
  if (values.summaries !== null && typeof values.summaries === 'object') {
    payload.summaries = values.summaries;
  }
  return payload;
}

/** Does any tab have unsaved changes? */
export function isDirty(baseline, draft) {
  return changedTabs(baseline, draft).length > 0;
}
