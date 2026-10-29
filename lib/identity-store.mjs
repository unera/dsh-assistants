// Durable session identity.
//
// The messenger plugin announces a binding before the Session exists, and the
// prompt is assembled inside that creation: the identity has to be answered from
// memory of this process, synchronously. It also has to survive a restart, so the
// memory is a small SQLite table rather than a Map.
//
// Writing and reading are both synchronous on purpose: `ctx.emit` runs listeners in
// the caller's stack, and prompt assembly cannot await.
//
// A row is one binding, not one session: `<session, conversation>`. The channel
// allows one Session to be attached to several conversations at once (a `/session`
// in another topic that names the same id), so a table keyed by session alone
// cannot say which conversation a detach took away — it would mark a session whose
// other conversation is still alive, and leave the real one looking unowned.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS session_binding (
    session_id       TEXT NOT NULL,
    conversation_key TEXT NOT NULL,
    seen_at          INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL,
    identity         TEXT NOT NULL,
    superseded_at    INTEGER,
    PRIMARY KEY (session_id, conversation_key)
  );
  CREATE INDEX IF NOT EXISTS session_binding_seen ON session_binding(seen_at);
  CREATE INDEX IF NOT EXISTS session_binding_conversation
    ON session_binding(conversation_key, superseded_at, updated_at);
`;

/** Rows younger than this are never pruned: the Session may not exist yet. */
const PRUNE_GRACE_MS = 5 * 60 * 1000;

/**
 * Fold a store written by an older version into the pair schema.
 *
 * The older table kept one row per session and had no conversation column of its
 * own — the conversation lived inside the identity blob. Rebuilding it is the only
 * way to change a primary key in SQLite; every existing row is kept.
 */
function migrateLegacy(db, log) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  if (!tables.some((table) => table.name === 'session_identity')) return;
  try {
    const hasColumn = db.prepare('PRAGMA table_info(session_identity)').all()
      .some((column) => column.name === 'conversation_key');
    if (!hasColumn) {
      db.exec('ALTER TABLE session_identity RENAME TO session_identity_legacy');
    } else {
      return;
    }
    db.exec(SCHEMA);
    const legacy = db.prepare('SELECT * FROM session_identity_legacy').all();
    const hasDetach = legacy.length > 0
      && Object.hasOwn(legacy[0], 'superseded_at');
    const insert = db.prepare(
      `INSERT OR REPLACE INTO session_binding
         (session_id, conversation_key, seen_at, updated_at, identity, superseded_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const row of legacy) {
      let conversationKey = '';
      try {
        conversationKey = String(JSON.parse(row.identity)?.conversationKey ?? '');
      } catch {
        conversationKey = '';
      }
      insert.run(
        row.session_id,
        conversationKey,
        Number(row.seen_at),
        Number(row.updated_at),
        row.identity,
        hasDetach && row.superseded_at !== null && row.superseded_at !== undefined
          ? Number(row.superseded_at)
          : null
      );
    }
    db.exec('DROP TABLE session_identity_legacy');
  } catch (error) {
    log?.warn?.(`[dsh-assistants] cannot migrate the identity cache to bindings: ${error.message}`);
  }
}

/**
 * @param {object} options
 * @param {string} options.file database path
 * @param {object} [options.log]
 * @param {Function} [options.now] clock, for tests
 */
export function createIdentityStore({ file, log = null, now = () => Date.now() } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  migrateLegacy(db, log);
  db.exec(SCHEMA);

  const insert = db.prepare(
    `INSERT INTO session_binding
       (session_id, conversation_key, seen_at, updated_at, identity, superseded_at)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT(session_id, conversation_key) DO UPDATE SET
       updated_at = excluded.updated_at,
       identity = excluded.identity,
       superseded_at = NULL`
  );
  const selectNewest = db.prepare(
    `SELECT identity FROM session_binding
     WHERE session_id = ?
     ORDER BY superseded_at IS NULL DESC, updated_at DESC
     LIMIT 1`
  );
  const selectRow = db.prepare(
    `SELECT session_id, conversation_key, seen_at, updated_at, superseded_at, identity
     FROM session_binding
     WHERE session_id = ? AND conversation_key = ?`
  );
  const selectAnyRow = db.prepare(
    `SELECT session_id, conversation_key, seen_at, updated_at, superseded_at, identity
     FROM session_binding
     WHERE session_id = ?
     ORDER BY superseded_at IS NULL DESC, updated_at DESC
     LIMIT 1`
  );
  const detach = db.prepare(
    `UPDATE session_binding SET superseded_at = ?
     WHERE session_id = ? AND conversation_key = ? AND superseded_at IS NULL`
  );
  const detachSession = db.prepare(
    'UPDATE session_binding SET superseded_at = ? WHERE session_id = ? AND superseded_at IS NULL'
  );
  const selectLive = db.prepare(
    `SELECT session_id, conversation_key, updated_at, identity FROM session_binding
     WHERE conversation_key = ? AND superseded_at IS NULL
     ORDER BY updated_at DESC
     LIMIT 1`
  );
  const selectSessions = db.prepare(
    'SELECT DISTINCT session_id FROM session_binding'
  );
  const removeSession = db.prepare('DELETE FROM session_binding WHERE session_id = ?');
  const selectOldestPerSession = db.prepare(
    'SELECT session_id, MIN(seen_at) AS seen_at FROM session_binding GROUP BY session_id'
  );

  const keyOf = (identity) => {
    const key = identity?.conversationKey;
    return typeof key === 'string' ? key : '';
  };

  /**
   * Store what the messenger said about a session in a conversation; a later
   * announcement of the same pair wins, and a re-announced pair is live again.
   */
  function remember(sessionId, identity) {
    const key = String(sessionId ?? '');
    if (key === '' || identity === null || typeof identity !== 'object') return false;
    const at = now();
    try {
      insert.run(key, keyOf(identity), at, at, JSON.stringify(identity));
      return true;
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot store the identity of ${key}: ${error.message}`);
      return false;
    }
  }

  /** The newest stored identity of this session, or null when it was never announced. */
  function get(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return null;
    try {
      const row = selectNewest.get(key);
      if (row === undefined) return null;
      const parsed = JSON.parse(row.identity);
      return parsed !== null && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** One binding as data, including whether the conversation has left it. */
  function status(sessionId, conversationKey = null) {
    const key = String(sessionId ?? '');
    if (key === '') return null;
    try {
      const row = conversationKey === null
        ? selectAnyRow.get(key)
        : selectRow.get(key, String(conversationKey ?? ''));
      if (row === undefined) return null;
      return {
        sessionId: row.session_id,
        conversationKey: row.conversation_key,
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
   * Only that pair is marked: a session attached to another conversation keeps
   * answering for it. The row itself stays, because a scheduled task owning the
   * session still delivers into the chat it was created in, and a later
   * announcement of the same pair revives it.
   *
   * Without a conversation key every binding of the session is detached — that is
   * what a cleared bot-wide mapping means.
   */
  function supersede(sessionId, conversationKey = null) {
    const key = String(sessionId ?? '');
    if (key === '') return false;
    try {
      if (conversationKey === null || conversationKey === undefined) {
        return Number(detachSession.run(now(), key).changes) > 0;
      }
      return Number(detach.run(now(), key, String(conversationKey)).changes) > 0;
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
      const row = selectLive.get(key);
      return row === undefined ? null : row.session_id;
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot tell who owns ${key}: ${error.message}`);
      return null;
    }
  }

  /** Every session the store knows about. */
  function sessions() {
    try {
      return selectSessions.all().map((row) => row.session_id);
    } catch {
      return [];
    }
  }

  /**
   * Drop the bindings of Sessions that are gone. `sessionExists` answers from the
   * session store on disk; a Session younger than the grace window stays, because
   * it may still be in the middle of being created.
   */
  function prune(sessionExists = () => true) {
    let removed = 0;
    try {
      for (const row of selectOldestPerSession.all()) {
        if (now() - Number(row.seen_at) < PRUNE_GRACE_MS) continue;
        let exists = true;
        try {
          exists = sessionExists(row.session_id) === true;
        } catch {
          continue;
        }
        if (exists) continue;
        removeSession.run(row.session_id);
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
    sessions,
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
