import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders the embedding card with a hook-counting React stub, exactly like
// panels.test.mjs, and checks the pure state→label mapping for the three states the
// card must show: "not downloaded", "downloading NN%", "ready, N vectors".

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = readFileSync(join(root, 'lib/client.js'), 'utf8');

let hookSeq = [];
let hookIndex = 0;
const noop = () => {};

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Component: class Component {},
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
  const window = {
    __ModuleLoader__: {
      load: ({ factory }) => {
        exported = factory((name) => (name === 'react' ? reactStub : {}));
      }
    }
  };
  // eslint-disable-next-line no-new-func
  new Function('window', code)(window);
  return exported;
}

function expand(node) {
  if (node === null || node === undefined || node === false) return [];
  if (Array.isArray(node)) return node.flatMap((child) => expand(child));
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (typeof node.type === 'function') return expand(node.type(node.props));
  if (typeof node.type === 'string') return [node.type, ...expand(node.children)];
  return [];
}

const en = {
  'tabs.embedding': 'Vector search',
  'embedding.model': 'Model',
  'embedding.cacheDir': 'Cache directory',
  'embedding.vectors': 'vectors',
  'embedding.notDownloaded': 'not downloaded',
  'embedding.downloading': 'downloading',
  'embedding.indexing': 'indexing',
  'embedding.ready': 'ready',
  'embedding.disabled': 'disabled',
  'embedding.unknown': 'state unknown',
  'embedding.download': 'Download model',
  'embedding.reindex': 'Reindex'
};
const t = (key) => en[key] ?? key;

test('the embedding label maps the three card states', () => {
  const { embeddingLabel } = loadBundle();
  assert.equal(embeddingLabel(t, { enabled: true, state: 'not-downloaded' }), 'not downloaded');
  assert.equal(embeddingLabel(t, { enabled: true, state: 'downloading', lastRun: { progress: 42 } }), 'downloading 42%');
  assert.equal(embeddingLabel(t, { enabled: true, state: 'ready', indexed: 5 }), 'ready · 5 vectors');
  assert.equal(embeddingLabel(t, { enabled: false, state: 'disabled' }), 'disabled');
});

test('the embedding card renders not-downloaded, downloading and ready', () => {
  const { EmbeddingCard } = loadBundle();
  const states = [
    [{ enabled: true, state: 'not-downloaded', model: 'X', cacheDir: '/cache', downloaded: false, indexed: 0, total: 2 }, 'not downloaded'],
    [{ enabled: true, state: 'downloading', model: 'X', cacheDir: '/cache', downloaded: false, indexed: 0, total: 2, lastRun: { progress: 42 } }, 'downloading 42%'],
    [{ enabled: true, state: 'ready', model: 'X', cacheDir: '/cache', downloaded: true, indexed: 5, total: 5 }, 'ready · 5 vectors']
  ];
  for (const [status, expected] of states) {
    hookSeq = [status, null, null, 0];
    hookIndex = 0;
    const text = expand(EmbeddingCard({ t })).join(' ');
    assert.ok(text.includes(expected), `renders "${expected}"`);
  }
});
