import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { createMemoryStore, NO_USER } from '../lib/memory-store.mjs';

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-memory-'));
  return path.join(dir, 'memory.sqlite');
}

/** A deterministic, token-agnostic vector so backfill tests need no real model. */
function hashVector(text, dim = 4) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  const out = new Float32Array(dim);
  for (let i = 0; i < dim; i++) out[i] = ((h >>> (i * 5)) & 0x1f) / 0x1f;
  return out;
}

/**
 * Embedder double for tests. `vectors` maps exact text → vector (for controlling
 * similarity); `fallback` produces a vector for anything else. Returns null for
 * unlisted text when no fallback is given, so a row can be left unindexed.
 */
function fakeEmbedder({ modelKey = 'test/local', dim = 4, vectors = {}, fallback = null } = {}) {
  return {
    modelKey,
    dimension: dim,
    async embedSingle(text) {
      const key = String(text);
      if (Object.prototype.hasOwnProperty.call(vectors, key)) return Float32Array.from(vectors[key]);
      if (typeof fallback === 'function') return fallback(key, dim);
      return null;
    }
  };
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

test('a user sees only their own rows and never the u-nouser bucket', async () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-a', text: 'факт А' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-b', text: 'факт Б' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'бесхозный факт' });

  assert.deepEqual(store.list({ userId: 'u-a' }).map((row) => row.body), ['факт А']);
  assert.deepEqual((await store.search('факт', { userId: 'u-a' })).map((row) => row.body), ['факт А']);

  store.close();
});

test('update is delete+insert: one row, the old FTS term is gone, the new one is found', async () => {
  const store = createMemoryStore({ file: tempDb() });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'старый термин' });

  const updated = store.update(id, 'новый термин', { userId: 'u-1' });
  assert.equal(updated.ok, true);
  assert.equal(updated.id, id);
  assert.equal(store.list({ userId: 'u-1', bucket: 'au' }).length, 1, 'still exactly one row');

  assert.deepEqual(await store.search('старый', { userId: 'u-1' }), [], 'the old term left the FTS index');
  const found = await store.search('новый', { userId: 'u-1' });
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

test('a Russian query matches through FTS and bm25 weights the title above the body', async () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'какая-то заметка', title: 'память' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'заметка\nздесь слово память в теле' });

  const rows = await store.search('память', { userId: 'u-1' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'память', 'the title match ranks above the body match');

  store.close();
});

test('a substring FTS cannot match falls back to LIKE with the same predicate', async () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'любит короткие ответы' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-other', text: 'любит длинные письма' });

  // "люби" is a prefix of the token "любит", which FTS5 cannot match as a phrase.
  const rows = await store.search('люби', { userId: 'u-1' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, 'любит короткие ответы');

  store.close();
});

test('forget archives a row: it leaves the list but stays in the store', async () => {
  const store = createMemoryStore({ file: tempDb() });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'забыть меня' });

  assert.equal(store.forget(id, { userId: 'u-1' }).ok, true);
  assert.deepEqual(store.list({ userId: 'u-1', bucket: 'au' }), []);
  assert.deepEqual(await store.search('забыть', { userId: 'u-1' }), []);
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

test('merge via move keeps FTS in sync, and the UPDATE trigger syncs new words', async () => {
  const file = tempDb();
  const store = createMemoryStore({ file });

  // Two rows with the same content hash collide and collapse into one.
  const orphan = store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'общий термин' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'общий термин' });
  const moved = store.move([orphan.id], { toUserId: 'u-1' });
  assert.equal(moved.merged, 1);
  const merged = await store.search('общий термин', { userId: 'u-1' });
  assert.equal(merged.length, 1, 'exactly one FTS entry after the merge');

  // `updateMerge` is a raw UPDATE, so the AFTER UPDATE trigger is what keeps
  // `memory_fts` in step. New words must be found, replaced words must be gone.
  const raw = new DatabaseSync(file);
  raw.prepare('UPDATE memory SET title = ?, body = ? WHERE id = ?').run('новый термин', 'новый термин', merged[0].id);
  raw.close();

  assert.deepEqual(await store.search('общий', { userId: 'u-1' }), [], 'the replaced word left the FTS index');
  const found = await store.search('новый', { userId: 'u-1' });
  assert.equal(found.length, 1);
  assert.equal(found[0].id, merged[0].id);

  store.close();
});

test('vectors are indexed on insert, edit and merge', async () => {
  const store = createMemoryStore({ file: tempDb(), embedder: fakeEmbedder({ fallback: hashVector }) });

  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'факт один' });
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 1);

  store.update(id, 'факт два', { userId: 'u-1' });
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 1, 'edit re-embeds the same single row');

  const orphan = store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'факт три' });
  await store.flushVectors();
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'факт три' });
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 3);

  const moved = store.move([orphan.id], { toUserId: 'u-1' });
  assert.equal(moved.merged, 1);
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 2, 'the merged target keeps one vector, the orphan is dropped');

  store.close();
});

test('a semantic-only query finds the row even without shared tokens', async () => {
  const cat = [1, 0, 0, 0];
  const store = createMemoryStore({
    file: tempDb(),
    embedder: fakeEmbedder({
      vectors: {
        'любит кошек': cat,
        'пушистое домашнее животное': cat // no shared token, same direction
      }
    })
  });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'любит кошек' });
  await store.flushVectors();

  const rows = await store.search('пушистое домашнее животное', { userId: 'u-1' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, id);

  store.close();
});

test('an exact-token query keeps its lexical ranking even when the vector disagrees', async () => {
  const store = createMemoryStore({
    file: tempDb(),
    embedder: fakeEmbedder({
      vectors: {
        'кошка сидит': [1, 0, 0, 0],
        'собака бежит': [0, 0, 0, 1],
        'кошка': [0, 0, 0, 1] // vector prefers "собака"; the exact token must win
      }
    })
  });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'кошка сидит' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'собака бежит' });
  await store.flushVectors();

  const rows = await store.search('кошка', { userId: 'u-1' });
  assert.equal(rows.length, 2, 'the exact match plus the semantic-only match');
  assert.equal(rows[0].body, 'кошка сидит', 'the exact-token match ranks first');

  store.close();
});

test('an unavailable model degrades to FTS without throwing', async () => {
  const store = createMemoryStore({
    file: tempDb(),
    embedder: {
      modelKey: 'test/unavailable',
      async embedSingle() {
        throw new Error('no model');
      }
    }
  });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'точное слово' });

  const rows = await store.search('точное', { userId: 'u-1' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, 'точное слово');

  store.close();
});

test('owner isolation holds for both the lexical and the vector branch', async () => {
  const secret = [1, 0, 0, 0];
  const store = createMemoryStore({
    file: tempDb(),
    embedder: fakeEmbedder({
      vectors: {
        'секрет пользователя А': secret,
        'секрет пользователя Б': secret,
        'запрос о конфиденциальных данных': secret
      }
    })
  });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-a', text: 'секрет пользователя А' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-b', text: 'секрет пользователя Б' });
  await store.flushVectors();

  const semantic = await store.search('запрос о конфиденциальных данных', { userId: 'u-a' });
  assert.deepEqual(semantic.map((row) => row.body), ['секрет пользователя А']);

  const lexical = await store.search('секрет', { userId: 'u-a' });
  assert.deepEqual(lexical.map((row) => row.body), ['секрет пользователя А']);

  store.close();
});

test('a cross-owner merge re-embeds the target and drops the orphan vector', async () => {
  const store = createMemoryStore({ file: tempDb(), embedder: fakeEmbedder({ fallback: hashVector }) });

  const orphan = store.save({ bucket: 'au', assistantId: 'a-1', userId: NO_USER, text: 'общий факт' });
  await store.flushVectors();
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'общий факт' });
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 2);

  const moved = store.move([orphan.id], { toUserId: 'u-1' });
  assert.equal(moved.merged, 1);
  await store.flushVectors();
  assert.equal(store.vectorInfo().indexed, 1, 'orphan vector cascade-deleted, target re-embedded — never copied');

  const rows = await store.search('общий факт', { userId: 'u-1' });
  assert.equal(rows.length, 1);

  store.close();
});

test('backfill indexes existing rows, records a run, and is idempotent', async () => {
  const file = tempDb();
  const seed = createMemoryStore({ file });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'старая запись один' });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'старая запись два' });
  seed.close();

  const store = createMemoryStore({ file, embedder: fakeEmbedder({ fallback: hashVector }) });
  assert.equal(store.vectorInfo().indexed, 0);

  const first = await store.backfillVectors({ batch: 1 });
  assert.equal(first.alreadyDone, false);
  assert.equal(first.indexed, 2);
  assert.equal(store.vectorInfo().indexed, 2);
  const run = store.lastVectorRun();
  assert.equal(run.kind, 'reindex');
  assert.equal(run.status, 'ok');
  assert.equal(run.rows, 2);

  const second = await store.backfillVectors({ batch: 1 });
  assert.equal(second.alreadyDone, true);
  assert.equal(second.indexed, 0);
  assert.equal(store.vectorInfo().indexed, 2, 'the second run indexed nothing new');

  store.close();
});

test('keyword mode is lexical only and never touches the embedder', async () => {
  const file = tempDb();
  const seed = createMemoryStore({ file });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'точное слово' });
  seed.close();

  let embedCalls = 0;
  const store = createMemoryStore({
    file,
    embedder: {
      modelKey: 'test/spy',
      async embedSingle() {
        embedCalls += 1;
        return null;
      }
    }
  });
  const rows = await store.search('точное', { userId: 'u-1', mode: 'keyword' });
  assert.equal(rows.length, 1);
  assert.equal(embedCalls, 0, 'the embedder was never asked');
  store.close();
});

test('vector mode degrades to lexical when there is no model', async () => {
  const store = createMemoryStore({
    file: tempDb(),
    embedder: {
      modelKey: 'test/unavailable',
      async embedSingle() {
        throw new Error('no model');
      }
    }
  });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'точное слово' });

  const rows = await store.search('точное', { userId: 'u-1', mode: 'vector' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].body, 'точное слово');
  store.close();
});

test('vector mode returns the semantic row when the model is present', async () => {
  const cat = [1, 0, 0, 0];
  const store = createMemoryStore({
    file: tempDb(),
    embedder: fakeEmbedder({
      vectors: {
        'любит кошек': cat,
        'пушистое домашнее животное': cat
      }
    })
  });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'любит кошек' });
  await store.flushVectors();

  const rows = await store.search('пушистое домашнее животное', { userId: 'u-1', mode: 'vector' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, id);
  store.close();
});

test('auto ranks lexical first while hybrid ranks semantic first', async () => {
  const store = createMemoryStore({
    file: tempDb(),
    embedder: fakeEmbedder({
      vectors: {
        'кошка сидит': [1, 0, 0, 0],
        'собака бежит': [0, 0, 0, 1],
        'кошка': [0, 0, 0, 1] // the vector prefers "собака"; the exact token must win in auto
      }
    })
  });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'кошка сидит' });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'собака бежит' });
  await store.flushVectors();

  const auto = await store.search('кошка', { userId: 'u-1', mode: 'auto' });
  assert.deepEqual(auto.map((row) => row.body), ['кошка сидит', 'собака бежит'], 'auto: exact-token first');

  const hybrid = await store.search('кошка', { userId: 'u-1', mode: 'hybrid' });
  assert.deepEqual(hybrid.map((row) => row.body), ['собака бежит', 'кошка сидит'], 'hybrid: semantic first');

  store.close();
});

test('memory rows store ttl/session/seq/project, never dedupe, and name the bucket', async () => {
  const store = createMemoryStore({ file: tempDb() });

  const first = store.save({
    bucket: 'mem', assistantId: 'a-1', userId: 'u-1',
    text: 'обсуждали книгу из лекции', ttlClass: 'long', sessionId: 'session-1', seq: 3, project: '/home/dsh'
  });
  assert.equal(first.ok, true);
  const dup = store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: 'обсуждали книгу из лекции', ttlClass: 'medium' });
  assert.equal(dup.ok, true);
  assert.notEqual(dup.id, first.id, 'mem duplicates are expected and never deduped');

  const row = store.get(first.id);
  assert.equal(row.bucket, 'memory');
  assert.equal(row.ttlClass, 'long');
  assert.equal(row.sessionId, 'session-1');
  assert.equal(row.seq, 3);
  assert.equal(row.project, '/home/dsh');

  const list = store.list({ userId: 'u-1', bucket: 'mem' });
  assert.equal(list.length, 2);
  assert.equal(list[0].ttlClass, 'medium', 'newest first, the duplicate carries its own ttl');

  // A default ttl is applied when none is given: long.
  const noTtl = store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: 'ещё одна запись' });
  assert.equal(store.get(noTtl.id).ttlClass, 'long');
  store.close();
});

test('assistant-notes are owned by the assistant, never the pair, and clear the user', async () => {
  const store = createMemoryStore({ file: tempDb() });
  const note = store.save({ bucket: 'an', assistantId: 'a-1', userId: 'u-1', text: 'заметка себе про способ думать' });
  assert.equal(note.ok, true);

  // Reachable with any user of the same assistant.
  assert.equal(store.list({ assistantId: 'a-1', userId: 'u-9', bucket: 'an' }).length, 1);
  // Not reachable by another assistant.
  assert.equal(store.list({ assistantId: 'a-2', userId: 'u-1', bucket: 'an' }).length, 0);
  // The stored user id is not the owner: an assistant's note is not about a user.
  assert.equal(store.get(note.id).userId, NO_USER);

  const found = await store.search('заметка', { assistantId: 'a-1', userId: 'u-9', bucket: 'an' });
  assert.equal(found.length, 1);
  assert.equal(found[0].bucket, 'assistant-notes');
  store.close();
});

test('search without bucket finds all four and names each by public vocabulary', async () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'уникальное слово первое' });
  store.save({ bucket: 'ua', assistantId: 'a-1', userId: 'u-1', text: 'уникальное слово второе' });
  store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: 'уникальное слово третье' });
  store.save({ bucket: 'an', assistantId: 'a-1', userId: 'u-1', text: 'уникальное слово четвёртое' });

  const rows = await store.search('уникальное', { userId: 'u-1', assistantId: 'a-1' });
  assert.deepEqual(rows.map((r) => r.bucket).sort(), ['about-user', 'assistant-notes', 'for-this-user', 'memory']);
  store.close();
});

test('the bucket migration preserves old rows and opens the new buckets', async () => {
  const file = tempDb();
  // A database shaped like the previous version: the restrictive CHECK is baked in.
  const raw = new DatabaseSync(file);
  raw.exec(`
    CREATE TABLE memory (id INTEGER PRIMARY KEY, bucket TEXT NOT NULL CHECK (bucket IN ('au','ua','common')),
      assistant_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3, source TEXT, content_hash TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT);
    CREATE VIRTUAL TABLE memory_fts USING fts5(title, body, content='memory', content_rowid='id', tokenize="unicode61 remove_diacritics 2");
    CREATE TRIGGER memory_ai AFTER INSERT ON memory BEGIN INSERT INTO memory_fts(rowid, title, body) VALUES (new.id, new.title, new.body); END;
    CREATE TRIGGER memory_ad AFTER DELETE ON memory BEGIN INSERT INTO memory_fts(memory_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body); END;
    CREATE TABLE memory_vec (memory_id INTEGER NOT NULL REFERENCES memory(id) ON DELETE CASCADE, model TEXT NOT NULL, dim INTEGER NOT NULL, vec BLOB NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (memory_id, model));
  `);
  raw.prepare("INSERT INTO memory (id, bucket, assistant_id, user_id, kind, title, body, content_hash, created_at, updated_at) VALUES (1,'au','a-1','u-1','fact','старый факт','старый факт','h','2024-01-01','2024-01-01')").run();
  raw.close();

  const store = createMemoryStore({ file });
  // The pre-existing au row is still there and still searchable.
  assert.deepEqual((await store.search('старый', { userId: 'u-1' })).map((r) => r.body), ['старый факт']);
  // The new buckets are now insertable.
  const mem = store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: 'новая память', ttlClass: 'short' });
  assert.equal(mem.ok, true);
  assert.deepEqual((await store.search('новая', { userId: 'u-1' })).map((r) => r.body), ['новая память']);
  // Reopening is idempotent (the migration must not run twice or lose data).
  store.close();
  const reopened = createMemoryStore({ file });
  assert.equal(reopened.list({ userId: 'u-1', bucket: 'au' }).length, 1);
  assert.equal(reopened.list({ userId: 'u-1', bucket: 'mem' }).length, 1);
  reopened.close();
});

test('memoryStats returns counts, never user or assistant lists', () => {
  const store = createMemoryStore({ file: tempDb() });
  store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'факт А' });
  store.save({ bucket: 'au', assistantId: 'a-2', userId: 'u-1', text: 'факт Б' });
  store.save({ bucket: 'ua', assistantId: 'a-1', userId: 'u-1', text: 'правило' });
  store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-2', text: 'память' });
  store.save({ bucket: 'an', assistantId: 'a-1', userId: 'u-1', text: 'заметка' });

  const stats = store.memoryStats();
  assert.deepEqual(stats.rows, { 'about-user': 2, 'for-this-user': 1, 'memory': 1, 'assistant-notes': 1 });
  assert.equal(stats.distinctUsers, 2, 'u-1 from au, u-2 from mem');
  assert.equal(stats.distinctAssistants, 1, 'a-1 only appears in ua and an');
  assert.equal(stats.total, 5);
  assert.equal(stats.archived, 0);
  assert.equal(stats.withVector, 0);
  assert.ok(stats.dbSize > 0);
  assert.equal(stats.lastWrite['about-user'] !== null, true);
  // The payload is totals only: no individual id may leak through.
  assert.equal(JSON.stringify(stats).includes('u-1'), false);
  assert.equal(JSON.stringify(stats).includes('a-1'), false);
  store.close();
});

test('listBankRows pages by keyset and clamps limit to 100', () => {
  const store = createMemoryStore({ file: tempDb() });
  for (let i = 1; i <= 105; i++) {
    store.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: `строка ${i}` });
  }
  const page = store.listBankRows({ bank: 'mem', userId: 'u-1', limit: 999 });
  assert.equal(page.rows.length, 100, 'limit is clamped to 100');
  assert.equal(page.hasMore, true);
  assert.equal(page.rows[0].id > page.rows[99].id, true, 'newest id first');
  // Identity: another user sees nothing.
  assert.equal(store.listBankRows({ bank: 'mem', userId: 'u-9', limit: 25 }).rows.length, 0);
  store.close();
});

test('a corrupted vector is skipped, not a crash', async () => {
  const file = tempDb();
  const store = createMemoryStore({ file, embedder: fakeEmbedder({ fallback: hashVector }) });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'точное слово' });
  await store.flushVectors();

  const raw = new DatabaseSync(file);
  raw.prepare('UPDATE memory_vec SET vec = ? WHERE memory_id = ?').run(Buffer.from([1, 2, 3]), id);
  raw.close();

  const rows = await store.search('точное', { userId: 'u-1', mode: 'vector' });
  assert.equal(rows.length, 1, 'the corrupted row is skipped and search degrades to lexical');
  assert.equal(rows[0].body, 'точное слово');
  store.close();
});

test('the backfill marker is not set when any row was skipped', async () => {
  const file = tempDb();
  const seed = createMemoryStore({ file });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'проиндексируется' });
  seed.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'пропустится' });
  seed.close();

  const store = createMemoryStore({
    file,
    embedder: {
      modelKey: 'test/partial',
      async embedSingle(text) {
        const value = String(text);
        if (value === 'probe' || value === 'проиндексируется') return Float32Array.from([1, 0, 0, 0]);
        return null;
      }
    }
  });
  const first = await store.backfillVectors({ batch: 1 });
  assert.equal(first.indexed, 1);
  assert.equal(first.skipped, 1);
  assert.equal(store.vectorInfo().indexed, 1);
  // The marker must not be set, so a later backfill tries again.
  const second = await store.backfillVectors({ batch: 1 });
  assert.equal(second.alreadyDone, false);
  assert.equal(second.skipped, 1);
  store.close();
});

test('assistant notes cannot be updated or forgotten', () => {
  const store = createMemoryStore({ file: tempDb() });
  const note = store.save({ bucket: 'an', assistantId: 'a-1', userId: 'u-1', text: 'заметка' });
  assert.equal(store.update(note.id, 'изменённая', { assistantId: 'a-1', userId: 'u-1' }).ok, false);
  assert.equal(store.forget(note.id, { assistantId: 'a-1', userId: 'u-1' }).ok, false);
  assert.equal(store.get(note.id).body, 'заметка');
  assert.equal(store.get(note.id).archivedAt, null);
  store.close();
});

test('updating an archived row keeps it archived', () => {
  const store = createMemoryStore({ file: tempDb() });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'забыть' });
  store.forget(id, { userId: 'u-1' });
  assert.notEqual(store.get(id).archivedAt, null);
  store.update(id, 'новое', { userId: 'u-1' });
  assert.notEqual(store.get(id).archivedAt, null, 'the row stays archived after update');
  store.close();
});

test('vectorInfo and memoryStats count only live rows', async () => {
  const store = createMemoryStore({ file: tempDb(), embedder: fakeEmbedder({ fallback: hashVector }) });
  const { id } = store.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'живой факт' });
  await store.flushVectors();
  store.forget(id, { userId: 'u-1' });

  const info = store.vectorInfo();
  assert.equal(info.total, 0);
  assert.equal(info.indexed, 0, 'indexed never exceeds total');
  const stats = store.memoryStats();
  assert.equal(stats.rows['about-user'], 0);
  assert.equal(stats.total, 0);
  assert.equal(stats.archived, 1);
  store.close();
});
