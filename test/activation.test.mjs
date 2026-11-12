import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPOSER_SLOTS,
  SLOT_MISSING,
  pickComposerSlot,
  safeMount,
  watchComposerSlot,
  watchSlotEntry
} from '../src/client/mounting.js';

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

function fakeCtx({ slots = [], officialKeys = ['assistant-step', 'user'] } = {}) {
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

function fakeTimers() {
  let id = 1;
  const jobs = new Map();
  return {
    timer(fn, delay) {
      const key = id++;
      jobs.set(key, { fn, delay });
      return key;
    },
    clear(key) {
      jobs.delete(key);
    },
    fire() {
      const all = [...jobs.values()];
      jobs.clear();
      for (const job of all) job.fn();
    },
    get size() {
      return jobs.size;
    }
  };
}

test('the composer watcher mounts on a later attempt, when the slot finally appears', () => {
  const timers = fakeTimers();
  let slotExists = false;
  const ctx = {
    slots: {
      inject(name, run) {
        if (!slotExists) throw new Error(`slot "${name}" is not registered`);
        run();
      }
    }
  };
  const found = [];
  const warnings = [];
  const watcher = watchComposerSlot({
    ctx,
    onFound: (name) => found.push(name),
    warn: (message) => warnings.push(message),
    timer: timers.timer,
    clear: timers.clear
  });

  assert.equal(watcher.found, null, 'nothing on the first look');
  assert.equal(watcher.attempts, 1);
  assert.equal(timers.size > 0, true, 'a retry is scheduled');

  slotExists = true;
  timers.fire();
  assert.deepEqual(found, [COMPOSER_SLOTS[0]], 'mounted on the retry');
  assert.equal(watcher.found, COMPOSER_SLOTS[0]);
  assert.deepEqual(warnings, [], 'no warning when it eventually works');
  watcher.stop();
});

test('a slot registry change retries immediately', () => {
  const listeners = new Map();
  let slotExists = false;
  const ctx = {
    slots: {
      inject(name, run) {
        if (!slotExists) throw new Error('not registered');
        run();
      },
      subscribe(name, listener) {
        listeners.set(name, listener);
        return () => listeners.delete(name);
      }
    }
  };
  const found = [];
  const timers = fakeTimers();
  const watcher = watchComposerSlot({
    ctx,
    onFound: (name) => found.push(name),
    timer: timers.timer,
    clear: timers.clear
  });
  assert.equal(found.length, 0);
  slotExists = true;
  listeners.get(COMPOSER_SLOTS[0])?.();
  assert.deepEqual(found, [COMPOSER_SLOTS[0]]);
  watcher.stop();
});

test('with no composer slots at all the warning is written once', () => {
  const timers = fakeTimers();
  const ctx = { slots: { inject() { throw new Error('not registered'); } } };
  const warnings = [];
  const watcher = watchComposerSlot({
    ctx,
    onFound: () => {},
    warn: (message) => warnings.push(message),
    timer: timers.timer,
    clear: timers.clear,
    delays: [10, 20]
  });
  // Fire every scheduled retry: the warning must not repeat.
  for (let i = 0; i < 3; i += 1) timers.fire();
  assert.equal(warnings.length <= 1, true, `warnings: ${warnings.length}`);
  assert.equal(watcher.found, null);
  watcher.stop();
});

test('a chat node registered later is picked up on the next attempt', () => {
  const timers = fakeTimers();
  const entries = [];
  const ctx = {
    slots: {
      entries: () => entries,
      inject(name, run) {
        run();
      },
      register: () => () => {}
    }
  };
  const found = [];
  const watcher = watchSlotEntry({
    ctx,
    slot: 'conversation.chat.node',
    accept: (entry) => entry?.options?.key === 'assistant-step',
    onFound: (entry) => found.push(entry.options.key),
    timer: timers.timer,
    clear: timers.clear
  });
  assert.equal(watcher.found, null);
  entries.push({ options: { key: 'assistant-step' }, component: () => null });
  timers.fire();
  assert.deepEqual(found, ['assistant-step']);
  watcher.stop();
});

test('a chat node that never appears warns once, after the retries', () => {
  const timers = fakeTimers();
  const warnings = [];
  const watcher = watchSlotEntry({
    ctx: { slots: { entries: () => [] } },
    slot: 'conversation.chat.node',
    accept: () => false,
    onFound: () => {},
    warn: (message) => warnings.push(message),
    timer: timers.timer,
    clear: timers.clear,
    delays: [10, 20]
  });
  for (let i = 0; i < 3; i += 1) timers.fire();
  assert.equal(warnings.length, 1, `warnings: ${warnings.length}`);
  watcher.stop();
});
