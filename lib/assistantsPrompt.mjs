// The one place that turns an (assistant, user) pair into prompt text.
//
// Both consumers call it: the plugin's own system prompt section (pair chosen by
// rules or a binding) and the `subagentPersona` resolver (assistant chosen by the
// fork, user taken from the parent session). The text holds the assistant card,
// the user card, the list of assistants and users, the subagent launch rules
// (only when an assistant is set) and the pair memory.

import { findById } from './model.mjs';
import { memoriesFor } from './memory.mjs';
import { renderPrompt, DEFAULT_LIMIT } from './prompt.mjs';

export const ASSISTANTS_PROMPT_SECTIONS = Object.freeze(['assistant', 'user', 'directory', 'howto_start_subagent', 'memoryRules', 'memoryBankRules', 'assistantNotesRules']);

/**
 * Sections a FORK child gets in the block in front of its task: the assistant card only.
 *
 * Everything else the card list carries — who the person is, how to keep memory, how to
 * launch subagents — is already in the system prompt the child inherited, so repeating it
 * buys nothing and costs tokens on every single turn.
 */
export const FORK_DELTA_SECTIONS = Object.freeze(['assistant']);

/**
 * Sections for the block in front of a fork's task.
 *
 * The delta is the assistant card only — unless the prompt the child inherited carries no
 * person card (its root resolved no user), and then the person travels in the delta too.
 *
 * @param {{rootHasUser: boolean}} options
 * @returns {string[]} section names
 */
export function forkDeltaSections({ rootHasUser = false } = {}) {
  return rootHasUser ? [...FORK_DELTA_SECTIONS] : [...FORK_DELTA_SECTIONS, 'user'];
}

/**
 * Sections a SPAWNED child gets in its system prompt. A child already knows who sent it and must not
 * recruit further subagents, so the directory and the launch rules are dropped —
 * only the persona card, the person card and the memory vocabulary remain.
 */
export const CHILD_PROMPT_SECTIONS = Object.freeze(['assistant', 'user', 'memoryRules']);

const EMPTY = Object.freeze({ text: '', droppedSections: [], length: 0, truncated: false, parts: [] });

function idOf(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

/**
 * @param {object} options
 * @param {object} options.store plugin store
 * @param {object} [options.memoryStore] SQLite memory store; optional so the render
 *   remains usable where only the JSON store exists
 * @param {?string} [options.assistantId] may be missing, empty or unknown
 * @param {?string} [options.userId] may be missing, empty or unknown
 * @param {?{assistant: ?object, user: ?object}} [options.parent] parent pair (subagents inherit its memory)
 * @returns {{text: string, droppedSections: string[], length: number, truncated: boolean, assistant: ?object, user: ?object}}
 */
export function assistantsPrompt({
  store,
  memoryStore = null,
  assistantId = null,
  userId = null,
  parent = null,
  language = 'ru',
  limit = DEFAULT_LIMIT,
  memoryBanks = true,
  child = false,
  sections = null
} = {}) {
  const assistantKey = idOf(assistantId);
  const userKey = idOf(userId);
  const assistant = assistantKey === '' ? null : findById(store?.state?.assistants ?? [], assistantKey);
  const user = userKey === '' ? null : findById(store?.state?.users ?? [], userKey);
  if (assistant === null && user === null) return { ...EMPTY, assistant, user };

  const memories = memoriesFor({ memoryStore, resolved: { assistant, user }, parent });
  const rendered = renderPrompt({
    assistant,
    user,
    aboutUser: memories.aboutUser,
    forUser: memories.forUser,
    parentAboutUser: memories.parentAboutUser,
    parentForUser: memories.parentForUser,
    availableAssistants: store?.state?.assistants ?? [],
    availableUsers: store?.state?.users ?? [],
    // An explicit list wins: a fork's persona block is the DELTA against the prompt its
    // parent already carries, and that delta is the assistant card alone.
    sections: Array.isArray(sections) && sections.length > 0
      ? [...sections]
      : (child ? [...CHILD_PROMPT_SECTIONS] : [...ASSISTANTS_PROMPT_SECTIONS]),
    limit,
    language,
    memoryBanks
  });
  return { ...rendered, assistant, user };
}
