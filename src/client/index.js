// Client half of @dr-co/dsh-assistants.
//
// It is a real client plugin (the shape `@dr-co/dsh-skills` uses), not a script
// injected into index.html: the package declares `dsh.client` in package.json, the
// host loads `lib/client.js` and calls `apply(ctx)`, and everything below is slot
// registrations through the public registry.
//
// Three contributions:
//   settings.section            the admin page
//   conversation.input.left     the two pickers in the composer row
//   conversation.chat.node      the assistant's name and icon above a turn

import { AssistantsPicker } from './composer.js';
import { AssistantsPage } from './page.js';
import { createTurnHead, resolveOfficialNode } from './head.js';
import { DICTIONARIES, NS } from './locales.js';
import { mountStyle } from './styles.js';

export { AssistantsPage, AssistantsPicker };
export { validateRuleDraft, buildSavePayload, parseChatLink, moveItem, removeItem } from './format.js';
export { DICTIONARIES, NS };

const SETTINGS_ID = 'dsh-assistants';
const PICKERS_ID = 'dsh-assistants-pickers';

/**
 * Client plugin entry.
 * @param {object} ctx client root context: `slots`, `locale`, `effect`, `logger`
 */
export function apply(ctx) {
  const t = ctx.locale.bind(NS);

  ctx.effect(() => {
    ctx.locale.register(NS, 'en', DICTIONARIES.en);
    ctx.locale.register(NS, 'zh', DICTIONARIES.zh);
    return () => {};
  }, 'dsh-assistants: dictionaries');

  // Another plugin may have registered `ru` first; the registry throws on a
  // duplicate id and that must not take the client half down with it.
  ctx.effect(() => {
    try {
      return ctx.locale.addLanguage('ru');
    } catch (error) {
      if (!/already/i.test(String(error?.message ?? error))) throw error;
      return () => {};
    }
  }, 'dsh-assistants: ru language');

  ctx.effect(() => {
    ctx.locale.register(NS, 'ru', DICTIONARIES.ru);
    return () => {};
  }, 'dsh-assistants: ru dictionary');

  ctx.effect(() => mountStyle(), 'dsh-assistants: styles');

  // 1. The admin page, as a settings section next to the built-in ones.
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: SETTINGS_ID,
        order: 30,
        label: () => t('nav.title')
      },
      AssistantsPage
    )
  );

  // 2. The pickers, in the composer row. The slot is session-scoped, so the value
  //    written here belongs to the conversation the host is showing.
  ctx.slots.inject('conversation.input.left', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: PICKERS_ID,
        order: 50,
        label: () => t('composer.hint')
      },
      AssistantsPicker
    )
  );

  // 3. Names above the two kinds of turn: the assistant's above an answer
  //    (`turn-process`), the virtual user's above a human message (`user`). Both
  //    shadow the official node at a lower priority and render the official
  //    component inside, unchanged, so markdown and tool cards stay the host's.
  for (const [key, kind, label] of [
    ['turn-process', 'assistant', 'assistant header'],
    ['user', 'user', 'user header']
  ]) {
    const official = resolveOfficialNode(ctx, key, null);
    if (official === null) {
      ctx.logger?.warn?.(`[dsh-assistants] official ${key} node not found: ${label} stays off`);
      continue;
    }
    const Head = createTurnHead({ official, kind });
    ctx.slots.inject('conversation.chat.node', () =>
      ctx.slots.register(
        {
          name: 'conversation.chat.node',
          key,
          // The official entry sits at 0 and the lower priority renders; declaring
          // the official locale namespace keeps the `t` it expects in its props.
          priority: -10,
          locale: 'chat'
        },
        Head
      )
    );
  }
}

export default Object.freeze({ apply, NS });
