import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoutes } from '../lib/routes.mjs';
import { createResolver } from '../lib/resolve.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';
import * as memory from '../lib/memory.mjs';
import { memoryLog, stateWith, storeWith } from './helpers.mjs';

function harness({ state = stateWith() } = {}) {
  const { home, store, log } = storeWith(state);
  const identityStore = {
    data: new Map(),
    remember(key, record) {
      this.data.set(key, record);
    },
    get(key) {
      return this.data.get(key) ?? null;
    }
  };
  const identity = createIdentityResolver({ home, log, identityStore });
  const resolver = createResolver({ store, identity, log });
  const memoryStore = createMemoryStore({ file: `${home}/storages/dsh-assistants-memory.sqlite`, log });
  const routes = createRoutes({ store, resolver, memory, log, memoryStore });
  return { store, resolver, memoryStore, routes };
}

async function call(handler, url) {
  const request = { method: 'GET', url, async *[Symbol.asyncIterator]() {} };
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

test('memory rows list only the current user, assistant-notes only the current assistant', async () => {
  const { memoryStore, routes } = harness();
  // session-1 resolves to a-kesha × u-unera via the default rules.
  memoryStore.save({ bucket: 'mem', assistantId: 'a-kesha', userId: 'u-unera', text: 'память юнеры', ttlClass: 'long' });
  memoryStore.save({ bucket: 'mem', assistantId: 'a-kesha', userId: 'u-marish', text: 'память мариш', ttlClass: 'short' });
  memoryStore.save({ bucket: 'an', assistantId: 'a-kesha', userId: 'u-unera', text: 'заметка кеши' });
  memoryStore.save({ bucket: 'an', assistantId: 'a-ada', userId: 'u-unera', text: 'заметка ады' });

  const mem = await call(routes.handler, '/__as/memory/rows?bank=memory&session=session-1');
  assert.equal(mem.status, 200);
  assert.deepEqual(mem.json.rows.map((row) => row.text), ['память юнеры']);
  assert.equal(mem.json.rows[0].bank, 'memory');
  assert.equal(mem.json.rows[0].ttlClass, 'long');

  const notes = await call(routes.handler, '/__as/memory/rows?bank=assistant-notes&session=session-1');
  assert.equal(notes.status, 200);
  assert.deepEqual(notes.json.rows.map((row) => row.text), ['заметка кеши']);
  assert.equal(notes.json.rows[0].bank, 'assistant-notes');
  assert.equal(notes.json.rows[0].ttlClass, null);
});

test('pagination appends 25 then 5 and reports the end', async () => {
  const { memoryStore, routes } = harness();
  for (let i = 1; i <= 30; i++) {
    memoryStore.save({ bucket: 'mem', assistantId: 'a-kesha', userId: 'u-unera', text: `запись ${String(i).padStart(2, '0')}`, ttlClass: 'long' });
  }
  const first = await call(routes.handler, '/__as/memory/rows?bank=memory&session=session-1&limit=25');
  assert.equal(first.status, 200);
  assert.equal(first.json.rows.length, 25);
  assert.equal(first.json.hasMore, true);
  const lastId = first.json.rows[24].id;

  const second = await call(routes.handler, `/__as/memory/rows?bank=memory&session=session-1&limit=25&after=${lastId}`);
  assert.equal(second.json.rows.length, 5);
  assert.equal(second.json.hasMore, false);
  // Keyset, not offset: the two pages share no id.
  const ids = new Set([...first.json.rows, ...second.json.rows].map((row) => row.id));
  assert.equal(ids.size, 30);
});

test('an unknown bank is rejected and limit is clamped', async () => {
  const { memoryStore, routes } = harness();
  memoryStore.save({ bucket: 'mem', assistantId: 'a-kesha', userId: 'u-unera', text: 'одна' });
  memoryStore.save({ bucket: 'mem', assistantId: 'a-kesha', userId: 'u-unera', text: 'две' });

  const bad = await call(routes.handler, '/__as/memory/rows?bank=nope&session=session-1');
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /bank must be/);

  const clamped = await call(routes.handler, '/__as/memory/rows?bank=memory&session=session-1&limit=1');
  assert.equal(clamped.status, 200);
  assert.equal(clamped.json.rows.length, 1, 'limit clamps to at least 1');
});
