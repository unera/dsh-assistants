import test from 'node:test';
import assert from 'node:assert/strict';

import { LocalEmbedder } from '../lib/embedder.mjs';

test('reset clears a failed load so an explicit retry can succeed', async () => {
  let attempts = 0;
  const embedder = new LocalEmbedder({
    model: 'test/model',
    cacheDir: '/tmp/dsh-assistants-test-cache',
    engineFactory: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('download failed');
      return { env: {}, pipeline: async () => ({ dispose() {} }) };
    }
  });
  await assert.rejects(embedder.init(), /download failed/);
  await assert.rejects(embedder.init(), /download failed/, 'the failure is cached until reset');
  embedder.reset();
  await embedder.init();
  assert.equal(attempts, 2, 'reset allowed a second load');
});

test('a hanging inference times out instead of hanging the caller', async () => {
  const embedder = new LocalEmbedder({
    model: 'test/model',
    cacheDir: '/tmp/dsh-assistants-test-cache',
    embedTimeoutMs: 50,
    engineFactory: async () => ({ env: {}, pipeline: async () => () => new Promise(() => {}) })
  });
  await assert.rejects(embedder.embedSingle('hi'), /timed out/);
});
