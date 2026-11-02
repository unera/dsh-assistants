import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders PersonaScreen for real — expanding the component tree with a hook stub —
// on both inner tabs, for an assistant and for a virtual user, with and without a
// chosen user. The preview tab shipped broken because nothing rendered it: the
// component referred to a variable that no longer existed and the host boundary
// swallowed the throw.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = readFileSync(join(root, 'lib/client.js'), 'utf8');

let hookSeq = [];
let hookIndex = 0;
const noop = () => {};

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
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
  useEffect: () => {
    hookIndex += 1;
  },
  useMemo: (factory) => {
    hookIndex += 1;
    return factory();
  },
  useCallback: (fn) => {
    hookIndex += 1;
    return fn;
  },
  useRef: (value) => {
    hookIndex += 1;
    return { current: value };
  }
};

function loadBundle() {
  let exported = null;
  const window = { __ModuleLoader__: { load: ({ factory }) => { exported = factory((name) => (name === 'react' ? reactStub : {})); } } };
  // eslint-disable-next-line no-new-func
  new Function('window', code)(window);
  return exported;
}

/** Walk the element tree, calling function components, so a bad reference throws. */
function findRaw(node, predicate, found = []) {
  if (node === null || node === undefined || node === false) return found;
  if (Array.isArray(node)) {
    for (const child of node) findRaw(child, predicate, found);
    return found;
  }
  if (typeof node !== 'object') return found;
  if (predicate(node)) found.push(node);
  if (node.type && typeof node.type !== 'function') findRaw(node.children, predicate, found);
  return found;
}

function expand(node, depth = 0) {
  if (node === null || node === undefined || node === false) return [];
  if (Array.isArray(node)) return node.flatMap((child) => expand(child, depth));
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (typeof node.type === 'function') {
    const savedSeq = hookSeq;
    const savedIndex = hookIndex;
    if (depth > 0) {
      hookSeq = [];
      hookIndex = 0;
    }
    const rendered = node.type(node.props);
    if (depth > 0) {
      hookSeq = savedSeq;
      hookIndex = savedIndex;
    }
    return expand(rendered, depth + 1);
  }
  if (typeof node.type === 'string') return [node.type, ...expand(node.children, depth + 1)];
  return [];
}

const assistant = { id: 'a-1', name: 'Кеша', icon: '🦜', prompt: 'Ты Кеша.' };
const user = { id: 'u-1', name: 'UNera', prompt: 'Программист.', permission: 'danger-full-access' };

function propsFor({ isUserScreen, list, memory }) {
  return {
    t: (key) => key,
    list,
    template: null,
    onChange: () => {},
    onExport: () => {},
    onImport: () => {},
    isUserScreen,
    title: isUserScreen ? 'Пользователи' : 'Ассистенты',
    saveSlot: null,
    assistants: [assistant],
    users: [user],
    memory: memory ?? {},
    onMemoryChange: () => {}
  };
}

const scenarios = [
  { name: 'assistant, details tab', seq: [0, 'details', ''], isUserScreen: false, list: [assistant] },
  { name: 'assistant, preview tab', seq: [0, 'preview', ''], isUserScreen: false, list: [assistant] },
  { name: 'assistant, preview with a user', seq: [0, 'preview', 'u-1'], isUserScreen: false, list: [assistant] },
  { name: 'assistant, memory tab, empty', seq: [0, 'memory', 'u-1'], isUserScreen: false, list: [assistant], memory: {} },
  {
    name: 'assistant, memory tab with rows',
    seq: [0, 'memory', 'u-1'],
    isUserScreen: false,
    list: [assistant],
    memory: {
      'au:a-1:u-1': [{ id: 'm1', text: 'факт о человеке', at: 1 }],
      'ua:u-1:a-1': [{ id: 'm2', text: 'как отвечать', at: 2 }]
    }
  },
  { name: 'virtual user, details', seq: [0, 'details', 'u-1', ''], isUserScreen: true, list: [user] },
  { name: 'virtual user, memory without assistant', seq: [0, 'memory', 'u-1', ''], isUserScreen: true, list: [user] },
  { name: 'virtual user, preview with assistant context', seq: [0, 'preview', 'u-1', 'a-1'], isUserScreen: true, list: [user] }
];

for (const scenario of scenarios) {
  test(`the persona screen renders: ${scenario.name}`, () => {
    const exports = loadBundle();
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, text: 'рендер', parts: [{ kind: 'assistant', length: 7 }] })
    });
    hookSeq = scenario.seq;
    hookIndex = 0;
    const nodes = expand(exports.PersonaScreen(propsFor(scenario)));
    assert.ok(nodes.length > 0, 'something was rendered');
  });
}

test('persona details keep the textarea inside its tab frame', () => {
  const exports = loadBundle();
  hookSeq = [0, 'details', 'u-1', ''];
  hookIndex = 0;
  const tree = exports.PersonaScreen(propsFor({ isUserScreen: true, list: [user] }));
  const details = findRaw(tree, (node) => node.type === 'div' && node.props?.className === 'da-details da-tabpanel');
  assert.equal(details.length, 1);
  const textareas = findRaw(details[0], (node) => node.type === 'textarea');
  assert.equal(textareas.length, 1);
  assert.equal(textareas[0].props.className, 'da-area');
  assert.equal(textareas[0].props.style, undefined, 'textarea does not carry a layout minimum');
  const userGrid = findRaw(details[0], (node) => node.type === 'div' && node.props?.className === 'da-grid da-grid--user');
  assert.equal(userGrid.length, 1);
  assert.equal(userGrid[0].children.length, 3, 'name, icon and access mode share the first row');
  const aliases = findRaw(details[0], (node) => node.type === 'input' && node.props?.title === 'persona.aliasesHint');
  assert.equal(aliases.length, 1);
  const visibleHints = findRaw(details[0], (node) => node.type === 'span' && node.props?.id === 'persona-aliases-hint');
  assert.equal(visibleHints.length, 0, 'aliases help is not in the vertical flow');
});

test('the preview tab does not drag the details panel along', () => {
  const exports = loadBundle();
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, text: 'x', parts: [] }) });
  hookSeq = [0, 'preview', ''];
  hookIndex = 0;
  const nodes = expand(exports.PersonaScreen(propsFor({ isUserScreen: false, list: [assistant] })));
  assert.equal(nodes.includes('da-details'), false, 'the details panel is absent, not hidden');
  hookSeq = [0, 'details', ''];
  hookIndex = 0;
  const details = expand(exports.PersonaScreen(propsFor({ isUserScreen: false, list: [assistant] })));
  assert.equal(details.includes('da-preview'), false, 'and the preview is absent on the other tab');
});

function exports() {
  return loadBundle((name) => (name === 'react' ? reactStub : {}));
}

test('switching the transport clears the fields that no longer apply', () => {
  // The pure rule: a rule draft for web keeps nothing but what web can answer, which is
  // what the form's change handler produces before committing.
  const draft = { assign: 'a-1', transport: 'im:telegram', bot_id: 'telegram_1', group_id: '-100', sender_id: '1' };
  const { validateRuleDraft, visibleConditions, CONDITION_FIELDS } = exports();
  const keep = new Set(visibleConditions('web'));
  const next = { ...draft, transport: 'web' };
  for (const key of CONDITION_FIELDS) {
    if (key === 'transport') continue;
    if (!keep.has(key)) next[key] = '';
  }
  const saved = validateRuleDraft(next).rule;
  assert.deepEqual(saved, { assign: 'a-1', transport: 'web' });
  assert.equal('bot_id' in saved, false, 'the telegram bot id is gone');
});

test('the memory tab bar has four entries on both screens', () => {
  const exports = loadBundle();
  const cases = [
    { isUserScreen: false, seq: [0, 'memory', 'u-1'], list: [assistant] },
    { isUserScreen: true, seq: [0, 'memory', 'u-1', ''], list: [user] }
  ];
  for (const entry of cases) {
    hookSeq = entry.seq;
    hookIndex = 0;
    const nodes = expand(exports.PersonaScreen(propsFor({ isUserScreen: entry.isUserScreen, list: entry.list })));
    for (const key of ['memory.forUser', 'memory.aboutUser', 'memory.memoryBank', 'memory.notesBank']) {
      assert.ok(nodes.includes(key), `${key} on the ${entry.isUserScreen ? 'user' : 'assistant'} screen`);
    }
  }
});

test('the outer and inner memory tab labels differ', () => {
  const exports = loadBundle();
  assert.notEqual(exports.DICTIONARIES.ru['tabs.embedding'], exports.DICTIONARIES.ru['tabs.memory']);
  assert.equal(exports.DICTIONARIES.ru['tabs.embedding'], 'Управление памятью');
  assert.equal(exports.DICTIONARIES.ru['tabs.memory'], 'Накопленная память');
});
