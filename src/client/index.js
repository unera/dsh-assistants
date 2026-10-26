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
import { AssistantsPanelIcon } from './icon.js';
import { createTurnHead, resolveOfficialNode } from './head.js';
import { DICTIONARIES, NS } from './locales.js';
import { mountStyle } from './styles.js';
import { pickComposerSlot, safeMount as safeMountRaw } from './mounting.js';
import { reportClient } from './api.js';

export { AssistantsPage, AssistantsPicker };
export { safeMount, pickComposerSlot, COMPOSER_SLOTS } from './mounting.js';
export { validateRuleDraft, buildSavePayload, parseChatLink, moveItem, removeItem } from './format.js';
export { DICTIONARIES, NS };

// Client services are declared, not grabbed: without this the host refuses the
// property access itself ("cannot get property \"locale\" without inject"), and
// every contribution fails at once. Exactly the two services this file uses —
// `logger` is not a client service, and listing it made the whole list fail.
export const inject = ['slots', 'locale'];

const SETTINGS_ID = 'dsh-assistants';
const SIDEBAR_ID = 'dsh-assistants-panel';
const PICKERS_ID = 'dsh-assistants-pickers';

// Mounting is isolated on purpose: see `mounting.js` for why and for the probe over
// the renamed composer slots.

// What actually mounted, and what refused to. Reported to the host at the end of
// `apply`, because a warning in the browser console is invisible in the journal.
const mounted = [];
const failed = [];

function safeMount(ctx, label, run) {
  const outcome = safeMountRaw(ctx, label, run);
  if (outcome.ok) {
    mounted.push(label);
    return true;
  }
  failed.push({
    slot: label,
    kind: outcome.error?.kind ?? 'error',
    message: outcome.error?.message ?? 'unknown failure',
    stack: outcome.error?.stack ?? ''
  });
  return false;
}

/**
 * Client plugin entry.
 * @param {object} ctx client root context: `slots`, `locale`, `effect`, `logger`
 */
export function apply(ctx) {
  let t = (key) => key;
  try {
    t = ctx.locale.bind(NS);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(`[dsh-assistants] locale unavailable, keys are shown as is: ${error?.message ?? error}`);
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
          // Without `locale` the host does not inject `t` into the component and the
          // page renders raw keys.
          locale: NS,
          label: () => t('nav.title')
        },
        AssistantsPage
      )
    );
  });

  // 2. The pickers, in the composer row. The slot is session-scoped, so the value
  //    written here belongs to the conversation the host is showing.
  const composerSlot = pickComposerSlot(ctx, (message) => {
    // eslint-disable-next-line no-console
    console.warn(`[dsh-assistants] ${message}`);
  });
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

  // 1b. The same page as a sidebar panel. Two entry points on purpose: if the
  //     settings shell ever renames or gates its section slot, the page is still
  //     reachable from the sidebar.
  safeMount(ctx, 'sidebar.panellist', () => {
    ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: SIDEBAR_ID,
          order: 30,
          locale: NS,
          label: () => t('nav.title')
        },
        AssistantsPanelIcon
      )
    );
  });

  safeMount(ctx, 'main', () => {
    ctx.slots.inject('main', () =>
      ctx.slots.register({ name: 'main', key: SIDEBAR_ID, locale: NS }, AssistantsPage)
    );
  });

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

  // Tell the host what happened, so the journal has a line instead of silence.
  try {
    reportClient({
      ok: failed.length === 0,
      mounted,
      failed,
      // One look at what the host actually handed us: a client context without
      // `effect`/`slots` would explain exactly this kind of total failure.
      context: Object.keys(ctx ?? {})
    });
  } catch {
    // A beacon that fails must not fail the plugin.
  }
}

// No default export on purpose: the loader takes `exports.default ?? exports`, and a
// default object without `inject` made the host treat the plugin as undeclared —
// `locale` and `slots` were then refused with "without inject". `dsh-skills` exports
// named bindings only, and this file now does the same.
