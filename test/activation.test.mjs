import test from 'node:test';
import assert from 'node:assert/strict';

import { COMPOSER_SLOTS, pickComposerSlot, safeMount } from '../src/client/mounting.js';

// A host that knows only the slots it really has, and throws on anything else —
// which is what `ctx.slots.inject` does for an unknown name.
function fakeCtx({ slots = [], officialKeys = ['turn-process', 'user'] } = {}) {
  const warnings = [];
  const registrations = [];
  return {
    warnings,
    registrations,
    logger: { warn: (message) => warnings.push(String(message)), info: () => {}, error: () => {} },
    locale: {
      bind: () => (key) => key,
      register: () => {},
      addLanguage: () => () => {}
    },
    effect: (factory) => factory(),
    slots: {
      inject(name, run) {
        if (!slots.includes(name)) throw new Error(`slot "${name}" is not registered`);
        run();
      },
      register(options) {
        registrations.push(options);
        return () => {};
      },
      entries(name) {
        if (name !== 'conversation.chat.node') return [];
        return officialKeys.map((key) => ({ options: { key }, component: () => null }));
      }
    }
  };
}

test('one missing slot does not stop the others from mounting', () => {
  const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'] });
  const mounted = safeMount(ctx, 'settings.section', () => {
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'x' }));
  });
  assert.equal(mounted, true);

  const missing = safeMount(ctx, 'conversation.input.left', () => {
    ctx.slots.inject('conversation.input.left', () => {});
  });
  assert.equal(missing, false);
  assert.equal(ctx.warnings.length, 1);
  assert.match(ctx.warnings[0], /conversation\.input\.left not mounted/);
  assert.equal(ctx.registrations.length, 1, 'the working contribution is still there');
});

test('a throwing logger still leaves the plugin able to continue', () => {
  const ctx = { logger: { warn() { throw new Error('logger is broken'); } } };
  const mounted = safeMount(ctx, 'anything', () => {
    throw new Error('nope');
  });
  assert.equal(mounted, false);
});

test('the composer probe takes the first slot this host actually has', () => {
  const none = fakeCtx({ slots: [] });
  const warnings = [];
  assert.equal(pickComposerSlot(none, (message) => warnings.push(message)), null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /pickers stay off/);

  const withDock = fakeCtx({ slots: [COMPOSER_SLOTS[0]] });
  assert.equal(pickComposerSlot(withDock), COMPOSER_SLOTS[0]);

  // Only the third candidate exists: the probe must walk the list, not give up.
  const third = fakeCtx({ slots: [COMPOSER_SLOTS[2]] });
  assert.equal(pickComposerSlot(third), COMPOSER_SLOTS[2]);
});

test('the probe never registers anything itself', () => {
  const ctx = fakeCtx({ slots: [COMPOSER_SLOTS[0]] });
  pickComposerSlot(ctx);
  assert.deepEqual(ctx.registrations, []);
});
