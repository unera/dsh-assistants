import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders the embedding card with a hook-counting React stub, and exercises the
// pure pieces (summary, poller) directly. Covers the new rendering rules: fact
// lines, action-pending state, error surfacing, and always-on polling.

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

/** Concatenate only the text a real browser would show (no tag names). */
function textContent(node) {
  if (node === null || node === undefined || node === false) return '';
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node.type === 'function') return textContent(node.type(node.props));
  if (typeof node.type === 'string') return textContent(node.children);
  return '';
}

const en = {
  'tabs.embedding': 'Vector search',
  'embedding.model': 'Model',
  'embedding.cacheDir': 'Cache directory',
  'embedding.vectors': 'vectors',
  'embedding.downloading': 'downloading',
  'embedding.indexing': 'indexing',
  'embedding.ready': 'ready',
  'embedding.disabled': 'disabled',
  'embedding.disabledHint': 'disabled hint',
  'embedding.unknown': 'state unknown',
  'embedding.unknownValue': 'unknown',
  'embedding.downloaded': 'Downloaded',
  'embedding.size': 'Size on disk',
  'embedding.dimension': 'Dimension',
  'embedding.lastRun': 'Last run',
  'embedding.rows': 'rows',
  'embedding.yes': 'yes',
  'embedding.no': 'no',
  'embedding.notDownloadedHint': 'model not downloaded',
  'embedding.runningNote': 'keeps running on the server',
  'embedding.downloadStarted': 'download started',
  'embedding.reindexStarted': 'reindex started',
  'embedding.alreadyDone': 'already done',
  'embedding.alreadyRunning': 'already running',
  'embedding.download': 'Download model',
  'embedding.reindex': 'Reindex'
};
const t = (key) => en[key] ?? key;

test('the summary maps ready, not-downloaded, downloading and disabled', () => {
  const { embeddingSummary, formatMegabytes } = loadBundle();
  assert.equal(embeddingSummary(t, { enabled: true, state: 'ready', indexed: 5 }), 'ready · 5 vectors');
  assert.equal(embeddingSummary(t, { enabled: true, state: 'not-downloaded' }), 'model not downloaded');
  assert.equal(
    embeddingSummary(t, { enabled: true, state: 'downloading', lastRun: { progress: 42, progressBytes: 3 * 1048576 } }),
    'downloading 42% (3.0 MB)'
  );
  assert.equal(embeddingSummary(t, { enabled: false, state: 'disabled' }), 'disabled');
  assert.equal(embeddingSummary(t, null), 'state unknown');
  assert.equal(formatMegabytes(135392016), '129.1 MB');
});

test('the card prints facts as separate lines and hides what is missing', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, state: 'ready', downloaded: true, sizeBytes: 135392016, dimension: 384, indexed: 20, total: 20, model: 'X', cacheDir: '/c', lastRun: { kind: 'reindex', status: 'ok', rows: 20, ms: 1200, finishedAt: '2024-01-01T00:00:00Z' } }, null, null, null];
  hookIndex = 0;
  const text = textContent(EmbeddingCard({ t }));
  assert.ok(text.includes('Model: X'));
  assert.ok(text.includes('Downloaded: yes'));
  assert.ok(text.includes('Size on disk: 129.1 MB'));
  assert.ok(text.includes('Dimension: 384'));
  assert.ok(text.includes('vectors: 20 / 20'));
  assert.ok(text.includes('Last run: reindex · ok · 20 rows · 1.2 s · 2024-01-01T00:00:00Z'));

  // Not downloaded: "downloaded: no", no size line value, empty-state summary.
  hookSeq = [{ enabled: true, state: 'not-downloaded', downloaded: false, model: 'X', cacheDir: '/c', indexed: 0, total: 2 }, null, null, null];
  hookIndex = 0;
  const cold = textContent(EmbeddingCard({ t }));
  assert.ok(cold.includes('model not downloaded'));
  assert.ok(cold.includes('Downloaded: no'));
  assert.ok(cold.includes('Size on disk: —'));
});

test('a pending action disables both buttons and marks the running one', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, state: 'ready', downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1 }, 'download', null, null];
  hookIndex = 0;
  const tree = EmbeddingCard({ t });
  const buttons = findRaw(tree, (n) => n.type === 'button');
  assert.equal(buttons.length, 2);
  assert.equal(buttons.every((b) => b.props.disabled === true), true, 'both buttons disabled while a request is in flight');
  const download = buttons.find((b) => b.props.title === 'Download model');
  assert.ok(String(download.children[0]).includes('…'), 'the running button shows a suffix');
});

test('an error is surfaced in full, not swallowed', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, state: 'ready', downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1 }, null, 'download failed: 500 boom', null];
  hookIndex = 0;
  const text = textContent(EmbeddingCard({ t }));
  assert.ok(text.includes('download failed: 500 boom'));
});

test('the poller keeps polling across state changes and stops cleanly', async () => {
  const { createEmbeddingPoller } = loadBundle();
  const scheduled = [];
  let fetches = 0;
  const getStatus = async () => {
    fetches += 1;
    return { state: fetches === 1 ? 'downloading' : 'ready' };
  };
  const stop = createEmbeddingPoller({
    getStatus,
    onStatus: noop,
    onError: noop,
    setTimeoutFn: (fn) => {
      scheduled.push(fn);
      return scheduled.length;
    },
    clearTimeoutFn: noop
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetches, 1);
  scheduled.shift()();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetches, 2, 'still polls after the first fetch returned "downloading"');
  scheduled.shift()();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetches, 3, 'still polls after the state turned "ready"');
  assert.doesNotThrow(() => stop());
});

test('a download action fires and refetches status immediately', async () => {
  const { EmbeddingCard } = loadBundle();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method ?? 'GET' });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, runId: 1, state: 'downloading' }) };
  };
  try {
    hookSeq = [{ enabled: true, state: 'ready', downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1 }, null, null, null];
    hookIndex = 0;
    const tree = EmbeddingCard({ t });
    const download = findRaw(tree, (n) => n.type === 'button' && n.props?.title === 'Download model')[0];
    await download.props.onClick();
    assert.ok(calls.some((c) => c.url.includes('/download') && c.method === 'POST'), 'the download POST went out');
    assert.ok(calls.some((c) => c.url.endsWith('/memory/embedding') && c.method === 'GET'), 'status was refetched right after the action');
  } finally {
    delete globalThis.fetch;
  }
});
