// Client half of @dr-co/dsh-assistants.
//
// It is a real client plugin (the shape `@dr-co/dsh-skills` uses), not a script
// injected into index.html: the package declares `dsh.client` in package.json, the
// host loads `lib/client.js` and calls `apply(ctx)`, and everything below is slot
// registrations through the public registry.
//
// Three contributions:
//   settings.section            the admin page
//   conversation.hero.options   the two pickers after host workspace/preset
//   conversation.input.*        legacy composer fallback
//   conversation.chat.node      the assistant's name and icon above a turn

import { createElement as h } from 'react';
import { AssistantsPage, PersonaScreen } from './page.js';
import { AssistantsPicker } from './composer.js';
import { PageBoundary } from './boundary.js';
import { createTurnHead, nodeKey, resolveOfficialNode } from './head.js';
import { DICTIONARIES, NS } from './locales.js';
import { mountStyle } from './styles.js';
import { safeMount as safeMountRaw, watchComposerSlot, watchSlotEntry } from './mounting.js';
import { reportClient } from './api.js';
import { EmbeddingCard, embeddingStatusText, createEmbeddingPoller, formatMegabytes, formatSeconds } from './embedding.js';
import { BankRows } from './bank-rows.js';

export {
  AssistantsPage,
  AssistantsPicker,
  PersonaScreen,
  EmbeddingCard,
  BankRows,
  embeddingStatusText,
  createEmbeddingPoller,
  formatMegabytes,
  formatSeconds
};
export { safeMount, pickComposerSlot, COMPOSER_SLOTS } from './mounting.js';
export { innerPanel } from './format.js';
export {
  CONDITION_FIELDS,
  ICONS,
  botOptions,
  buildSavePayload,
  moveItem,
  parseChatLink,
  pickerMode,
  removeItem,
  randomIcon,
  transportOptions,
  validateRuleDraft,
  visibleConditions
} from './format.js';
export { DICTIONARIES, NS };

// Client services are declared, not grabbed: without this the host refuses the
// property access itself ("cannot get property \"locale\" without inject"), and
// every contribution fails at once. Exactly the two services this file uses —
// `logger` is not a client service, and listing it made the whole list fail.
export const inject = ['slots', 'locale'];

const SETTINGS_ID = 'dsh-assistants';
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
        return ctx.locale.addLanguage({ id: 'ru', label: 'Русский', fallback: 'en' });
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

  // The page renders inside its own boundary: a crash must be visible in the panel
  // and reported to the host, not swallowed into a blank sheet.
  const Page = (props) => h(PageBoundary, { ctx }, h(AssistantsPage, props));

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
        Page
      )
    );
  });

  // 2. The pickers, in the composer row. The slot is session-scoped, so the value
  //    written here belongs to the conversation the host is showing.
  // The composer row is registered by the chat page, which may mount after this
  // plugin — on a fresh page it does. Asking once left the pickers off forever, so a
  // watcher waits for the slot, hears registry changes and retries on a backoff.
  let composerMounted = null;
  // Filled in below: `onFound` can fire synchronously, before `report` and the watcher
  // const exist, and a direct reference there is a temporal-dead-zone throw.
  const hooks = { report: null, reset: null };
  const composerWatch = watchComposerSlot({
    ctx,
    warn: (message) => {
      // eslint-disable-next-line no-console
      console.warn(`[dsh-assistants] ${message}`);
    },
    onFound: (name) => {
      const ok = safeMount(ctx, name, () => {
        ctx.slots.inject(name, () =>
          ctx.slots.register(
            { name, id: PICKERS_ID, order: 100, label: () => t('composer.hint') },
            AssistantsPicker
          )
        );
      });
      if (ok) {
        composerMounted = name;
        // Report again: the first beacon went out before the slot existed.
        hooks.report?.();
      } else {
        hooks.reset?.();
      }
    }
  });

  // 3b. Since 0.2.2 a human message is not a keyed `conversation.chat.node` any more: the
  //     bubble renders `conversation.chat.user.before` — a chain child of the user node —
  //     and never asks for the node shadowed above. Without this registration the user's
  //     name disappears on 0.2.2 while the assistant's stays, and nothing says why: the
  //     shadow mounts, the host reports it mounted, and the component is simply never
  //     called. On 0.2.1 the slot does not exist and inject never fires.
  //     A chain entry is an election, not a component list: `select(owner)` returns the
  //     value this entry claims, the first non-null one in priority order renders, and its
  //     component receives that value as `matched`. Registering a component without
  //     `select` registers nothing that can ever win — measured as "zero renders while the
  //     slot reports mounted", which is how this was found.
  //     Its absence on an older host is normal, not a failure: `inject` throws for an
  //     unknown slot name, so this one mount stays silent instead of crying in the journal.
  let userBeforeMounted = false;
  try {
    ctx.slots.inject('conversation.chat.user.before', () => {
      userBeforeMounted = true;
      mounted.push('conversation.chat.user.before');
      return ctx.slots.register(
        {
          name: 'conversation.chat.user.before',
          priority: -10,
          locale: 'chat',
          // the head draws itself, so the claim carries nothing but the intent
          select: () => ({ kind: 'user' })
        },
        createTurnHead({ official: null, kind: 'user' })
      );
    });
  } catch {
    userBeforeMounted = false;
  }

  // 3. The names above a turn: the assistant's over an answer, the virtual user's over
  //    a human message. The chat page registers these nodes when it mounts — after this
  //    plugin — so both are awaited, not probed once.
  const chatNodes = { user: null, assistant: null };
  const chatWatchers = [];
  for (const [key, kind, slotName] of [
    // `turn-process`, not `assistant-step`: the answer node declares its own children
    // (`reasoning.body`, `message.images`) and an inject face, so shadowing it without
    // re-declaring both leaves the official view without its props — the header vanished
    // and the answer lost its images. There is no chain child slot above the answer in
    // 0.2.2, so the name stays above the process line, as it was on 0.2.1.
    ['turn-process', 'assistant', 'assistant'],
    // 0.2.2 gives the human's head its own slot; the node shadow there would draw a
    // second header above the same bubble
    ...(userBeforeMounted ? [] : [['user', 'user', 'user']])
  ]) {
    chatWatchers.push(
      watchSlotEntry({
        ctx,
        slot: 'conversation.chat.node',
        accept: (entry) => nodeKey(entry) === key,
        warn: (message) => {
          // eslint-disable-next-line no-console
          console.warn(`[dsh-assistants] ${message}`);
        },
        onFound: () => {
          const ok = safeMount(ctx, `conversation.chat.node:${key}`, () => {
            const official = resolveOfficialNode(ctx, key, null);
            if (official === null) throw new Error(`official "${key}" node not found: header stays off`);
            const Head = createTurnHead({ official, kind });
            ctx.slots.inject('conversation.chat.node', () =>
              ctx.slots.register(
                { name: 'conversation.chat.node', key, priority: -10, locale: 'chat' },
                Head
              )
            );
          });
          if (ok) {
            chatNodes[slotName] = key;
            hooks.report?.();
          }
        }
      })
    );
  }

  hooks.reset = () => composerWatch.reset();
  // Tell the host what happened, so the journal has a line instead of silence.
  const report = () =>
    reportClient({
      ok: failed.length === 0,
      mounted,
      failed,
      // Whether the pickers found a home, and how hard they looked: silence here cost
      // a round when the slot simply mounted later than the plugin.
      composer: { tried: composerWatch.tried, found: composerMounted, attempts: composerWatch.attempts },
      // Which chat headers exist: the assistant one is what went missing in silence.
      chatNodes: { user: chatNodes.user, assistant: chatNodes.assistant, userBefore: userBeforeMounted },
      // One look at what the host actually handed us: a client context without
      // `effect`/`slots` would explain exactly this kind of total failure.
      context: Object.keys(ctx ?? {})
    });

  hooks.report = report;
  try {
    report();
  } catch {
    // A beacon that fails must not fail the plugin.
  }
}

// No default export on purpose: the loader takes `exports.default ?? exports`, and a
// default object without `inject` made the host treat the plugin as undeclared —
// `locale` and `slots` were then refused with "without inject". `dsh-skills` exports
// named bindings only, and this file now does the same.
