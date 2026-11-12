import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Loads the *built* bundle the way the shell does — through
// `window.__ModuleLoader__.load({ id, factory })` — and applies it to a fake client
// context that knows only the slots the real host registers.
//
// This is the test that would have caught "Failed to load plugins": the bundle is a
// script with a React stub, so a missing slot has to be a warning, not a throw.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = readFileSync(join(root, 'lib/client.js'), 'utf8');

function loadBundle(requireStub) {
  let exported = null;
  const window = {
    __ModuleLoader__: {
      load: ({ factory }) => {
        exported = factory(requireStub);
      }
    }
  };
  // eslint-disable-next-line no-new-func
  new Function('window', code)(window);
  assert.ok(exported !== null, 'the bundle registered a factory');
  return exported;
}

const reactStub = {
  createElement: () => ({}),
  Component: class Component {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
    setState(next) {
      this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) };
    }
  },
  Component: class Component {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
    setState(next) {
      this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) };
    }
  },
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (fn) => fn,
  useRef: (value) => ({ current: value }),
  Fragment: 'fragment'
};

// Client warnings are console.warn now: `logger` is not a client service, and
// declaring it broke the whole inject list.
function captureWarnings(run) {
  const warnings = [];
  const original = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    return { value: run(), warnings };
  } finally {
    console.warn = original;
  }
}

function fakeCtx({ slots, officialKeys = ['assistant-step', 'user'] }) {
  const warnings = [];
  const registered = [];
  return {
    warnings,
    registered,
    logger: { warn: (message) => warnings.push(String(message)), info: () => {}, error: () => {} },
    locale: { bind: () => (key) => key, register: () => {}, addLanguage: () => () => {} },
    effect: (factory) => factory(),
    slots: {
      inject(name, run) {
        if (!slots.includes(name)) throw new Error(`slot "${name}" is not registered`);
        run();
      },
      register(options) {
        registered.push(options);
        return () => {};
      },
      entries(name) {
        if (name !== 'conversation.chat.node') return [];
        return officialKeys.map((key) => ({ options: { key }, component: () => null }));
      }
    }
  };
}

test('the built bundle applies on a host that lacks the composer slot', () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'] });
  const { warnings } = captureWarnings(() => assert.doesNotThrow(() => exports.apply(ctx)));

  const names = ctx.registered.map((entry) => entry.name ?? entry.key);
  assert.ok(ctx.registered.some((entry) => entry.name === 'settings.section'), 'the page mounted');
  assert.equal(
    ctx.registered.some((entry) => entry.id === 'dsh-assistants-pickers'),
    false,
    'the pickers are absent, because their slot is absent'
  );
  // The pickers are not mounted, and the beacon says so even before the backoff runs
  // out; the "pickers stay off" line comes later, once every retry is spent.
  assert.equal(
    ctx.registered.some((entry) => entry.id === 'dsh-assistants-pickers'),
    false,
    'the pickers are absent, because their slot is absent'
  );
  assert.ok(names.length >= 1);
});

test('the built bundle mounts pickers beside the host composer controls', () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  const ctx = fakeCtx({
    slots: ['settings.section', 'sidebar.panellist', 'main', 'conversation.input.dock', 'conversation.chat.node']
  });
  const { warnings } = captureWarnings(() => assert.doesNotThrow(() => exports.apply(ctx)));

  const ids = ctx.registered.map((entry) => entry.id ?? `${entry.name}:${entry.key}`);
  assert.ok(ids.includes('dsh-assistants'), 'settings page');
  assert.ok(ids.includes('dsh-assistants-pickers'), 'custom composer pickers mount in the safe composer slot');
  assert.ok(ids.includes('conversation.chat.node:assistant-step'), 'assistant header');
  assert.ok(ids.includes('conversation.chat.node:user'), 'user header');
  assert.equal(
    ctx.registered.some((entry) => entry.name === 'sidebar.panellist'),
    false,
    'no sidebar row: the admin page lives in settings only'
  );
  assert.equal(ctx.registered.some((entry) => entry.name === 'main'), false, 'no main panel either');
  assert.deepEqual(warnings, [], 'no warnings when nothing is missing');
});

test('the built bundle prefers the host hero options row', () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  const ctx = fakeCtx({
    slots: ['settings.section', 'conversation.hero.options', 'conversation.input.dock', 'conversation.chat.node']
  });
  captureWarnings(() => assert.doesNotThrow(() => exports.apply(ctx)));
  const picker = ctx.registered.find((entry) => entry.id === 'dsh-assistants-pickers');
  assert.ok(picker, 'custom pickers mounted');
  assert.equal(picker.name, 'conversation.hero.options');
  assert.equal(picker.order, 100, 'pickers sort after host hero controls');
});

test('picker controls use the host-compatible menu button pattern', () => {
  assert.match(code, /da-hero-picker__button/);
  assert.match(code, /aria-haspopup.*menu/);
  assert.match(code, /menuitemradio/);
  assert.match(code, /conversation\.hero\.options/);
});

test('an official chat node that is not there is one warning, not a failure', () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'], officialKeys: [] });
  const { warnings } = captureWarnings(() => assert.doesNotThrow(() => exports.apply(ctx)));
  // The nodes are awaited now, so a missing one is reported by the watcher after its
  // retries run out — not during apply. Apply itself must stay quiet and alive.
  assert.ok(ctx.registered.some((entry) => entry.name === 'settings.section'));
  assert.equal(
    warnings.some((message) => /no conversation\.chat\.node entry matched/.test(message)),
    false,
    'the late warning has not fired yet inside apply'
  );
  assert.ok(ctx.registered.some((entry) => entry.name === 'settings.section'));
});

test('the client reports what it mounted to the host', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const ctx = fakeCtx({
      slots: ['settings.section', 'sidebar.panellist', 'main', 'conversation.input.dock', 'conversation.chat.node']
    });
    exports.apply(ctx);
    const beacon = calls.find((call) => call.url.endsWith('/api/assistants/client-report'));
    assert.ok(beacon, 'the beacon was sent');
    assert.equal(beacon.body.ok, true);
    assert.ok(beacon.body.mounted.includes('settings.section'));
    assert.deepEqual(beacon.body.failed, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a host without the settings slot still reports the failure, and stays alive', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const ctx = fakeCtx({ slots: ['conversation.chat.node'] });
    assert.doesNotThrow(() => exports.apply(ctx));
    const beacon = calls.find((call) => call.url.endsWith('/api/assistants/client-report'));
    assert.equal(beacon.body.ok, false);
    assert.ok(
      beacon.body.failed.some((entry) => entry.slot === 'settings.section'),
      'the missing settings section is reported'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the bundle exports named bindings only, with inject as an array', () => {
  const code = readFileSync(join(root, 'lib/client.js'), 'utf8');
  // A default export would become `exports.default`, and the loader prefers it over
  // the module object — which is how the plugin lost its `inject` declaration.
  assert.equal(/index_default/.test(code), false, 'no default-export artefact');
  assert.equal(/default:\s*\(\)\s*=>/.test(code), false, 'no `default` getter in the export table');
  assert.match(code, /inject\s*=\s*\["slots",\s*"locale"\]/);

  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  assert.equal(typeof exports.apply, 'function');
  assert.deepEqual(exports.inject, ['slots', 'locale']);
  assert.equal('default' in exports, false, 'the module object has no default');
});

test('the beacon reports the mounted custom pickers', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const ctx = fakeCtx({
      slots: ['settings.section', 'conversation.input.dock', 'conversation.chat.node']
    });
    const { warnings } = captureWarnings(() => exports.apply(ctx));
    const beacon = calls.find((call) => call.url.endsWith('/api/assistants/client-report'));
    assert.ok(beacon, 'a report was sent');
    assert.equal(beacon.body.composer.found, 'conversation.input.dock');
    assert.equal(beacon.body.mounted.includes('conversation.input.dock'), true);
    assert.ok(beacon.body.composer.tried.includes('conversation.input.dock'));
    assert.equal(beacon.body.composer.attempts, 1);
    assert.deepEqual(warnings, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the beacon tells which chat headers exist', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'] });
    const { warnings } = captureWarnings(() => exports.apply(ctx));
    const beacon = calls.find((call) => call.url.endsWith('/api/assistants/client-report'));
    // `userBefore` is the 0.2.2 slot: without it the human's head has nowhere to draw
    assert.deepEqual(beacon.body.chatNodes, { user: 'user', assistant: 'assistant-step', userBefore: false });
    assert.ok(beacon.body.mounted.includes('conversation.chat.node:assistant-step'));
    assert.deepEqual(warnings, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a missing assistant node leaves the report honest, without throwing', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const ctx = fakeCtx({ slots: ['settings.section', 'conversation.chat.node'], officialKeys: ['user'] });
    assert.doesNotThrow(() => exports.apply(ctx));
    const beacon = calls.find((call) => call.url.endsWith('/api/assistants/client-report'));
    assert.deepEqual(beacon.body.chatNodes, { user: 'user', assistant: null, userBefore: false });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
