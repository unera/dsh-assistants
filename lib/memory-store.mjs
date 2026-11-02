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
import { bucketNameOf } from './buckets.mjs';

/** Special owner values (§1): "not defined" is a fact, not a NULL. */
export const NO_USER = 'u-nouser';
export const NO_ASSISTANT = 'a-nouser';

/** The marker in `settings` that the one-time JSON import has already run. */
export const JSON_MIGRATION_KEY = 'migration:json-memory';

/** Buckets the model can write: the two pair buckets plus the two search-only banks. */
export const WRITABLE_BUCKETS = Object.freeze(['au', 'ua', 'mem', 'an']);

/** Upper bound on how many vectors one semantic query decodes and scores. */
const VECTOR_SCAN_CAP = 2000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS memory (
    id            INTEGER PRIMARY KEY,
    bucket        TEXT NOT NULL CHECK (bucket IN ('au','ua','mem','an')),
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
    archived_at   TEXT,
    ttl_class     TEXT,
    session_id    TEXT,
    seq           INTEGER,
    project       TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS memory_dedupe_user
    ON memory(bucket, user_id, content_hash) WHERE bucket = 'au';
  CREATE UNIQUE INDEX IF NOT EXISTS memory_dedupe_pair
    ON memory(bucket, assistant_id, user_id, content_hash) WHERE bucket = 'ua';
  CREATE INDEX IF NOT EXISTS memory_user
    ON memory(user_id, importance DESC, updated_at DESC);
  CREATE INDEX IF NOT EXISTS memory_pair
    ON memory(user_id, assistant_id, importance DESC, updated_at DESC);
  CREATE INDEX IF NOT EXISTS memory_assistant
    ON memory(assistant_id, importance DESC, updated_at DESC) WHERE bucket = 'an';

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

/**
 * Widen the `memory` bucket CHECK so `mem`/`an` can be stored. The original CHECK
 * `bucket IN ('au','ua','common')` is baked into databases created by earlier
 * builds, and SQLite cannot drop a CHECK, so the table is rebuilt in place. The
 * ids are preserved, so `memory_vec`'s foreign key stays valid; FTS5's
 * external-content index is re-attached with a `rebuild`, then SCHEMA/MIGRATIONS
 * re-create the indexes and triggers that DROP TABLE removed. Idempotent: a table
 * that already allows `mem` is left untouched.
 */
function migrateBucketSchema(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memory'").get();
  if (table === undefined) return;
  // The new CHECK still contains the old literal, so match the exact old ending.
  if (!/bucket IN \('au','ua','common'\)/.test(String(table.sql))) return;
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      CREATE TABLE memory_new (
        id            INTEGER PRIMARY KEY,
        bucket        TEXT NOT NULL CHECK (bucket IN ('au','ua','mem','an')),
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
        archived_at   TEXT,
        ttl_class     TEXT,
        session_id    TEXT,
        seq           INTEGER,
        project       TEXT
      );
      INSERT INTO memory_new
        (id, bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at)
        SELECT id, bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at
        FROM memory;
      DROP TABLE memory;
      ALTER TABLE memory_new RENAME TO memory;
      INSERT INTO memory_fts(memory_fts) VALUES('rebuild');
    `);
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
  // DROP TABLE removed the indexes and triggers; SCHEMA/MIGRATIONS re-create them.
  db.exec(SCHEMA);
  for (const migration of MIGRATIONS) db.exec(migration);
}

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
  if (bucket === 'ua') return 'preference';
  if (bucket === 'mem') return 'memory';
  if (bucket === 'an') return 'note';
  return 'fact';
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
  migrateBucketSchema(db);

  const insertIgnore = db.prepare(
    `INSERT OR IGNORE INTO memory
       (bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at, ttl_class, session_id, seq, project)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
  );
  const insertWithId = db.prepare(
    `INSERT INTO memory
       (id, bucket, assistant_id, user_id, kind, title, body, importance, source, content_hash, created_at, updated_at, archived_at, ttl_class, session_id, seq, project)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const deleteById = db.prepare('DELETE FROM memory WHERE id = ?');
  const updateOwner = db.prepare('UPDATE memory SET user_id = ? WHERE id = ?');
  const updateMerge = db.prepare(
    'UPDATE memory SET title = ?, body = ?, content_hash = ?, created_at = ?, updated_at = ? WHERE id = ?'
  );
  const selectById = db.prepare('SELECT * FROM memory WHERE id = ?');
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
    bucket: bucketNameOf(row.bucket),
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
    archivedAt: row.archived_at,
    ttlClass: row.ttl_class ?? null,
    sessionId: row.session_id ?? null,
    seq: row.seq === null || row.seq === undefined ? null : Number(row.seq),
    project: row.project ?? null
  });

  /**
   * The owner predicate shared by search and list. Scopes:
   *   • au  — the user (facts are shared across assistants);
   *   • ua  — the pair;
   *   • mem — the user (every assistant of that user can see them);
   *   • an  — the assistant alone (reachable with any of its users).
   * `bucket === null` covers all four for the search default. The table alias is
   * parameterised so the FTS branch can run the predicate inside a subquery (the
   * top-level OR would otherwise make FTS5 refuse the MATCH).
   */
  function ownerPredicate({ userId, assistantId, bucket = null, alias = 'm' }) {
    const uid = ownerId(userId);
    const aid = assistantIdOf(assistantId);
    const t = alias;
    if (bucket === 'au') return { sql: `${t}.bucket = 'au' AND ${t}.user_id = ?`, params: [uid] };
    if (bucket === 'ua') return { sql: `${t}.bucket = 'ua' AND ${t}.user_id = ? AND ${t}.assistant_id = ?`, params: [uid, aid] };
    if (bucket === 'mem') return { sql: `${t}.bucket = 'mem' AND ${t}.user_id = ?`, params: [uid] };
    if (bucket === 'an') return { sql: `${t}.bucket = 'an' AND ${t}.assistant_id = ?`, params: [aid] };
    return {
      sql: `((${t}.bucket = 'au' OR ${t}.bucket = 'mem') AND ${t}.user_id = ?) OR (${t}.bucket = 'ua' AND ${t}.user_id = ? AND ${t}.assistant_id = ?) OR (${t}.bucket = 'an' AND ${t}.assistant_id = ?)`,
      params: [uid, uid, aid, aid]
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
    updatedAt = null,
    ttlClass = null,
    sessionId = null,
    seq = null,
    project = null
  }) {
    const body = collapse(text);
    if (body === '') return { ok: false, error: 'text is empty' };
    if (!WRITABLE_BUCKETS.includes(bucket)) return { ok: false, error: 'bucket must be about-user, for-this-user, memory or assistant-notes' };
    const aid = assistantIdOf(assistantId);
    // `an` is assistant-scoped: the writing user is not its owner and is not stored,
    // so a user's private fact can never land in the assistant's own notes.
    const uid = bucket === 'an' ? NO_USER : ownerId(userId);
    const kindValue = typeof kind === 'string' && kind !== '' ? kind : kindForBucket(bucket);
    const titleValue = typeof title === 'string' && title !== '' ? collapse(title).slice(0, 200) : titleOf(body);
    const hash = hashText(body);
    const createdAtValue = createdAt ?? now();
    const updatedAtValue = updatedAt ?? createdAtValue;
    // `mem` carries structured fields; the other buckets leave them NULL.
    const ttlValue = bucket === 'mem' ? (['long', 'medium', 'short'].includes(ttlClass) ? ttlClass : 'long') : null;
    const sessionValue = bucket === 'mem' ? (sessionId ?? null) : null;
    const seqValue = bucket === 'mem' && typeof seq === 'number' && Number.isFinite(seq) ? Math.floor(seq) : null;
    const projectValue = bucket === 'mem' ? (project ?? null) : null;
    try {
      const result = insertIgnore.run(
        bucket, aid, uid, kindValue, titleValue, body, clampImportance(importance), source ?? null,
        hash, createdAtValue, updatedAtValue, ttlValue, sessionValue, seqValue, projectValue
      );
      if (Number(result.changes) === 0) {
        // Dedup applies only to the pair buckets; `mem`/`an` duplicates are expected
        // and must never be collapsed silently.
        if (bucket !== 'au' && bucket !== 'ua') return { ok: false, error: 'could not insert the row' };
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

  /** A row the caller owns: `an` is owned by the assistant, the rest by the user. */
  function ownedRow(rowId, { userId, assistantId } = {}) {
    const row = selectById.get(rowId);
    if (row === undefined) return undefined;
    if (row.bucket === 'an') return row.assistant_id === assistantIdOf(assistantId) ? row : undefined;
    return row.user_id === ownerId(userId) ? row : undefined;
  }

  /** Edit: DELETE + INSERT in one transaction with the same id, so FTS and vectors stay right. */
  function update(id, text, { userId, assistantId } = {}) {
    const rowId = Number(id);
    const body = collapse(text);
    if (body === '') return { ok: false, error: 'text is empty' };
    const existing = ownedRow(rowId, { userId, assistantId });
    if (existing === undefined) return { ok: false, error: `unknown id: ${rowId}` };
    // The assistant's own notes are write-once: search can read them, but the
    // update/forget tools must not rewrite or archive them.
    if (existing.bucket === 'an') return { ok: false, error: 'assistant notes are read-only' };
    const hash = hashText(body);
    try {
      db.exec('BEGIN');
      deleteById.run(rowId);
      insertWithId.run(
        rowId, existing.bucket, existing.assistant_id, existing.user_id, existing.kind,
        titleOf(body), body, Number(existing.importance), existing.source, hash,
        existing.created_at, now(), existing.archived_at, existing.ttl_class, existing.session_id, existing.seq, existing.project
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
  function forget(id, { userId, assistantId } = {}) {
    const rowId = Number(id);
    const existing = ownedRow(rowId, { userId, assistantId });
    if (existing === undefined) return { ok: false, error: `unknown id: ${rowId}` };
    if (existing.bucket === 'an') return { ok: false, error: 'assistant notes are read-only' };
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
   * Read-only keyset page of one search-only bank, newest id first. `after` is the
   * last id of the previous page (exclusive), so a concurrent write cannot shift the
   * window the way OFFSET would. Fetches one extra row to report `hasMore`.
   */
  function listBankRows({ bank, after = null, limit = 25, userId = null, assistantId = null } = {}) {
    const cap = Math.min(100, Math.max(1, Math.floor(Number(limit) || 25)));
    const afterId = after === null || after === undefined || after === '' ? null : Number(after);
    const params = [];
    let sql;
    if (bank === 'mem') {
      sql = "SELECT * FROM memory WHERE bucket = 'mem' AND archived_at IS NULL AND user_id = ?";
      params.push(ownerId(userId));
    } else if (bank === 'an') {
      sql = "SELECT * FROM memory WHERE bucket = 'an' AND archived_at IS NULL AND assistant_id = ?";
      params.push(assistantIdOf(assistantId));
    } else {
      return { rows: [], hasMore: false };
    }
    if (afterId !== null && Number.isFinite(afterId) && afterId > 0) {
      sql += ' AND id < ?';
      params.push(afterId);
    }
    sql += ' ORDER BY id DESC LIMIT ?';
    params.push(cap + 1);
    const rows = db.prepare(sql).all(...params);
    return { rows: rows.slice(0, cap).map(toRow), hasMore: rows.length > cap };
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
    // Bound the scan: at scale a linear pass over every vector is hundreds of
    // milliseconds and hundreds of MB. Keep the newest candidates and log when the
    // cap truncates, so the degradation is visible instead of silent.
    const candidates = db.prepare(
      `SELECT m.*, v.vec, v.dim FROM memory_vec v
         JOIN memory m ON m.id = v.memory_id
        WHERE v.model = ? AND m.archived_at IS NULL AND ${ownerSql}
        ORDER BY m.id DESC LIMIT ?`
    ).all(model, ...ownerParams, VECTOR_SCAN_CAP + 1);
    if (candidates.length > VECTOR_SCAN_CAP) {
      log?.warn?.(`[dsh-assistants] vector scan truncated at ${VECTOR_SCAN_CAP} candidates (${candidates.length} eligible)`);
      candidates.length = VECTOR_SCAN_CAP;
    }
    const scored = [];
    for (const candidate of candidates) {
      let vec;
      try {
        vec = float32Of(candidate.vec);
      } catch (error) {
        // A corrupted BLOB must never crash search: skip the row, log it, degrade.
        log?.warn?.(`[dsh-assistants] skipping corrupted vector for memory ${candidate.id}: ${error.message}`);
        continue;
      }
      if (vec.length !== qdim) continue; // dimension drift from an older model: skip
      scored.push({ row: candidate, score: cosine(qvec, vec) });
    }
    // Deterministic: cosine desc, then the lowest id wins a tie.
    scored.sort((a, b) => b.score - a.score || Number(a.row.id) - Number(b.row.id));
    return scored.slice(0, cap).map((entry) => entry.row);
  }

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
    // FTS5 refuses MATCH when the WHERE has a top-level OR, so the all-buckets
    // predicate runs in a subquery under a different alias.
    const ownerSub = ownerPredicate({ userId, assistantId, bucket, alias: 'm2' });
    const cap = Math.max(0, Math.floor(Number(limit) || 0));
    const normalized = ['auto', 'keyword', 'vector', 'hybrid'].includes(mode) ? mode : 'auto';
    const match = ftsMatch(query);

    const lexical = [];
    if (match !== '') {
      const rows = db.prepare(
        `SELECT m.* FROM memory_fts
           JOIN memory m ON m.id = memory_fts.rowid
          WHERE memory_fts MATCH ? AND m.archived_at IS NULL
            AND m.id IN (SELECT m2.id FROM memory m2 WHERE ${ownerSub.sql})
          ORDER BY bm25(memory_fts, 10.0, 1.0)
          LIMIT ?`
      ).all(match, ...ownerSub.params, cap);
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
        // Search-only banks are never re-owned: `mem` is already user-scoped and `an`
        // is assistant-scoped, so neither belongs to `u-nouser` in the liftable sense.
        if (row.bucket !== 'au' && row.bucket !== 'ua') throw new Error(`unknown id: ${id}`);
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
      // Count only live rows so `indexed` can never exceed `total`.
      indexed = Number(db.prepare(
        'SELECT COUNT(*) AS n FROM memory_vec v JOIN memory m ON m.id = v.memory_id WHERE v.model = ? AND m.archived_at IS NULL'
      ).get(model).n);
      const dim = db.prepare('SELECT dim FROM memory_vec WHERE model = ? LIMIT 1').get(model);
      dimension = dim === undefined || dim.dim === null ? null : Number(dim.dim);
    }
    return { enabled: embedder !== null && embedder !== undefined, model, dimension, indexed, total };
  }

  /** Compact census of every bucket: counts only, never any user/assistant list. */
  function memoryStats() {
    const byBucket = {};
    for (const row of db.prepare('SELECT bucket, COUNT(*) AS n FROM memory WHERE archived_at IS NULL GROUP BY bucket').all()) {
      byBucket[row.bucket] = Number(row.n);
    }
    const count = (sql) => Number(db.prepare(sql).get().n);
    const lastWrite = {};
    for (const bucket of ['au', 'ua', 'mem', 'an']) {
      const row = db.prepare('SELECT MAX(updated_at) AS t FROM memory WHERE bucket = ? AND archived_at IS NULL').get(bucket);
      lastWrite[bucket] = row?.t ?? null;
    }
    let dbSize = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        dbSize += fs.statSync(`${file}${suffix}`).size;
      } catch {
        // a file that does not exist simply contributes nothing
      }
    }
    return {
      rows: {
        'about-user': byBucket.au ?? 0,
        'for-this-user': byBucket.ua ?? 0,
        'memory': byBucket.mem ?? 0,
        'assistant-notes': byBucket.an ?? 0
      },
      distinctUsers: count("SELECT COUNT(DISTINCT user_id) AS n FROM memory WHERE bucket IN ('au','mem') AND archived_at IS NULL"),
      distinctAssistants: count("SELECT COUNT(DISTINCT assistant_id) AS n FROM memory WHERE bucket IN ('ua','an') AND archived_at IS NULL"),
      total: count('SELECT COUNT(*) AS n FROM memory WHERE archived_at IS NULL'),
      archived: count('SELECT COUNT(*) AS n FROM memory WHERE archived_at IS NOT NULL'),
      withVector: count('SELECT COUNT(DISTINCT memory_id) AS n FROM memory_vec'),
      dbSize,
      lastWrite: {
        'about-user': lastWrite.au,
        'for-this-user': lastWrite.ua,
        'memory': lastWrite.mem,
        'assistant-notes': lastWrite.an
      }
    };
  }

  /**
   * The panel's legacy JSON shape, rebuilt from SQLite: `{ 'au:<assistant>:<user>':
   * [{id, text, at}], 'ua:<user>:<assistant>': [...] }`. Ids are strings because the
   * client's `memoryRows` only keeps string ids. Live rows only.
   */
  function memoryMap() {
    const map = {};
    for (const row of db.prepare("SELECT * FROM memory WHERE bucket IN ('au','ua') AND archived_at IS NULL").all()) {
      const key = row.bucket === 'au' ? `au:${row.assistant_id}:${row.user_id}` : `ua:${row.user_id}:${row.assistant_id}`;
      if (map[key] === undefined) map[key] = [];
      map[key].push({ id: String(row.id), text: row.body, at: Date.parse(row.updated_at) });
    }
    return map;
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
      // The done marker means "every live row has a vector for this model". It must
      // not be set when any row was skipped, or the reindex button would answer
      // "already done" forever while some rows stay unindexed.
      if (skipped === 0) setSetting.run(backfillMarker(model), now(), now());
      finishVectorRun.run(now(), indexed, elapsedMs(startedAt), skipped === 0 ? 'ok' : 'partial', 100, runId);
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
    // An explicit download is a retry: forget a previously failed load so the
    // "download" button is not dead until restart.
    embedder.reset?.();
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
    // An explicit reindex always runs: the marker only guards the automatic backfill,
    // and rows written while the embedder was down still need a vector. Also reset a
    // previously failed load so this retry can succeed.
    embedder.reset?.();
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
    memoryStats,
    memoryMap,
    listBankRows,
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
export function parseLegacyKey(key) {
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
