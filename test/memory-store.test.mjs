import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createMemoryStore, NO_USER } from '../lib/memory-store.mjs';

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-memory-'));
  return path.join(dir, 'memory.sqlite');
}

test('the schema is created idempotently, twice in a row without errors', () => {
  const file = tempDb();
  assert.doesNotThrow(() => createMemoryStore({ file }).close());
  assert.doesNotThrow(() => createMemoryStore({ file }).close());
});

test('au dedups by user across assistants, ua dedups only per pair', () => {
  const store = createMemoryStore({ file: tempDb() });

  const auFirst = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'общий факт' });
  const auSecond = store.save({ bucket: 'au', assistantId: 'a-2', userId: 'u-1', text: 'общий факт' });
  assert.equal(auFirst.ok, true);
  assert.equal(auSecond.ok, true);
  assert.equal(auSecond.deduped, true, 'a different assistant writing the same fact reuses the row');
  assert.equal(auSecond.id, auFirst.id);
  assert.equal(store.list({ userId: 'u-1', bucket: 'au' }).length, 1);

  const ua1 = store.save({ bucket: 'ua', assistantId: 'a-1', userId: 'u-1', text: 'коротко' });
  const ua2 = store.save({ bucket: 'ua', assistantId: 'a-1', userId: 'u-2', text: 'коротко' });
  const ua3 = store.save({ bucket: 'ua', assistantId: 'a-2', userId: 'u-1', text: 'коротко' });
  assert.notEqual(ua2.id, ua1.id, 'the same text for another user is a different pair');
  assert.notEqual(ua3.id, ua1.id, 'the same text for another assistant is a different pair');
  assert.equal(store.list({ userId: 'u-1', assistantId: 'a-1', bucket: 'ua' }).length, 1);

  store.close();
});

test('a user sees only their own rows and never the u-nouser bucket', () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-a', text: 'факт А' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-b', text: 'факт Б' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'бесхозный факт' });

  assert.deepEqual(store.list({ userId: 'u-a' }).map((row) => row.body), ['факт А']);
  assert.deepEqual(store.search('факт', { userId: 'u-a' }).map((row) => row.body), ['факт А']);

  store.close();
});

test('update is delete+insert: one row, the old FTS term is gone, the new one is found', () => {
  const store = createMemoryStore({ file: tempDb() });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'старый термин' });

  const updated = store.update(id, 'новый термин', { userId: 'u-1' });
  assert.equal(updated.ok, true);
  assert.equal(updated.id, id);
  assert.equal(store.list({ userId: 'u-1', bucket: 'au' }).length, 1, 'still exactly one row');

  assert.deepEqual(store.search('старый', { userId: 'u-1' }), [], 'the old term left the FTS index');
  const found = store.search('новый', { userId: 'u-1' });
  assert.equal(found.length, 1);
  assert.equal(found[0].id, id);

  store.close();
});

test('unknown ids in update, forget and move are explicit errors, not silent no-ops', () => {
  const store = createMemoryStore({ file: tempDb() });
  assert.match(store.update(999, 'x', { userId: 'u-1' }).error, /unknown id/);
  assert.match(store.forget(999, { userId: 'u-1' }).error, /unknown id/);
  assert.match(store.move([999], { toUserId: 'u-1' }).error, /unknown id/);
  store.close();
});

test('move lifts rows out of u-nouser and merges hash duplicates', () => {
  let t = Date.parse('2024-01-01T00:00:00Z');
  const store = createMemoryStore({ file: tempDb(), now: () => new Date(t).toISOString() });

  // Same text already exists for the target user, but was written later.
  const orphan = store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'переносимый факт' });
  t += 1000;
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'переносимый факт' });

  const merged = store.move([orphan.id], { toUserId: 'u-1' });
  assert.equal(merged.ok, true);
  assert.equal(merged.merged, 1);
  assert.equal(merged.moved, 0);
  const rows = store.list({ userId: 'u-1', bucket: 'au' });
  assert.equal(rows.length, 1, 'the two rows collapsed into one');
  assert.equal(rows[0].createdAt, new Date(Date.parse('2024-01-01T00:00:00Z')).toISOString(), 'the earlier created_at wins');

  // No conflict: the row just changes owner.
  const orphan2 = store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'другой факт' });
  const moved = store.move([orphan2.id], { toUserId: 'u-1' });
  assert.equal(moved.ok, true);
  assert.equal(moved.moved, 1);
  assert.ok(store.list({ userId: 'u-1', bucket: 'au' }).some((row) => row.body === 'другой факт'));

  store.close();
});

test('a Russian query matches through FTS and bm25 weights the title above the body', () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'какая-то заметка', title: 'память' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'заметка\nздесь слово память в теле' });

  const rows = store.search('память', { userId: 'u-1' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'память', 'the title match ranks above the body match');

  store.close();
});

test('a substring FTS cannot match falls back to LIKE with the same predicate', () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'любит короткие ответы' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-other', text: 'любит длинные письма' });

  // "люби" is a prefix of the token "любит", which FTS5 cannot match as a phrase.
  const rows = store.search('люби', { userId: 'u-1' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, 'любит короткие ответы');

  store.close();
});

test('forget archives a row: it leaves the list but stays in the store', () => {
  const store = createMemoryStore({ file: tempDb() });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'забыть меня' });

  assert.equal(store.forget(id, { userId: 'u-1' }).ok, true);
  assert.deepEqual(store.list({ userId: 'u-1', bucket: 'au' }), []);
  assert.deepEqual(store.search('забыть', { userId: 'u-1' }), []);
  assert.notEqual(store.get(id).archivedAt, null, 'the row is archived, not deleted');

  store.close();
});

test('migration imports the legacy JSON memory once and is idempotent', () => {
  const store = createMemoryStore({ file: tempDb() });
  const legacy = {
    'au:a-ada:u-unera': [{ text: 'Любит Lua', at: 1000 }],
    'ua:u-unera:a-ada': [{ text: 'Отвечать коротко', at: 2000 }],
    'au:a-kesha:u-marish': [{ text: 'Чужая пара', at: 3000 }]
  };

  const first = store.migrateFromJson(legacy);
  assert.equal(first.alreadyDone, false);
  assert.equal(first.migrated, 3);

  const about = store.list({ userId: 'u-unera', bucket: 'au' });
  assert.deepEqual(about.map((row) => row.body), ['Любит Lua']);
  assert.equal(about[0].assistantId, 'a-ada', 'the assistant stays as the origin');
  assert.equal(about[0].source, 'import:assistants');

  const pair = store.list({ userId: 'u-unera', assistantId: 'a-ada', bucket: 'ua' });
  assert.deepEqual(pair.map((row) => row.body), ['Отвечать коротко']);

  const second = store.migrateFromJson(legacy);
  assert.equal(second.alreadyDone, true);
  assert.equal(second.migrated, 0);
  assert.equal(store.list({ userId: 'u-unera', assistantId: 'a-ada' }).length, 2, 'no duplicate rows on the second run');

  store.close();
});
