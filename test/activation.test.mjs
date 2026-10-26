import test from 'node:test';
import assert from 'node:assert/strict';

import { COMPOSER_SLOTS, SLOT_MISSING, pickComposerSlot, safeMount } from '../src/client/mounting.js';

// A host that knows only the slots it really has, and throws on anything else —
// which is what `ctx.slots.inject` does for an unknown name.
/** Client warnings go to console.warn now (logger is not a client service). */
function captureWarnings(run) {
  const warnings = [];
  const original = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    const result = run(warnings);
    return { result, warnings };
  } finally {
    console.warn = original;
  }
}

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

test('a working mount reports success, a throwing one reports the real message', () => {
  const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'] });
  const { warnings } = captureWarnings(() => {
    const ok = safeMount(ctx, 'settings.section', () => {
      ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'x' }));
    });
    assert.deepEqual(ok, { ok: true });

    const boom = safeMount(ctx, 'styles', () => {
      throw new Error('boom');
    });
    assert.equal(boom.ok, false);
    assert.equal(boom.error.kind, 'error', 'a plain exception is not a missing slot');
    assert.equal(boom.error.message, 'boom');
  });
  assert.match(warnings[0], /styles failed \(error\): boom/);
  assert.equal(ctx.registrations.length, 1, 'the working contribution is still there');
});

test('a missing slot is the one case reported as slot-missing', () => {
  const ctx = fakeCtx({ slots: ['settings.section'] });
  const missing = safeMount(ctx, 'conversation.input.left', () => {
    ctx.slots.inject('conversation.input.left', () => {});
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.kind, SLOT_MISSING);
  assert.match(missing.error.message, /not registered/);
});

test('an effect that throws is reported, not swallowed', () => {
  const ctx = fakeCtx({ slots: [] });
  ctx.effect = () => {
    throw new TypeError('effect is not a function');
  };
  const outcome = safeMount(ctx, 'dictionaries', () => {
    ctx.effect(() => {}, 'label');
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.message, 'effect is not a function');
});

test('a throwing console still leaves the plugin able to continue', () => {
  const original = console.warn;
  console.warn = () => {
    throw new Error('console is broken');
  };
  try {
    const outcome = safeMount({}, 'anything', () => {
      throw new Error('nope');
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.error.message, 'nope');
  } finally {
    console.warn = original;
  }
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
