import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders the compact embedding card with a hook-counting React stub, and exercises
// the pure pieces (status text, poller) directly. Covers the compaction rules: three
// value rows, the download button present only while the model is missing, the
// hover hints, and the status line carrying percent + megabytes while downloading.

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

function textContent(node) {
  if (node === null || node === undefined || node === false) return '';
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (typeof node.type === 'function') return textContent(node.type(node.props));
  if (typeof node.type === 'string') return textContent(node.children);
  return '';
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

const en = {
  'embedding.legend': 'State',
  'embedding.model': 'Model',
  'embedding.status': 'Status',
  'embedding.statusDownloaded': 'downloaded',
  'embedding.statusNotDownloaded': 'not downloaded — vector search off, keyword search still works',
  'embedding.downloading': 'downloading',
  'embedding.download': 'Download model',
  'embedding.reindex': 'Reindex',
  'embedding.vectorsLabel': 'Vectors',
  'embedding.dimension': 'Dimension',
  'embedding.lastRun': 'Last run',
  'embedding.rows': 'rows',
  'embedding.disabled': 'disabled',
  'embedding.unknownValue': 'unknown',
  'embedding.downloadStarted': 'download started',
  'embedding.reindexStarted': 'reindex started',
  'embedding.alreadyDone': 'already done',
  'embedding.alreadyRunning': 'already running',
  'embedding.summaryTitle': 'Summary',
  'embedding.bankRows': 'Rows',
  'embedding.people': 'People',
  'embedding.totals': 'Total',
  'embedding.updated': 'Updated',
  'embedding.archived': 'archived',
  'embedding.vectorized': 'vectors',
  'embedding.db': 'db',
  'embedding.users': 'users',
  'embedding.assistants': 'assistants',
  'bank.memoryTitle': 'Shared memory',
  'bank.notesTitle': "Assistant's memory",
  'bank.memoryEmpty': 'empty — rows appear when the assistant writes long-term memory',
  'bank.notesEmpty': 'empty — notes appear when the assistant writes to itself',
  'bank.next': 'Next'
};
const t = (key) => en[key] ?? key;

test('the status text covers downloaded, not downloaded and downloading', () => {
  const { embeddingStatusText } = loadBundle();
  assert.equal(embeddingStatusText(t, { enabled: true, downloaded: true }), 'downloaded');
  assert.equal(
    embeddingStatusText(t, { enabled: true, downloaded: false }),
    'not downloaded — vector search off, keyword search still works'
  );
  assert.equal(
    embeddingStatusText(t, { enabled: true, state: 'downloading', lastRun: { progress: 42, progressBytes: 3 * 1048576 } }),
    'downloading 42% (3.0 MB)'
  );
});

test('the card renders exactly three value rows', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, downloaded: true, model: 'X', cacheDir: '/c', sizeBytes: 135392016, dimension: 384, indexed: 20, total: 20 }, null, null, null];
  hookIndex = 0;
  const rows = findRaw(EmbeddingCard({ t }), (n) => n.type === 'div' && n.props?.className === 'da-embedding__row');
  assert.equal(rows.length, 3);
});

test('the download button exists only while the model is not downloaded', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, downloaded: false, model: 'X', cacheDir: '/c', indexed: 0, total: 2 }, null, null, null];
  hookIndex = 0;
  const cold = findRaw(EmbeddingCard({ t }), (n) => n.type === 'button');
  assert.equal(cold.filter((b) => b.props.title === 'Download model').length, 1, 'download button present when not downloaded');
  assert.equal(cold.filter((b) => b.props['aria-label'] === 'Reindex').length, 0, 'no reindex button before download');

  hookSeq = [{ enabled: true, downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1 }, null, null, null];
  hookIndex = 0;
  const ready = findRaw(EmbeddingCard({ t }), (n) => n.type === 'button');
  assert.equal(ready.filter((b) => b.props.title === 'Download model').length, 0, 'download button gone once downloaded');
  assert.equal(ready.filter((b) => b.props['aria-label'] === 'Reindex').length, 1, 'reindex button present once downloaded');
});

test('the model hint and the reindex hint carry the facts', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{
    enabled: true,
    downloaded: true,
    model: 'Xenova/multilingual-e5-small',
    cacheDir: '/home/.dsh/dsh-assistants/models',
    sizeBytes: 135392016,
    dimension: 384,
    indexed: 20,
    total: 20,
    lastRun: { kind: 'reindex', status: 'ok', rows: 20, ms: 1200, finishedAt: '2024-01-01T00:00:00Z' }
  }, null, null, null];
  hookIndex = 0;
  const tree = EmbeddingCard({ t });
  const rows = findRaw(tree, (n) => n.type === 'div' && n.props?.className === 'da-embedding__row');
  assert.equal(rows.length, 3);
  assert.ok(String(rows[0].props.title).includes('/home/.dsh/dsh-assistants/models'), 'model hint carries the cache dir');
  assert.ok(String(rows[0].props.title).includes('129.1 MB'), 'model hint carries the size');
  assert.ok(String(rows[0].props.title).includes('Dimension: 384'), 'model hint carries the dimension');
  const reindexButton = findRaw(tree, (n) => n.type === 'button' && n.props?.['aria-label'] === 'Reindex')[0];
  assert.ok(String(reindexButton.props.title).includes('Last run'), 'reindex hint carries last-run facts');
  assert.ok(String(reindexButton.props.title).includes('reindex, ok, 20 rows'));
});

test('the label and value strings carry a space after the colon', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, downloaded: true, model: 'Xenova/multilingual-e5-small', cacheDir: '/c', sizeBytes: 1048576, dimension: 384, indexed: 1, total: 1 }, null, null, null];
  hookIndex = 0;
  const text = textContent(EmbeddingCard({ t }));
  assert.ok(text.includes('Model: Xenova/multilingual-e5-small'), 'space after the model colon');
  assert.ok(text.includes('Status: downloaded'), 'space after the status colon');
  assert.ok(text.includes('Vectors: 1 / 1'), 'space after the vectors colon');
});

test('the reindex hint says so when there is no last run, and buttons are compact', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1, lastRun: null }, null, null, null];
  hookIndex = 0;
  const tree = EmbeddingCard({ t });
  const reindexButton = findRaw(tree, (n) => n.type === 'button' && n.props?.['aria-label'] === 'Reindex')[0];
  assert.equal(reindexButton.props.title, 'Last run', 'the hint names the fact instead of being empty');
  assert.ok(String(reindexButton.props.className).includes('da-button--compact'), 'compact class is applied');
});

test('an error is surfaced inside the fieldset', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{ enabled: true, downloaded: true, model: 'X', cacheDir: '/c', indexed: 1, total: 1 }, null, 'download failed: 500 boom', null];
  hookIndex = 0;
  assert.ok(textContent(EmbeddingCard({ t })).includes('download failed: 500 boom'));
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
  assert.equal(fetches, 2);
  scheduled.shift()();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fetches, 3);
  assert.doesNotThrow(() => stop());
});

test('a download action fires and refetches status immediately', async () => {
  const { EmbeddingCard } = loadBundle();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method ?? 'GET' });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, runId: 1 }) };
  };
  try {
    hookSeq = [{ enabled: true, downloaded: false, model: 'X', cacheDir: '/c', indexed: 0, total: 1 }, null, null, null];
    hookIndex = 0;
    const tree = EmbeddingCard({ t });
    const download = findRaw(tree, (n) => n.type === 'button' && n.props?.title === 'Download model')[0];
    await download.props.onClick();
    assert.ok(calls.some((c) => c.url.includes('/download') && c.method === 'POST'));
    assert.ok(calls.some((c) => c.url.endsWith('/memory/embedding') && c.method === 'GET'));
  } finally {
    delete globalThis.fetch;
  }
});

test('the summary shows counts, renders zero for empty banks, and lists no users', () => {
  const { EmbeddingCard } = loadBundle();
  hookSeq = [{
    enabled: true,
    downloaded: true,
    model: 'X',
    cacheDir: '/c',
    indexed: 1,
    total: 1,
    memory: {
      rows: { 'about-user': 2, 'for-this-user': 1, 'memory': 0, 'assistant-notes': 0 },
      distinctUsers: 2,
      distinctAssistants: 1,
      total: 3,
      archived: 1,
      withVector: 2,
      dbSize: 1048576,
      lastWrite: { 'about-user': '2024-01-01T00:00:00Z', 'for-this-user': null, 'memory': null, 'assistant-notes': null }
    }
  }, null, null, null];
  hookIndex = 0;
  const text = textContent(EmbeddingCard({ t }));
  assert.ok(text.includes('Rows: about-user 2 · for-this-user 1 · memory 0 · assistant-notes 0'), 'bank counts appear, empty banks show 0');
  assert.ok(text.includes('People: users 2 · assistants 1'));
  assert.ok(text.includes('Total: 3 (archived 1 · vectors 2 · db 1.0 MB)'));
  assert.ok(text.includes('Updated: about-user 2024-01-01T00:00:00Z · for-this-user unknown · memory unknown · assistant-notes unknown'));
  assert.doesNotMatch(text, /u-unera|a-kesha/, 'no individual user or assistant is listed');
});

test('the bank list renders rows, ttl, the empty line, and a next button that disappears', () => {
  const { BankRows } = loadBundle();
  hookSeq = [
    [
      { id: 2, text: 'запись два', ttlClass: 'long', createdAt: '2024-01-01T00:00:00Z' },
      { id: 1, text: 'запись один', ttlClass: 'short', createdAt: '2024-01-02T00:00:00Z' }
    ],
    1,
    true,
    false,
    null,
    true
  ];
  hookIndex = 0;
  const tree = BankRows({ t, bank: 'memory', user: 'u-1' });
  const text = textContent(tree);
  assert.ok(text.includes('запись два'));
  assert.ok(text.includes('long'));
  const buttons = findRaw(tree, (n) => n.type === 'button');
  assert.equal(buttons.length, 1, 'next button present when hasMore');
  assert.ok(text.includes('Next'));

  hookSeq = [[], null, false, false, null, true];
  hookIndex = 0;
  const empty = BankRows({ t, bank: 'memory', user: 'u-1' });
  assert.ok(textContent(empty).includes('empty — rows appear when the assistant writes long-term memory'));
  assert.equal(findRaw(empty, (n) => n.type === 'button').length, 0, 'no next button on an empty bank');

  hookSeq = [[{ id: 1, text: 'одна', ttlClass: null, createdAt: '2024-01-01T00:00:00Z' }], 1, false, false, null, true];
  hookIndex = 0;
  const done = BankRows({ t, bank: 'assistant-notes', assistant: 'a-1' });
  assert.equal(findRaw(done, (n) => n.type === 'button').length, 0, 'next button gone at the end');
});

test('an empty selection shows the explanatory line instead of an error', () => {
  const { BankRows } = loadBundle();
  hookSeq = [[], null, false, false, null, true];
  hookIndex = 0;
  const tree = BankRows({ t, bank: 'memory', user: '' });
  assert.ok(textContent(tree).includes('empty — rows appear when the assistant writes long-term memory'));
  assert.equal(findRaw(tree, (n) => n.type === 'button').length, 0);
});

test('a bank row separates meta and body, badges the ttl, and divides rows', () => {
  const { BankRows } = loadBundle();
  hookSeq = [
    [
      { id: 2, text: 'запись два', ttlClass: 'long', createdAt: '2024-01-01T00:00:00Z' },
      { id: 1, text: 'запись один', ttlClass: null, createdAt: '2024-01-02T00:00:00Z' }
    ],
    1,
    false,
    false,
    null,
    true
  ];
  hookIndex = 0;
  const tree = BankRows({ t, bank: 'memory', user: 'u-1' });

  const rows = findRaw(tree, (n) => n.type === 'div' && n.props?.className === 'da-bank-row');
  assert.equal(rows.length, 2);
  const metas = findRaw(tree, (n) => n.type === 'div' && n.props?.className === 'da-bank-row__meta');
  const bodies = findRaw(tree, (n) => n.type === 'div' && n.props?.className === 'da-bank-row__body');
  assert.equal(metas.length, 2, 'meta is its own block per row');
  assert.equal(bodies.length, 2, 'body is its own block per row');
  assert.notEqual(metas[0].props.className, bodies[0].props.className, 'body class differs from meta class');

  const ttls = findRaw(tree, (n) => n.type === 'span' && n.props?.className === 'da-bank-row__ttl');
  assert.equal(ttls.length, 1, 'ttl is its own badge only where present');
  assert.equal(ttls[0].children[0], 'long');
  const times = findRaw(tree, (n) => n.type === 'span' && n.props?.className === 'da-bank-row__time');
  assert.equal(times.length, 2, 'the timestamp is its own element');
  assert.notEqual(times[0].props.className, ttls[0].props.className, 'time and ttl are separate elements');

  // The divider is CSS: a rule between rows, none after the last.
  assert.ok(code.includes('border-bottom: 1px solid rgba(127,127,127,.2)'), 'a divider rule exists between rows');
  assert.ok(code.includes('.da-bank-row:last-of-type') && code.includes('border-bottom: 0'), 'no divider after the last row');
});
