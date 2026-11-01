// Durable pair memory on SQLite + FTS5.
//
// One file per host (not per profile): the people are the same across profiles, so
// "what is known about this user" must not fork into two copies. The file lives next
// to the other plugin storages, exactly like `dsh-assistants-identity.sqlite`.
//
// Two axes, two dedup rules (spec §1):
//   • `au` — facts about the user, shared across assistants; deduped by `user_id`,
//     the `assistant_id` stays only as the origin ("who learned it");
//   • `ua` — how this assistant answers this user; deduped by the pair.
// `user_id` is the owner in every query, always first. A session without identity
// writes into `u-nouser`, from where `memory_move` lifts rows into a real user.
//
// FTS5 is an external-content index over `memory`: the body lives only in `memory`,
// the index is kept in sync by INSERT/DELETE triggers. Editing is DELETE + INSERT in
// one transaction with the same id, never UPDATE — FTS5 expects exactly that pair,
// and reusing the id keeps foreign references (the vector layer) intact.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** Special owner values (§1): "not defined" is a fact, not a NULL. */
export const NO_USER = 'u-nouser';
export const NO_ASSISTANT = 'a-nouser';

/** The marker in `settings` that the one-time JSON import has already run. */
export const JSON_MIGRATION_KEY = 'migration:json-memory';

/** Buckets that a person or the model can write. `common` is a future bucket. */
export const WRITABLE_BUCKETS = Object.freeze(['au', 'ua']);

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS memory (
    id            INTEGER PRIMARY KEY,
    bucket        TEXT NOT NULL CHECK (bucket IN ('au','ua','common')),
    assistant_id  TEXT NOT NULL CHECK (length(assistant_id) > 0),
    user_id       TEXT NOT NULL CHECK (length(user_id) > 0),
    kind          TEXT NOT NULL,
    title         TEXT NOT NULL,
    body          TEXT NOT NULL,
    importance    INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
    source        TEXT,
    content_hash  TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    archived_at   TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS memory_dedupe_user
    ON memory(bucket, user_id, content_hash) WHERE bucket = 'au';
  CREATE UNIQUE INDEX IF NOT EXISTS memory_dedupe_pair
    ON memory(bucket, assistant_id, user_id, content_hash) WHERE bucket = 'ua';
  CREATE INDEX IF NOT EXISTS memory_user
    ON memory(user_id, importance DESC, updated_at DESC);
  CREATE INDEX IF NOT EXISTS memory_pair
    ON memory(user_id, assistant_id, importance DESC, updated_at DESC);

  CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
    title, body,
    content='memory', content_rowid='id',
    tokenize="unicode61 remove_diacritics 2"
  );

  CREATE TRIGGER IF NOT EXISTS memory_ai AFTER INSERT ON memory BEGIN
    INSERT INTO memory_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
  END;
  CREATE TRIGGER IF NOT EXISTS memory_ad AFTER DELETE ON memory BEGIN
    INSERT INTO memory_fts(memory_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
  END;

  CREATE TABLE IF NOT EXISTS memory_vec (
    memory_id  INTEGER NOT NULL REFERENCES memory(id) ON DELETE CASCADE,
    model      TEXT NOT NULL,
    dim        INTEGER NOT NULL,
    vec        BLOB NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (memory_id, model)
  );

  CREATE TABLE IF NOT EXISTS worker_lease(
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    owner      TEXT NOT NULL,
    pid        INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO worker_lease(id, owner, pid, expires_at) VALUES (1, '', 0, 0);

  CREATE TABLE IF NOT EXISTS settings(
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vector_runs(
    id          INTEGER PRIMARY KEY,
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    model       TEXT NOT NULL,
    rows        INTEGER NOT NULL DEFAULT 0,
    ms          INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS vector_runs_started ON vector_runs(started_at DESC);
`;

/** trim + collapse whitespace, keeping the original case for storage and display. */
function collapse(text) {
  return typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : '';
}

/** The dedup hash is over the lowercased normalized text, so case never duplicates. */
export function hashText(text) {
  return crypto.createHash('sha256').update(collapse(text).toLowerCase()).digest('hex');
}

/** A one-line title for the FTS title column (weighted 10× vs body in bm25). */
function titleOf(body) {
  const firstLine = body.split('\n')[0];
  const title = collapse(firstLine) || collapse(body);
  return title.slice(0, 200);
}

/** Manual saves carry no kind in the tool, so the bucket picks a sensible one. */
function kindForBucket(bucket) {
  return bucket === 'ua' ? 'preference' : 'fact';
}

/** A raw query is wrapped into quoted terms: AND of phrases, immune to FTS syntax. */
function ftsMatch(query) {
  const tokens = collapse(query).split(' ').filter((token) => token !== '');
  return tokens.map((token) => `"${token.replaceAll('"', '""')}"`).join(' ');
}

function escapeLike(text) {
  return collapse(text).replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * @param {object} options
 * @param {string} options.file database path
 * @param {object} [options.log]
 * @param {Function} [options.now] clock returning an ISO string, for tests
 */
export function createMemoryStore({ file, log = null, now = () => new Date().toISOString() } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 2000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);

  const insertIgnore = db.prepare(
    `INSERT OR IGNORE INTO memory
       (bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  );
  const insertWithId = db.prepare(
    `INSERT INTO memory
       (id, bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  );
  const deleteById = db.prepare('DELETE FROM memory WHERE id = ?');
  const updateOwner = db.prepare('UPDATE memory SET user_id = ? WHERE id = ?');
  const updateMerge = db.prepare(
    'UPDATE memory SET title = ?, body = ?, content_hash = ?, created_at = ?, updated_at = ? WHERE id = ?'
  );
  const selectById = db.prepare('SELECT * FROM memory WHERE id = ?');
  const selectOwned = db.prepare('SELECT * FROM memory WHERE id = ? AND user_id = ?');
  const selectAuByHash = db.prepare(
    "SELECT * FROM memory WHERE bucket = 'au' AND user_id = ? AND content_hash = ? LIMIT 1"
  );
  const selectUaByHash = db.prepare(
    "SELECT * FROM memory WHERE bucket = 'ua' AND assistant_id = ? AND user_id = ? AND content_hash = ? LIMIT 1"
  );
  const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
  const setSetting = db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  );

  const ownerId = (value) => {
    const text = collapse(value);
    return text === '' ? NO_USER : text;
  };
  const assistantIdOf = (value) => {
    const text = collapse(value);
    return text === '' ? NO_ASSISTANT : text;
  };
  const clampImportance = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return 3;
    return Math.min(5, Math.max(1, Math.floor(number)));
  };

  const toRow = (row) => ({
    id: Number(row.id),
    bucket: row.bucket,
    assistantId: row.assistant_id,
    userId: row.user_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    importance: Number(row.importance),
    source: row.source,
    contentHash: row.content_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at
  });

  /**
   * The owner predicate shared by search and list: `user_id` first and always, the
   * `assistant_id` filter only for `ua`, because `au` is shared across assistants.
   */
  function ownerPredicate({ userId, assistantId, bucket = null }) {
    const uid = ownerId(userId);
    const aid = assistantIdOf(assistantId);
    if (bucket === 'au') return { sql: "m.bucket = 'au' AND m.user_id = ?", params: [uid] };
    if (bucket === 'ua') {
      return { sql: "m.bucket = 'ua' AND m.user_id = ? AND m.assistant_id = ?", params: [uid, aid] };
    }
    return {
      sql: "(m.bucket = 'au' OR (m.bucket = 'ua' AND m.assistant_id = ?)) AND m.user_id = ?",
      params: [aid, uid]
    };
  }

  /** Insert one row and answer whether the dedup index swallowed it. */
  function save({
    bucket,
    assistantId,
    userId,
    text,
    kind = null,
    title = null,
    importance = 3,
    source = 'manual',
    createdAt = null,
    updatedAt = null
  }) {
    const body = collapse(text);
    if (body === '') return { ok: false, error: 'text is empty' };
    if (!WRITABLE_BUCKETS.includes(bucket)) return { ok: false, error: 'bucket must be "au" or "ua"' };
    const uid = ownerId(userId);
    const aid = assistantIdOf(assistantId);
    const kindValue = typeof kind === 'string' && kind !== '' ? kind : kindForBucket(bucket);
    const titleValue = typeof title === 'string' && title !== '' ? collapse(title).slice(0, 200) : titleOf(body);
    const hash = hashText(body);
    const createdAtValue = createdAt ?? now();
    const updatedAtValue = updatedAt ?? createdAtValue;
    try {
      const result = insertIgnore.run(
        bucket, aid, uid, kindValue, titleValue, body, clampImportance(importance), source ?? null,
        hash, createdAtValue, updatedAtValue
      );
      if (Number(result.changes) === 0) {
        const existing = bucket === 'au' ? selectAuByHash.get(uid, hash) : selectUaByHash.get(aid, uid, hash);
        if (existing !== undefined) return { ok: true, id: Number(existing.id), deduped: true };
        return { ok: false, error: 'could not insert the row' };
      }
      return { ok: true, id: Number(result.lastInsertRowid), deduped: false };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  /** Edit: DELETE + INSERT in one transaction with the same id, so FTS and vectors stay right. */
  function update(id, text, { userId } = {}) {
    const rowId = Number(id);
    const body = collapse(text);
    if (body === '') return { ok: false, error: 'text is empty' };
    const uid = ownerId(userId);
    const existing = selectOwned.get(rowId, uid);
    if (existing === undefined) return { ok: false, error: `unknown id: ${rowId}` };
    const hash = hashText(body);
    try {
      db.exec('BEGIN');
      deleteById.run(rowId);
      insertWithId.run(
        rowId, existing.bucket, existing.assistant_id, existing.user_id, existing.kind,
        titleOf(body), body, Number(existing.importance), existing.source, hash,
        existing.created_at, now()
      );
      db.exec('COMMIT');
      return { ok: true, id: rowId };
    } catch (error) {
      db.exec('ROLLBACK');
      return { ok: false, error: error.message };
    }
  }

  /** Forget is reversible: mark archived, keep the row and its FTS terms. */
  function forget(id, { userId } = {}) {
    const rowId = Number(id);
    const uid = ownerId(userId);
    const existing = selectOwned.get(rowId, uid);
    if (existing === undefined) return { ok: false, error: `unknown id: ${rowId}` };
    db.prepare('UPDATE memory SET archived_at = ? WHERE id = ?').run(now(), rowId);
    return { ok: true, id: rowId };
  }

  /** Live rows for one owner, newest and most important first. */
  function list({ userId, assistantId, bucket = null, limit = null } = {}) {
    const { sql, params } = ownerPredicate({ userId, assistantId, bucket });
    const lim = limit === null || limit === undefined ? '' : ' LIMIT ?';
    const order = ' ORDER BY m.importance DESC, m.updated_at DESC, m.id DESC';
    const statement = db.prepare(`SELECT m.* FROM memory m WHERE m.archived_at IS NULL AND ${sql}${order}${lim}`);
    return statement.all(...params, ...(limit === null || limit === undefined ? [] : [Math.max(0, Math.floor(Number(limit)) || 0)])).map(toRow);
  }

  /** FTS5 first, `LIKE` fallback when FTS has no hit (§4); no vector path in this patch. */
  function search(query, { userId, assistantId, bucket = null, limit = 10 } = {}) {
    if (collapse(query) === '') return [];
    const { sql: ownerSql, params: ownerParams } = ownerPredicate({ userId, assistantId, bucket });
    const cap = Math.max(0, Math.floor(Number(limit) || 0));
    const match = ftsMatch(query);
    if (match !== '') {
      const rows = db.prepare(
        `SELECT m.* FROM memory_fts
           JOIN memory m ON m.id = memory_fts.rowid
          WHERE memory_fts MATCH ? AND m.archived_at IS NULL AND ${ownerSql}
          ORDER BY bm25(memory_fts, 10.0, 1.0)
          LIMIT ?`
      ).all(match, ...ownerParams, cap);
      if (rows.length > 0) return rows.map(toRow);
    }
    // FTS5 cannot do substrings (single letters, mid-word ids); a full scan on the
    // same predicate is slow but rare, and it keeps the answer honest.
    const like = `%${escapeLike(query)}%`;
    const rows = db.prepare(
      `SELECT m.* FROM memory m
        WHERE (m.title LIKE ? ESCAPE '\\' OR m.body LIKE ? ESCAPE '\\') AND m.archived_at IS NULL AND ${ownerSql}
        ORDER BY m.importance DESC, m.updated_at DESC, m.id DESC
        LIMIT ?`
    ).all(like, like, ...ownerParams, cap);
    return rows.map(toRow);
  }

  /**
   * Lift rows out of `u-nouser` into a real user. Hash-dedupe runs against the target
   * owner: on a match the rows merge (earlier `created_at`, longer body). This is the
   * only operation that reaches across the owner boundary, and only from `u-nouser`.
   */
  function move(ids, { toUserId } = {}) {
    const target = ownerId(toUserId);
    if (target === NO_USER) return { ok: false, error: 'user_id must be a real user, not u-nouser' };
    const listIds = (Array.isArray(ids) ? ids : [ids])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value));
    if (listIds.length === 0) return { ok: false, error: 'ids must be a non-empty list of integer ids' };
    const moved = [];
    const merged = [];
    db.exec('BEGIN');
    try {
      for (const id of listIds) {
        const row = selectById.get(id);
        if (row === undefined || row.user_id !== NO_USER) throw new Error(`unknown id: ${id}`);
        const conflict = row.bucket === 'au'
          ? selectAuByHash.get(target, row.content_hash)
          : selectUaByHash.get(row.assistant_id, target, row.content_hash);
        if (conflict === undefined) {
          updateOwner.run(target, id);
          moved.push(id);
        } else {
          const mergedBody = row.body.length >= conflict.body.length ? row.body : conflict.body;
          const mergedCreated = row.created_at < conflict.created_at ? row.created_at : conflict.created_at;
          updateMerge.run(titleOf(mergedBody), mergedBody, hashText(mergedBody), mergedCreated, now(), Number(conflict.id));
          deleteById.run(id);
          merged.push(Number(conflict.id));
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      return { ok: false, error: error.message };
    }
    return { ok: true, moved: moved.length, merged: merged.length, ids: [...moved, ...merged] };
  }

  function hasSetting(key) {
    return getSetting.get(key) !== undefined;
  }

  /**
   * One-time import of the legacy JSON pair memory (`au:<assistant>:<user>`,
   * `ua:<user>:<assistant>`) into the SQLite schema. Idempotent via a `settings`
   * marker; the JSON file is never touched. Summaries are intentionally not imported:
   * the new schema has no summaries table (compaction is off, spec §10).
   */
  function migrateFromJson(memory, { source = 'import:assistants' } = {}) {
    if (hasSetting(JSON_MIGRATION_KEY)) return { migrated: 0, alreadyDone: true };
    const legacy = memory !== null && typeof memory === 'object' && !Array.isArray(memory) ? memory : {};
    const rows = [];
    for (const [key, entries] of Object.entries(legacy)) {
      const parsed = parseLegacyKey(key);
      if (parsed === null) continue;
      for (const entry of (Array.isArray(entries) ? entries : [])) {
        const body = collapse(entry?.text);
        if (body === '') continue;
        const at = Number(entry?.at);
        const iso = Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : now();
        rows.push({ ...parsed, text: body, at: iso });
      }
    }
    let migrated = 0;
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const result = save({
          bucket: row.bucket,
          assistantId: row.assistantId,
          userId: row.userId,
          text: row.text,
          source,
          createdAt: row.at,
          updatedAt: row.at
        });
        if (result.ok === true && result.deduped !== true) migrated += 1;
      }
      setSetting.run(JSON_MIGRATION_KEY, now(), now());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { migrated, alreadyDone: false };
  }

  return {
    file,
    save,
    update,
    forget,
    list,
    search,
    move,
    migrateFromJson,
    get: (id) => {
      const row = selectById.get(Number(id));
      return row === undefined ? null : toRow(row);
    },
    close: () => db.close()
  };
}

/**
 * Parse a legacy JSON memory key into the new `(bucket, assistantId, userId)` owner.
 * `au:<assistant>:<user>` → au with the assistant as origin; `ua:<user>:<assistant>` →
 * ua. Empty ids become the special values, never NULL (§1).
 */
function parseLegacyKey(key) {
  const parts = String(key).split(':');
  if (parts.length < 3) return null;
  const [bucket, a, b] = parts;
  if (bucket === 'au') {
    return { bucket: 'au', assistantId: a === '' ? NO_ASSISTANT : a, userId: b === '' ? NO_USER : b };
  }
  if (bucket === 'ua') {
    return { bucket: 'ua', assistantId: b === '' ? NO_ASSISTANT : b, userId: a === '' ? NO_USER : a };
  }
  return null;
}
