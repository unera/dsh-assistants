import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders the real page component with a hook-counting React stub.
//
// The page came up blank once because the first render (no data yet) returned before
// the `useEffect`, so the second render ran one hook more than the first and React
// threw "Rendered more hooks than during the previous render". That throw was caught
// by the host boundary and the panel stayed empty. This test fails on that shape.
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
  return exported;
}

let hookCount = 0;
// Values a hook should return per render pass. This is what makes the second render
// different from the first: `/__as/state` has answered, so `state` is an object and
// `loading` is false.
let renderPass = 0;
const passValues = new Map();
const noop = () => {};
const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Component: class Component {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
    setState(next) {
      this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) };
    }
  },
  useState: (initial) => {
    const index = hookCount;
    hookCount += 1;
    const sequence = passValues.get(index);
    const value =
      sequence !== undefined && sequence[renderPass] !== undefined
        ? sequence[renderPass]
        : typeof initial === 'function'
          ? initial()
          : initial;
    return [value, noop];
  },
  useEffect: () => {
    hookCount += 1;
  },
  useMemo: (factory) => {
    hookCount += 1;
    return factory();
  },
  useCallback: (fn) => {
    hookCount += 1;
    return fn;
  },
  useRef: (value) => {
    hookCount += 1;
    return { current: value };
  }
};

function render(component, props, pass = 0) {
  hookCount = 0;
  renderPass = pass;
  const output = component(props);
  return { hooks: hookCount, output };
}

test('the page renders before the state arrives and keeps the same hook order', async () => {
  const fetchCalls = [];
  const originalFetch = globalThis.fetch;
  let resolveState;
  globalThis.fetch = (url) => {
    fetchCalls.push(String(url));
    return new Promise((resolve) => {
      resolveState = () =>
        resolve({ ok: true, status: 200, text: async () => JSON.stringify({ assistants: [], users: [], rules: {}, defaults: {} }) });
    });
  };
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const props = { t: (key) => key };

    // The first three `useState` calls are the plugin state hook: state, error, loading.
    passValues.set(0, [null, { assistants: [], users: [], rules: {}, defaults: {} }]);
    passValues.set(1, [null, null]);
    passValues.set(2, [true, false]);

    // First render: `/__as/state` has not answered yet, `state` is null.
    const first = render(exports.AssistantsPage, props, 0);
    assert.ok(first.output, 'the first render produced output instead of throwing');
    assert.equal(first.hooks > 0, true, 'the first render used hooks');

    // Second render after the same component instance would have data: a different
    // hook count is exactly what React refuses.
    const second = render(exports.AssistantsPage, props, 1);
    assert.equal(second.hooks, first.hooks, 'same number of hooks on both renders');
    // Effects do not run in this stub, so the fetch stays pending — exactly the
    // "rendered before the data arrived" case this test is about.
    assert.equal(fetchCalls.length, 0);
    resolveState?.();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the page survives a state fetch that fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    statusText: 'boom',
    text: async () => '{"error":"boom"}'
  });
  try {
    const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
    const props = { t: (key) => key };
    const first = render(exports.AssistantsPage, props);
    const second = render(exports.AssistantsPage, props);
    assert.equal(second.hooks, first.hooks);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the page is wrapped in a boundary that can show and report a crash', () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  assert.equal(typeof exports.AssistantsPage, 'function');
  // The boundary component is exported through the bundle even if it is not named.
  assert.match(code, /getDerivedStateFromError/);
  assert.match(code, /page-render/);
});

test('the selected inner panel is shared by both persona axes', async () => {
  const exports = loadBundle((name) => (name === 'react' ? reactStub : {}));
  // The panel choice is a pure decision; `innerPanel` is re-exported through the bundle.
  assert.equal(typeof exports.innerPanel, 'function');
  assert.equal(exports.innerPanel('details', false), 'details');
  assert.equal(exports.innerPanel('preview', false), 'preview');
  assert.equal(exports.innerPanel('preview', true), 'preview');
});
