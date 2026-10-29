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
    session_id TEXT PRIMARY KEY,
    seen_at    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    identity   TEXT NOT NULL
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

  const insert = db.prepare(
    `INSERT INTO session_identity (session_id, seen_at, updated_at, identity)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET updated_at = excluded.updated_at, identity = excluded.identity`
  );
  const select = db.prepare('SELECT identity FROM session_identity WHERE session_id = ?');
  const remove = db.prepare('DELETE FROM session_identity WHERE session_id = ?');
  const all = db.prepare('SELECT session_id, seen_at FROM session_identity');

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

  return { file, remember, get, prune, close: () => db.close() };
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
