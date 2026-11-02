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
// writes into `u-nouser`, from where the `move` operation lifts rows into a real user.
//
// FTS5 is an external-content index over `memory`: the body lives only in `memory`,
// the index is kept in sync by INSERT/DELETE triggers, and by an AFTER UPDATE trigger
// installed by `MIGRATIONS` below. Editing is DELETE + INSERT in one transaction with
// the same id — FTS5 expects exactly that pair, and reusing the id keeps foreign
// references (the vector layer) intact. `updateMerge` is the one UPDATE that remains:
// the migration's trigger covers it so `memory_fts` can never fall behind `memory`.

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

// Idempotent migrations for databases created by an older build. Each entry is
// guarded (IF NOT EXISTS / INSERT OR IGNORE) so re-running it on every open is a
// no-op; append only, never edit — exactly like a versioned migration table.
const MIGRATIONS = [
  // `updateMerge` runs UPDATE, which the INSERT/DELETE triggers do not cover, so the
  // FTS index could silently keep the old body. This AFTER UPDATE trigger applies the
  // external-content protocol (delete the old, insert the new) for every UPDATE.
  `CREATE TRIGGER IF NOT EXISTS memory_au AFTER UPDATE ON memory BEGIN
     INSERT INTO memory_fts(memory_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
     INSERT INTO memory_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
   END;`
];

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
export function createMemoryStore({
  file,
  log = null,
  now = () => new Date().toISOString(),
  // Optional embedder with `{ modelKey, embedSingle(text) }`. When absent the vector
  // path is off and search stays pure FTS; writes never require it.
  embedder = null
} = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 2000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  for (const migration of MIGRATIONS) db.exec(migration);
  // `vector_runs` predates progress tracking; add the columns an older database may
  // be missing (ALTER TABLE has no IF NOT EXISTS, so this checks the table_info).
  for (const [table, column, ddl] of [
    ['vector_runs', 'kind', "kind TEXT NOT NULL DEFAULT 'reindex'"],
    ['vector_runs', 'progress', 'progress REAL NOT NULL DEFAULT 0'],
    ['vector_runs', 'progress_bytes', 'progress_bytes INTEGER NOT NULL DEFAULT 0']
  ]) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((entry) => entry.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }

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
  const storeVector = db.prepare(
    `INSERT INTO memory_vec (memory_id, model, dim, vec, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(memory_id, model) DO UPDATE SET dim = excluded.dim, vec = excluded.vec, updated_at = excluded.updated_at`
  );
  const insertVectorRun = db.prepare(
    `INSERT INTO vector_runs (started_at, finished_at, model, rows, ms, status, kind, progress)
     VALUES (?, NULL, ?, 0, 0, 'running', ?, 0)`
  );
  const finishVectorRun = db.prepare(
    `UPDATE vector_runs SET finished_at = ?, rows = ?, ms = ?, status = ?, progress = ? WHERE id = ?`
  );
  const updateVectorRunProgress = db.prepare('UPDATE vector_runs SET progress = ?, progress_bytes = ? WHERE id = ?');
  const selectLastVectorRun = db.prepare('SELECT * FROM vector_runs ORDER BY id DESC LIMIT 1');

  // The identity of the current vector space; null when the embedder is absent.
  const vectorModelKey = () => {
    if (embedder === null || embedder === undefined) return null;
    const key = embedder.modelKey ?? embedder.model;
    return typeof key === 'string' && key !== '' ? key : null;
  };

  /** Vector bytes as a freshly-allocated, correctly-aligned Float32Array. */
  function float32Of(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const buffer = new ArrayBuffer(u8.byteLength);
    new Uint8Array(buffer).set(u8);
    return new Float32Array(buffer);
  }

  /** Float32Array → BLOB bytes (copied, so a reused buffer cannot leak in). */
  function bytesOf(vec) {
    const f32 = vec instanceof Float32Array ? vec : Float32Array.from(vec);
    return Buffer.from(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
  }

  function cosine(a, b) {
    if (a.length !== b.length) return -1;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    return denominator === 0 ? 0 : dot / denominator;
  }

  /**
   * Embed one row's body and store the vector. Never throws: a missing model or a
   * failed embed only means "no vector for this row", and the write already landed.
   * Returns true when a vector was written.
   */
  async function indexRow(row) {
    if (embedder === null || embedder === undefined || row === undefined || row === null) return false;
    if (row.archived_at !== null && row.archived_at !== undefined) return false;
    const model = vectorModelKey();
    if (model === null) return false;
    let vec;
    try {
      vec = await embedder.embedSingle(row.body);
    } catch {
      return false;
    }
    if (vec === null || vec === undefined || vec.length === 0) return false;
    storeVector.run(row.id, model, vec.length, bytesOf(vec), now());
    return true;
  }

  // Write paths stay synchronous: `save`/`update`/`move` enqueue an id here and the
  // embed runs right after the commit, off the write's critical path. Failures are
  // swallowed so an offline model can never break or slow a memory write.
  let vectorQueue = Promise.resolve();
  function scheduleVector(id) {
    if (embedder === null || embedder === undefined) return null;
    const row = selectById.get(Number(id));
    if (row === undefined) return null;
    const task = vectorQueue.then(() => indexRow(row));
    vectorQueue = task.catch(() => {});
    return task;
  }

  /** Await every index job scheduled so far (tests, and the reindex action). */
  async function flushVectors() {
    await vectorQueue;
  }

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
      const id = Number(result.lastInsertRowid);
      scheduleVector(id);
      return { ok: true, id, deduped: false };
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
    } catch (error) {
      db.exec('ROLLBACK');
      return { ok: false, error: error.message };
    }
    scheduleVector(rowId);
    return { ok: true, id: rowId };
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

  /**
   * Vector top-k by cosine over candidates for the owner. Best-effort: a missing or
   * unembeddable query returns [] so the caller falls back to pure lexical results.
   */
  async function vectorCandidates(query, { ownerSql, ownerParams, cap }) {
    if (embedder === null || embedder === undefined || cap <= 0) return [];
    const model = vectorModelKey();
    if (model === null) return [];
    let qvec;
    try {
      qvec = await embedder.embedSingle(query);
    } catch {
      return [];
    }
    if (qvec === null || qvec === undefined || qvec.length === 0) return [];
    const qdim = qvec.length;
    const candidates = db.prepare(
      `SELECT m.*, v.vec, v.dim FROM memory_vec v
         JOIN memory m ON m.id = v.memory_id
        WHERE v.model = ? AND m.archived_at IS NULL AND ${ownerSql}`
    ).all(model, ...ownerParams);
    const scored = [];
    for (const candidate of candidates) {
      const vec = float32Of(candidate.vec);
      if (vec.length !== qdim) continue; // dimension drift from an older model: skip
      scored.push({ row: candidate, score: cosine(qvec, vec) });
    }
    // Deterministic: cosine desc, then the lowest id wins a tie.
    scored.sort((a, b) => b.score - a.score || Number(a.row.id) - Number(b.row.id));
    return scored.slice(0, cap).map((entry) => entry.row);
  }

  /**
   * Hybrid search: lexical (FTS, then LIKE fallback) first, semantic-only hits
   * appended in cosine order. An exact-token query therefore ranks exactly as it did
   * before, while a query with no lexical overlap still finds the right memory.
   * Never throws: every vector step degrades to the lexical answer.
   */
  /**
   * Hybrid search with a deterministic mode:
   *   • keyword — lexical only (FTS then LIKE), never touches the embedder;
   *   • vector  — semantic first, falls back to lexical when the embedder or the
   *               index is unavailable (never an error);
   *   • hybrid  — vector leads, lexical fills the remaining slots;
   *   • auto    — lexical leads, semantic fills the rest (the default).
   * Every branch stays within `ownerPredicate` and excludes archived rows.
   */
  async function search(query, { userId, assistantId, bucket = null, limit = 10, mode = 'auto' } = {}) {
    if (collapse(query) === '') return [];
    const { sql: ownerSql, params: ownerParams } = ownerPredicate({ userId, assistantId, bucket });
    const cap = Math.max(0, Math.floor(Number(limit) || 0));
    const normalized = ['auto', 'keyword', 'vector', 'hybrid'].includes(mode) ? mode : 'auto';
    const match = ftsMatch(query);

    const lexical = [];
    if (match !== '') {
      const rows = db.prepare(
        `SELECT m.* FROM memory_fts
           JOIN memory m ON m.id = memory_fts.rowid
          WHERE memory_fts MATCH ? AND m.archived_at IS NULL AND ${ownerSql}
          ORDER BY bm25(memory_fts, 10.0, 1.0)
          LIMIT ?`
      ).all(match, ...ownerParams, cap);
      if (rows.length > 0) lexical.push(...rows);
    }
    if (lexical.length === 0) {
      // FTS5 cannot do substrings (single letters, mid-word ids); a full scan on the
      // same predicate is slow but rare, and it keeps the answer honest.
      const like = `%${escapeLike(query)}%`;
      const rows = db.prepare(
        `SELECT m.* FROM memory m
          WHERE (m.title LIKE ? ESCAPE '\\' OR m.body LIKE ? ESCAPE '\\') AND m.archived_at IS NULL AND ${ownerSql}
          ORDER BY m.importance DESC, m.updated_at DESC, m.id DESC
          LIMIT ?`
      ).all(like, like, ...ownerParams, cap);
      lexical.push(...rows);
    }

    // keyword: lexical only, and the embedder is never asked.
    if (normalized === 'keyword') return lexical.slice(0, cap).map(toRow);

    // auto: lexical leads; when it already fills the limit there is no room for
    // semantic additions and no reason to pay for a query embedding.
    if (normalized === 'auto' && lexical.length >= cap) return lexical.map(toRow);

    const vectorRows = await vectorCandidates(query, { ownerSql, ownerParams, cap });

    // vector: semantic first; lexical is the fallback when the vector path could not
    // answer (no embedder, empty index, or an unembeddable query).
    if (normalized === 'vector') {
      return (vectorRows.length > 0 ? vectorRows : lexical).slice(0, cap).map(toRow);
    }

    // hybrid: vector leads, lexical fills; auto: lexical leads, semantic fills.
    const first = normalized === 'hybrid' ? vectorRows : lexical;
    const second = normalized === 'hybrid' ? lexical : vectorRows;
    const seen = new Set();
    const merged = [];
    for (const row of first) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        merged.push(row);
      }
    }
    for (const row of second) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        merged.push(row);
      }
    }
    return merged.slice(0, cap).map(toRow);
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
    // A merge changed the target's body, so its vector must be recomputed. The
    // removed `u-nouser` row's vector is dropped by ON DELETE CASCADE — never copied
    // across owners. The no-conflict path only re-owns the row, body unchanged, so its
    // vector stays valid.
    for (const targetId of merged) scheduleVector(targetId);
    return { ok: true, moved: moved.length, merged: merged.length, ids: [...moved, ...merged] };
  }

  function hasSetting(key) {
    return getSetting.get(key) !== undefined;
  }

  /** Marker for "the backfill for this model already completed". */
  const backfillMarker = (model) => `vector:backfilled:${model}`;
  const elapsedMs = (startedAt) => Math.max(0, Date.now() - Date.parse(startedAt));

  const lastVectorRun = () => {
    const row = selectLastVectorRun.get();
    if (row === undefined) return null;
    return {
      id: Number(row.id),
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      model: row.model,
      rows: Number(row.rows),
      ms: Number(row.ms),
      status: row.status,
      kind: row.kind ?? 'reindex',
      progress: Number(row.progress ?? 0),
      progressBytes: Number(row.progress_bytes ?? 0)
    };
  };

  /** Read-only index census; never loads the model. */
  function vectorInfo() {
    const model = vectorModelKey();
    const total = Number(db.prepare('SELECT COUNT(*) AS n FROM memory WHERE archived_at IS NULL').get().n);
    let indexed = 0;
    let dimension = null;
    if (model !== null) {
      indexed = Number(db.prepare('SELECT COUNT(*) AS n FROM memory_vec WHERE model = ?').get(model).n);
      const dim = db.prepare('SELECT dim FROM memory_vec WHERE model = ? LIMIT 1').get(model);
      dimension = dim === undefined || dim.dim === null ? null : Number(dim.dim);
    }
    return { enabled: embedder !== null && embedder !== undefined, model, dimension, indexed, total };
  }

  /**
   * Embed rows that need a vector for the current model, in small batches. Updates
   * the given `runId` (never creates one); the caller owns run creation and the
   * marker bookkeeping. Sets the done marker only on success.
   */
  async function runBackfill({ batch, runId }) {
    const model = vectorModelKey();
    const batchSize = Math.max(1, Math.floor(Number(batch) || 25));
    const startedAt = now();
    let indexed = 0;
    let skipped = 0;
    let lastId = 0;
    try {
      // Probe once so an unavailable model fails the run (and is not marked done)
      // instead of silently "skipping" every row.
      await embedder.embedSingle('probe');
      for (;;) {
        const rows = db.prepare(
          `SELECT m.* FROM memory m
            WHERE m.archived_at IS NULL AND m.id > ?
              AND NOT EXISTS (SELECT 1 FROM memory_vec v WHERE v.memory_id = m.id AND v.model = ?)
            ORDER BY m.id ASC LIMIT ?`
        ).all(lastId, model, batchSize);
        if (rows.length === 0) break;
        for (const row of rows) {
          lastId = Number(row.id);
          if (await indexRow(row)) indexed += 1;
          else skipped += 1;
        }
        // Yield between batches so a large backfill never blocks the event loop.
        await new Promise((resolve) => setImmediate(resolve));
      }
      setSetting.run(backfillMarker(model), now(), now());
      finishVectorRun.run(now(), indexed, elapsedMs(startedAt), 'ok', 100, runId);
      return { indexed, skipped, alreadyDone: false };
    } catch (error) {
      finishVectorRun.run(now(), indexed, elapsedMs(startedAt), 'failed', 0, runId);
      return { indexed, skipped, alreadyDone: false, error: String(error?.message ?? error) };
    }
  }

  /** On-demand backfill, awaited by the caller. Idempotent via the marker. */
  async function backfillVectors({ batch = 25 } = {}) {
    if (embedder === null || embedder === undefined) return { indexed: 0, skipped: 0, alreadyDone: true };
    const model = vectorModelKey();
    if (model === null) return { indexed: 0, skipped: 0, alreadyDone: true };
    if (hasSetting(backfillMarker(model))) return { indexed: 0, skipped: 0, alreadyDone: true };
    const run = insertVectorRun.run(now(), model, 'reindex');
    return runBackfill({ batch, runId: Number(run.lastInsertRowid) });
  }

  // In-memory guards so a second download/reindex call reports "already running"
  // instead of starting a second pass over the same model.
  let downloadRun = null;
  let reindexRun = null;

  /** Download the model into the cache; returns a run id immediately. */
  function startDownload() {
    if (embedder === null || embedder === undefined) return { ok: false, error: 'embedding-disabled' };
    if (downloadRun !== null) return { ok: true, runId: downloadRun.runId, alreadyRunning: true };
    const model = vectorModelKey();
    const run = insertVectorRun.run(now(), model ?? 'local', 'download');
    const runId = Number(run.lastInsertRowid);
    const startedAt = now();
    downloadRun = { runId };
    (async () => {
      try {
        embedder.onProgress = ({ received, total }) => {
          const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
          updateVectorRunProgress.run(percent, Number(received) || 0, runId);
        };
        await embedder.init?.();
        finishVectorRun.run(now(), 0, elapsedMs(startedAt), 'ok', 100, runId);
      } catch (error) {
        finishVectorRun.run(now(), 0, elapsedMs(startedAt), 'failed', 0, runId);
      } finally {
        embedder.onProgress = null;
        downloadRun = null;
      }
    })();
    return { ok: true, runId, alreadyRunning: false };
  }

  /** Rebuild the index for pre-existing rows; returns a run id immediately. */
  function startReindex({ batch = 25 } = {}) {
    if (embedder === null || embedder === undefined) return { ok: false, error: 'embedding-disabled' };
    if (reindexRun !== null) return { ok: true, runId: reindexRun.runId, alreadyRunning: true };
    const model = vectorModelKey();
    if (model !== null && hasSetting(backfillMarker(model))) return { ok: true, runId: null, alreadyDone: true };
    const run = insertVectorRun.run(now(), model ?? 'local', 'reindex');
    const runId = Number(run.lastInsertRowid);
    reindexRun = { runId };
    runBackfill({ batch, runId })
      .catch(() => {}) // runBackfill records its own failure; keep the chain quiet
      .finally(() => {
        reindexRun = null;
      });
    return { ok: true, runId, alreadyRunning: false };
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
    flushVectors,
    backfillVectors,
    startDownload,
    startReindex,
    vectorInfo,
    lastVectorRun,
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
