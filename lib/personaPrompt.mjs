import { findById } from './model.mjs';
import { pairKeys } from './memory.mjs';
import { renderPrompt, DEFAULT_LIMIT } from './prompt.mjs';
import { demoteHeadings } from './markdown.mjs';

/**
 * Build the base prompt for one assistant persona and the current user pair.
 * The target is deliberately the only persona input; the current user comes
 * from the current session resolution.
 */
export function buildPersonaPrompt({
  store,
  resolver,
  targetId = '',
  sessionId = '',
  language = 'ru',
  limit = DEFAULT_LIMIT
} = {}) {
  const current = resolver?.forSession?.(sessionId) ?? { assistant: null, user: null };
  const requested = typeof targetId === 'string' ? targetId.trim() : '';
  const assistantId = requested || current.assistant?.id || store?.state?.defaults?.assistant || '';
  const assistant = findById(store?.state?.assistants ?? [], assistantId);
  if (assistant === null) return { ok: false, error: 'unknown-assistant', assistantId };

  const user = current.user ?? findById(store?.state?.users ?? [], store?.state?.defaults?.user);
  const userId = user?.id ?? '';
  const keys = pairKeys(assistant.id, userId);
  const aboutUser = keys.about === null ? [] : store.memoryOf(keys.about);
  const forUser = keys.forUser === null ? [] : store.memoryOf(keys.forUser);
  const rendered = renderPrompt({
    assistant,
    user,
    aboutUser,
    forUser,
    // Persona output deliberately selects assistant/user only. Launch targets and
    // directory guidance belong to the outer howto_start_subagent section.
    availableAssistants: [],
    availableUsers: [],
    language,
    limit,
    sections: ['assistant', 'user'],
    includeMemoryRules: false,
    includePersonaDirective: false
  });

  return {
    ok: true,
    assistantId: assistant.id,
    userId: userId || null,
    memoryKeys: keys,
    // The host/fork supplies the outer H1. Keep this inserted body at H2+.
    text: demoteHeadings(rendered.text),
    sections: rendered.parts ?? [],
    truncated: rendered.truncated,
    droppedSections: rendered.droppedSections
  };
}
