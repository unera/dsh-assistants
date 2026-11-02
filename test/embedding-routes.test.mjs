import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createRoutes } from '../lib/routes.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-embed-'));
}

/** Minimal IncomingMessage/ServerResponse pair, mirroring routes.test.mjs. */
async function call(handler, method, url, body = null) {
  const chunks = body === null ? [] : [Buffer.from(JSON.stringify(body))];
  const request = {
    method,
    url,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    }
  };
  const captured = { status: 0, body: '' };
  const response = {
    writeHead(status) {
      captured.status = status;
    },
    end(text) {
      captured.body = text;
    }
  };
  await handler(request, response);
  return { ...captured, json: JSON.parse(captured.body) };
}

const noLog = { info() {}, warn() {}, debug() {}, error() {} };

function harness({ cacheDir = null, embedder = null, model = 'test/local', memoryFile = null } = {}) {
  const dir = tempDir();
  const cache = cacheDir ?? path.join(dir, 'models');
  const memoryStore = createMemoryStore({ file: memoryFile ?? path.join(dir, 'memory.sqlite'), embedder });
  const routes = createRoutes({
    store: {
      state: { assistants: [], users: [], rules: { assistants: [], users: [] }, defaults: {}, sessions: {}, memory: {} },
      problems: [],
      file: '',
      template: () => null
    },
    resolver: { forSession: () => null },
    memory: {},
    log: noLog,
    memoryStore,
    embedder,
    embedModel: model,
    embedCacheDir: cache
  });
  return { routes, memoryStore, cache, dir };
}

function gate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test('the status route reports not-downloaded then ready, and never loads the model', async () => {
  const initCalls = { n: 0 };
  const embedder = {
    modelKey: 'test/local',
    onProgress: null,
    async init() {
      initCalls.n += 1;
    },
    async embedSingle() {
      return null;
    }
  };
  const { routes, cache } = harness({ embedder });

  const cold = await call(routes.handler, 'GET', '/__as/memory/embedding');
  assert.equal(cold.status, 200);
  assert.equal(cold.json.ok, true);
  assert.equal(cold.json.enabled, true);
  assert.equal(cold.json.state, 'not-downloaded');
  assert.equal(cold.json.downloaded, false);
  assert.equal(initCalls.n, 0, 'the status route never instantiates the embedder');

  // Simulate a downloaded model: the essential files exist somewhere under the cache.
  const modelDir = path.join(cache, 'Xenova', 'multilingual-e5-small');
  fs.mkdirSync(path.join(modelDir, 'onnx'), { recursive: true });
  fs.writeFileSync(path.join(modelDir, 'config.json'), '{}');
  fs.writeFileSync(path.join(modelDir, 'tokenizer.json'), '{}');
  fs.writeFileSync(path.join(modelDir, 'onnx', 'model_quantized.onnx'), Buffer.alloc(2048));

  const ready = await call(routes.handler, 'GET', '/__as/memory/embedding');
  assert.equal(ready.json.state, 'ready');
  assert.equal(ready.json.downloaded, true);
  assert.ok(ready.json.sizeBytes >= 2048);
  assert.equal(initCalls.n, 0, 'still no model load on the status path');
});

test('the status route reports disabled when there is no embedder', async () => {
  const { routes } = harness({ embedder: null, model: null });
  const answer = await call(routes.handler, 'GET', '/__as/memory/embedding');
  assert.equal(answer.json.enabled, false);
  assert.equal(answer.json.state, 'disabled');
});

test('download returns a run id and a second call reports already-running', async () => {
  const pending = gate();
  const embedder = {
    modelKey: 'test/local',
    onProgress: null,
    async init() {
      return pending.promise;
    }
  };
  const { routes } = harness({ embedder });

  const first = await call(routes.handler, 'POST', '/__as/memory/embedding/download');
  assert.equal(first.status, 202);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.alreadyRunning, false);
  assert.ok(first.json.runId > 0);

  const second = await call(routes.handler, 'POST', '/__as/memory/embedding/download');
  assert.equal(second.status, 202);
  assert.equal(second.json.alreadyRunning, true);
  assert.equal(second.json.runId, first.json.runId);

  pending.release();
});

test('reindex returns a run id and a second call reports already-running', async () => {
  const pending = gate();
  const embedder = {
    modelKey: 'test/local',
    onProgress: null,
    async embedSingle() {
      return pending.promise;
    }
  };
  const { routes } = harness({ embedder });

  const first = await call(routes.handler, 'POST', '/__as/memory/embedding/reindex', { batch: 25 });
  assert.equal(first.status, 202);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.alreadyRunning, false);
  assert.ok(first.json.runId > 0);

  const second = await call(routes.handler, 'POST', '/__as/memory/embedding/reindex', {});
  assert.equal(second.status, 202);
  assert.equal(second.json.alreadyRunning, true);
  assert.equal(second.json.runId, first.json.runId);

  pending.release();
});

test('reindex is idempotent once the backfill has completed', async () => {
  const vectors = { probe: [1, 0, 0, 0], 'старая запись': [1, 0, 0, 0] };
  const embedder = {
    modelKey: 'test/local',
    onProgress: null,
    async embedSingle(text) {
      const v = vectors[String(text)];
      return v === undefined ? null : Float32Array.from(v);
    }
  };
  const dir = tempDir();
  const seed = createMemoryStore({ file: path.join(dir, 'memory.sqlite') });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'старая запись' });
  seed.close();

  const { routes, memoryStore } = harness({
    cacheDir: path.join(dir, 'models'),
    memoryFile: path.join(dir, 'memory.sqlite'),
    embedder
  });
  const first = await call(routes.handler, 'POST', '/__as/memory/embedding/reindex', {});
  assert.equal(first.status, 202);

  // Wait for the background backfill to finish.
  for (let i = 0; i < 100; i++) {
    const run = memoryStore.lastVectorRun();
    if (run !== null && run.status !== 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(memoryStore.vectorInfo().indexed, 1);

  // An explicit reindex ignores the backfill marker and runs again.
  const second = await call(routes.handler, 'POST', '/__as/memory/embedding/reindex', {});
  assert.equal(second.status, 202);
  assert.equal(second.json.alreadyRunning, false);
  assert.ok(second.json.runId > 0, 'an explicit reindex always starts a run');
  for (let i = 0; i < 100; i++) {
    const run = memoryStore.lastVectorRun();
    if (run !== null && run.status !== 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(memoryStore.vectorInfo().indexed, 1, 'the second reindex indexes nothing new');
});
