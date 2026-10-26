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
import { pickComposerSlot, safeMount } from './mounting.js';

export { AssistantsPage, AssistantsPicker };
export { safeMount, pickComposerSlot, COMPOSER_SLOTS } from './mounting.js';
export { validateRuleDraft, buildSavePayload, parseChatLink, moveItem, removeItem } from './format.js';
export { DICTIONARIES, NS };

const SETTINGS_ID = 'dsh-assistants';
const PICKERS_ID = 'dsh-assistants-pickers';

// Mounting is isolated on purpose: see `mounting.js` for why and for the probe over
// the renamed composer slots.

/**
 * Client plugin entry.
 * @param {object} ctx client root context: `slots`, `locale`, `effect`, `logger`
 */
export function apply(ctx) {
  let t = (key) => key;
  try {
    t = ctx.locale.bind(NS);
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-assistants] locale unavailable, falling back to keys: ${error?.message ?? error}`);
  }

  safeMount(ctx, 'dictionaries', () => {
    ctx.effect(() => {
      ctx.locale.register(NS, 'en', DICTIONARIES.en);
      ctx.locale.register(NS, 'zh', DICTIONARIES.zh);
      return () => {};
    }, 'dsh-assistants: dictionaries');
  });

  // Another plugin may have registered `ru` first; the registry throws on a
  // duplicate id and that must not take the client half down with it.
  safeMount(ctx, 'ru language', () => {
    ctx.effect(() => {
      try {
        return ctx.locale.addLanguage('ru');
      } catch (error) {
        if (!/already/i.test(String(error?.message ?? error))) throw error;
        return () => {};
      }
    }, 'dsh-assistants: ru language');
  });

  safeMount(ctx, 'ru dictionary', () => {
    ctx.effect(() => {
      ctx.locale.register(NS, 'ru', DICTIONARIES.ru);
      return () => {};
    }, 'dsh-assistants: ru dictionary');
  });

  safeMount(ctx, 'styles', () => ctx.effect(() => mountStyle(), 'dsh-assistants: styles'));

  // 1. The admin page, as a settings section next to the built-in ones.
  safeMount(ctx, 'settings.section', () => {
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
  });

  // 2. The pickers, in the composer row. The slot is session-scoped, so the value
  //    written here belongs to the conversation the host is showing.
  const composerSlot = pickComposerSlot(ctx, (message) => ctx.logger?.warn?.(`[dsh-assistants] ${message}`));
  if (composerSlot !== null) {
    safeMount(ctx, composerSlot, () => {
      ctx.slots.inject(composerSlot, () =>
        ctx.slots.register(
          { name: composerSlot, id: PICKERS_ID, order: 50, label: () => t('composer.hint') },
          AssistantsPicker
        )
      );
    });
  }

  // 3. The names above a turn: the assistant's over an answer (`turn-process`), the
  //    virtual user's over a human message (`user`). Both shadow the official node
  //    at a lower priority and render it inside, unchanged.
  for (const [key, kind] of [
    ['turn-process', 'assistant'],
    ['user', 'user']
  ]) {
    safeMount(ctx, `conversation.chat.node:${key}`, () => {
      const official = resolveOfficialNode(ctx, key, null);
      if (official === null) {
        throw new Error(`official "${key}" node not found: header stays off`);
      }
      const Head = createTurnHead({ official, kind });
      ctx.slots.inject('conversation.chat.node', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.node',
            key,
            priority: -10,
            locale: 'chat'
          },
          Head
        )
      );
    });
  }
}

export default Object.freeze({ apply, NS });
