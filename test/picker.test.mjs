// The composer pickers, rendered from the real bundle with a hook stub.
//
// Why it exists: what a person sees on a fresh "новая сессия" is two labels. The rules
// answer is right on the host (see routes.test), so a picker that shows "нет" while the
// host resolved a user is a client-side regression no server test can see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = readFileSync(join(root, 'lib/client.js'), 'utf8');

let hookSeq = [];
let hookIndex = 0;
const noop = () => {};

const reactStub = {
  // React puts children into props.children, and the composer reads exactly that
  // (`option.props.children`); a stub that keeps them apart makes every label undefined
  // and turns a healthy picker into a "нет" screen.
  createElement: (type, props, ...children) => ({
    type,
    props: {
      ...(props ?? {}),
      ...(children.length === 0 ? {} : { children: children.length === 1 ? children[0] : children })
    },
    children
  }),
  Component: class {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
    setState(next) {
      this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) };
    }
  },
  useState: (initial) => {
    const value = hookSeq.length > hookIndex ? hookSeq[hookIndex] : typeof initial === 'function' ? initial() : initial;
    hookIndex += 1;
    return [value, noop];
  },
  useEffect: () => { hookIndex += 1; },
  useMemo: (factory) => { hookIndex += 1; return factory(); },
  useCallback: (fn) => { hookIndex += 1; return fn; },
  useRef: (value) => { hookIndex += 1; return { current: value }; }
};

function loadBundle() {
  let exported = null;
  const window = { __ModuleLoader__: { load: ({ factory }) => { exported = factory((name) => (name === 'react' ? reactStub : {})); } } };
  // eslint-disable-next-line no-new-func
  new Function('window', code)(window);
  return exported;
}

/** Every rendered element matching `predicate`, function components expanded. */
function collect(node, predicate, found = []) {
  if (node === null || node === undefined || node === false) return found;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, predicate, found);
    return found;
  }
  if (typeof node === 'string' || typeof node === 'number') return found;
  if (typeof node !== 'object') return found;
  if (predicate(node)) found.push(node);
  if (typeof node.type === 'function') return collect(node.type(node.props), predicate, found);
  return collect(node.children, predicate, found);
}

const state = {
  assistants: [{ id: 'a-d85lp1', name: 'Кеша', icon: '🦜' }, { id: 'a-bq743v', name: 'Ада', icon: '🌿' }],
  users: [{ id: 'u-pg6buw', name: 'UNera' }, { id: 'u-diip2d', name: 'Marish' }],
  defaults: { assistant: null, user: null },
  sessions: {},
  models: { policy: 'inherit', advanced: {}, simple: {} }
};

/**
 * Render the pickers with the state and the resolve answer the host would give.
 *
 * The hook stub feeds values positionally: the `usePluginState` result, `busy`, `error`,
 * `started`, then `preset` — the order the component calls them.
 *
 * @param {object} options
 * @param {object} [options.session] the plugin state the host returns
 * @param {object} [options.preset] the pair `/api/assistants/resolve` answered
 * @param {string} [options.sessionId] the id the host passed into the slot
 * @returns {string[]} the two picker labels
 */
function pickerLabels({ session = state, preset = { assistant: null, user: null, source: null }, sessionId = 'session-new' }) {
  const exports = loadBundle();
  // Slots, in the order the bundle asks for them:
  //   usePluginState: state, error, loading, useCallback, useEffect, useMemo
  //   then the component's own: busy, error, started, preset
  hookSeq = [
    session, // state — the value useMemo hands back as `state`
    null, // error
    false, // loading
    noop, // useCallback(reload)
    undefined, // useEffect
    undefined, // useMemo
    false, // busy
    null, // error
    { hasMessages: false, unknown: false }, // started
    preset // preset
  ];
  hookIndex = 0;
  const tree = exports.AssistantsPicker({ t: (key) => key, sessionId });
  hookSeq = [];
  return collect(tree, (node) => node.props?.className === 'da-hero-picker__label').map((node) => node.children[0]);
}

test('a fresh session shows the pair the rules resolved', () => {
  // What the host answers for transport=web: rule #1 for the assistant, rule #4 for the
  // user (the live store has rules.users: transport=web → UNera).
  assert.deepEqual(
    pickerLabels({ preset: { assistant: 'a-d85lp1', user: 'u-pg6buw', source: 'rules' } }),
    // `personaLabel` puts the icon in front, which is exactly what the button shows.
    ['🦜 Кеша', 'UNera']
  );
});

test('an explicit "нет" in the binding is shown as such, not filled from the rules', () => {
  assert.deepEqual(
    pickerLabels({
      session: { ...state, sessions: { 'session-none': { assistant: 'a-d85lp1', noneUser: true, source: 'picker' } } },
      preset: { assistant: 'a-d85lp1', user: null, source: 'picker' },
      sessionId: 'session-none'
    }),
    ['🦜 Кеша', 'composer.none']
  );
});

test('a binding with an assistant but no user still shows the resolved user', () => {
  // The failure this pins: the picker showed "нет" for a session whose user came from
  // the rules, simply because the stored row carried only the assistant.
  assert.deepEqual(
    pickerLabels({
      session: { ...state, sessions: { 'session-half': { assistant: 'a-d85lp1', source: 'picker' } } },
      preset: { assistant: 'a-d85lp1', user: 'u-pg6buw', source: 'rules' },
      sessionId: 'session-half'
    }),
    ['🦜 Кеша', 'UNera']
  );
});

test('with no resolve answer at all the picker says "нет" instead of inventing a pair', () => {
  assert.deepEqual(pickerLabels({}), ['composer.none', 'composer.none']);
});
