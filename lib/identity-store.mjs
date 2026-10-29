// Durable session identity.
//
// The messenger plugin announces a binding before the Session exists, and the
// prompt is assembled inside that creation: the identity has to be answered from
// memory of this process, synchronously. It also has to survive a restart, so the
// memory is a small SQLite table rather than a Map.
//
// Writing and reading are both synchronous on purpose: `ctx.emit` runs listeners in
// the caller's stack, and prompt assembly cannot await.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS session_identity (
    session_id    TEXT PRIMARY KEY,
    seen_at       INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    identity      TEXT NOT NULL,
    superseded_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS session_identity_seen ON session_identity(seen_at);
`;

/** Rows younger than this are never pruned: the Session may not exist yet. */
const PRUNE_GRACE_MS = 5 * 60 * 1000;

/**
 * @param {object} options
 * @param {string} options.file database path
 * @param {object} [options.log]
 * @param {Function} [options.now] clock, for tests
 */
export function createIdentityStore({ file, log = null, now = () => Date.now() } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // Installations created before the detach event have rows but no column for it:
  // add the column in place, keeping every row that is already there.
  const columns = db.prepare('PRAGMA table_info(session_identity)').all();
  if (!columns.some((column) => column.name === 'superseded_at')) {
    db.exec('ALTER TABLE session_identity ADD COLUMN superseded_at INTEGER');
  }

  const insert = db.prepare(
    `INSERT INTO session_identity (session_id, seen_at, updated_at, identity, superseded_at)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT(session_id) DO UPDATE SET
       updated_at = excluded.updated_at,
       identity = excluded.identity,
       superseded_at = NULL`
  );
  const select = db.prepare('SELECT identity FROM session_identity WHERE session_id = ?');
  const selectRow = db.prepare(
    'SELECT session_id, seen_at, updated_at, superseded_at, identity FROM session_identity WHERE session_id = ?'
  );
  const remove = db.prepare('DELETE FROM session_identity WHERE session_id = ?');
  const all = db.prepare('SELECT session_id, seen_at FROM session_identity');
  const detach = db.prepare(
    'UPDATE session_identity SET superseded_at = ? WHERE session_id = ? AND superseded_at IS NULL'
  );
  const live = db.prepare(
    'SELECT session_id, updated_at, identity FROM session_identity WHERE superseded_at IS NULL'
  );

  /** Store what the messenger said about a session; later announcements win. */
  function remember(sessionId, identity) {
    const key = String(sessionId ?? '');
    if (key === '' || identity === null || typeof identity !== 'object') return false;
    const at = now();
    try {
      insert.run(key, at, at, JSON.stringify(identity));
      return true;
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot store the identity of ${key}: ${error.message}`);
      return false;
    }
  }

  /** The stored identity, or null when this session was never announced. */
  function get(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return null;
    try {
      const row = select.get(key);
      if (row === undefined) return null;
      const parsed = JSON.parse(row.identity);
      return parsed !== null && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** The whole row, including whether the conversation has left it. */
  function status(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return null;
    try {
      const row = selectRow.get(key);
      if (row === undefined) return null;
      return {
        sessionId: row.session_id,
        seenAt: Number(row.seen_at),
        updatedAt: Number(row.updated_at),
        supersededAt: row.superseded_at === null || row.superseded_at === undefined
          ? null
          : Number(row.superseded_at),
        identity: JSON.parse(row.identity)
      };
    } catch {
      return null;
    }
  }

  /**
   * The conversation left this session.
   *
   * The row stays. A scheduled task that owns the session still has to deliver into
   * the chat the session was created in, and the session still knows which
   * conversation it belongs to; what changes is that it no longer *owns* that
   * conversation — `owner()` answers who does, and a later announcement revives
   * the row.
   */
  function supersede(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return false;
    try {
      return Number(detach.run(now(), key).changes) > 0;
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot detach ${key} from its conversation: ${error.message}`);
      return false;
    }
  }

  /** The session that owns a conversation right now, or null when nobody does. */
  function owner(conversationKey) {
    const key = String(conversationKey ?? '');
    if (key === '') return null;
    try {
      let best = null;
      for (const row of live.all()) {
        let parsed;
        try {
          parsed = JSON.parse(row.identity);
        } catch {
          continue;
        }
        if (parsed?.conversationKey !== key) continue;
        if (best === null || Number(row.updated_at) >= Number(best.updated_at)) best = row;
      }
      return best === null ? null : best.session_id;
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot tell who owns ${key}: ${error.message}`);
      return null;
    }
  }

  /**
   * Drop rows whose Session is gone. `sessionExists` answers from the session
   * store on disk; rows younger than the grace window stay, because the Session
   * they describe may still be in the middle of being created.
   */
  function prune(sessionExists = () => true) {
    let removed = 0;
    try {
      for (const row of all.all()) {
        if (now() - Number(row.seen_at) < PRUNE_GRACE_MS) continue;
        let exists = true;
        try {
          exists = sessionExists(row.session_id) === true;
        } catch {
          continue;
        }
        if (exists) continue;
        remove.run(row.session_id);
        removed += 1;
      }
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot prune the identity cache: ${error.message}`);
    }
    return removed;
  }

  return {
    file,
    remember,
    get,
    status,
    supersede,
    owner,
    prune,
    close: () => db.close()
  };
}

/** Whether a session directory exists under the host's session store. */
export function createSessionFileCheck({ home } = {}) {
  const root = path.join(home ?? '', 'sessions');
  return function sessionExists(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return false;
    let workspaces = [];
    try {
      workspaces = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    } catch {
      return true;
    }
    for (const workspace of workspaces) {
      if (fs.existsSync(path.join(root, workspace.name, key))) return true;
    }
    return false;
  };
}
