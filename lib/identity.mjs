// Who is this session talking to, and through what transport?
//
// The plugin only ever learns a session id. The messenger is the one that creates
// IM sessions, and it announces the conversation a session is about to be bound to
// — via the `dsh-im/session-pre-bind` event — *before* the Session exists. This
// resolver reads those announcements back from a small durable store, so prompt
// assembly can answer synchronously and the answer survives a restart.
//
//   im    → a row written from the `dsh-im/session-pre-bind` event
//   cron  → a task in the schedule store whose `sessionId` is this session
//   web   → nothing (unknown), until the person picks in the form
//
// There are deliberately no calls to the IM service here: a binding is pushed to us,
// not pulled on demand.

import fs from 'node:fs';
import path from 'node:path';

const WARN_ONCE = new Set();

// `web` is a fact, not a default: the host reports it, or the IM service names it.
// A session nobody could place gets `unknown`, and the log says so — a silent `web`
// is how an unplaceable IM session ended up claimed by a `transport=web` rule.
export const UNKNOWN_TRANSPORT = 'unknown';

function warnOnce(log, key, message) {
  if (WARN_ONCE.has(key)) return;
  WARN_ONCE.add(key);
  log?.warn?.(message);
}

/** Walk arbitrary JSON looking for objects that name a session. */
function collectTasks(node, out, depth = 0) {
  if (depth > 6 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const entry of node) collectTasks(entry, out, depth + 1);
    return;
  }
  const sessionId = node.sessionId ?? node.session_id;
  if (typeof sessionId === 'string' && sessionId !== '') {
    out.set(sessionId, {
      id: typeof node.id === 'string' ? node.id : sessionId,
      title: typeof node.title === 'string' ? node.title : '',
      owner: typeof node.owner === 'string' ? node.owner : null,
      prompt: typeof node.prompt === 'string' ? node.prompt : ''
    });
  }
  for (const value of Object.values(node)) collectTasks(value, out, depth + 1);
}

/**
 * @param {object} options
 * @param {string} options.home DSH home
 * @param {object} [options.identityStore] the durable store the `session-pre-bind`
 *   event writes into; without it only cron sessions resolve and IM sessions are
 *   `unknown`.
 * @param {object} [options.log]
 * @param {Function} [options.onResolved] called when an announcement lands for a
 *   session, so a cached resolution and the permission that followed it can be
 *   recomputed.
 */
export function createIdentityResolver({ home, log = null, onResolved = null, identityStore = null } = {}) {
  const cache = new Map();
  const tasks = new Map();
  let scheduleWatcher = null;

  const scheduleFile = path.join(home, 'storages', 'schedule.json');

  function loadSchedule() {
    try {
      const parsed = JSON.parse(fs.readFileSync(scheduleFile, 'utf8'));
      tasks.clear();
      collectTasks(parsed, tasks);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        warnOnce(log, 'schedule-read', `[dsh-assistants] cannot read the schedule store: ${error.message}`);
      }
    }
  }

  function watchSchedule() {
    if (scheduleWatcher !== null) return;
    try {
      scheduleWatcher = fs.watch(path.dirname(scheduleFile), (_event, changed) => {
        if (changed !== null && path.basename(scheduleFile) !== String(changed)) return;
        loadSchedule();
      });
      scheduleWatcher.unref?.();
    } catch {
      // The schedule store is optional; without it cron sessions resolve by defaults.
    }
  }

  loadSchedule();
  watchSchedule();

  /** `group:<chat>:<thread>` carries the topic; a direct chat has none. */
  function threadOf(conversationKey) {
    if (typeof conversationKey !== 'string') return null;
    const parts = conversationKey.split(':');
    if (parts.length < 3) return null;
    return parts[2] === '' ? null : parts[2];
  }

  /** The durable store, asked for the same session under both spellings. */
  function storedIdentity(sessionId) {
    if (identityStore === null || identityStore === undefined) return null;
    const key = String(sessionId ?? '');
    if (key === '') return null;
    return identityStore.get(key)
      ?? identityStore.get(/^session-/.test(key) ? key.slice('session-'.length) : `session-${key}`);
  }

  /** Context for the rules: transport plus whatever the source knows. */
  function resolveSync(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '') return { transport: UNKNOWN_TRANSPORT, conversation: null };

    const cached = cache.get(key);
    if (cached !== undefined) return toContext(cached, key);

    const task = tasks.get(key);
    if (task !== undefined) {
      return {
        transport: 'cron',
        botId: null,
        groupId: null,
        chatId: null,
        senderId: task.owner,
        conversation: `cron:${task.id}`,
        title: task.title,
        task
      };
    }

    const stored = storedIdentity(key);
    if (stored !== null) return toContext(stored, key);

    warnOnce(
      log,
      `unknown-identity:${key}`,
      `[dsh-assistants] session=${key} could not determine the session parameters ` +
        '(transport, bot, chat): rules on transport, bot_id, group_id and thread_id ' +
        'cannot match, so only the defaults apply'
    );
    return { transport: UNKNOWN_TRANSPORT, botId: null, groupId: null, chatId: null, senderId: null, conversation: null };
  }

  function toContext(value, sessionId) {
    return {
      transport: value.transport ?? UNKNOWN_TRANSPORT,
      botId: value.botId ?? null,
      groupId: value.chatId ?? null,
      chatId: value.conversationKey ?? null,
      threadId: value.threadId ?? threadOf(value.conversationKey),
      senderId: value.senderId ?? null,
      conversation: value.conversationKey ?? null,
      title: value.chatTitle ?? '',
      sessionId
    };
  }

  return {
    /**
     * The messenger announced this binding before the Session existed. Store it for
     * this process and the next; no lookup is needed later, because prompt assembly
     * runs right after the announcement.
     */
    remember(sessionId, identity) {
      const key = String(sessionId ?? '');
      if (key === '' || identity === null || typeof identity !== 'object') return false;
      const transport = typeof identity.transport === 'string' && identity.transport !== ''
        ? identity.transport
        : typeof identity.channel === 'string' && identity.channel !== ''
          ? `im:${identity.channel.replace(/^dsh-/, '')}`
          : UNKNOWN_TRANSPORT;
      const record = { ...identity, transport };
      identityStore?.remember?.(key, record);
      cache.set(key, record);
      try {
        onResolved?.(key);
      } catch {
        // a host callback must not break the announcement
      }
      return true;
    },
    resolveSync,
    forget(sessionId) {
      cache.delete(String(sessionId ?? ''));
    },
    /**
     * The conversation left this session; a scheduled task that owns the session
     * keeps delivering where it always did, but the conversation has a new owner.
     * Only the pair `(session, conversation)` is detached — a session still
     * attached to another conversation keeps answering for it.
     */
    supersede(sessionId, conversationKey = null) {
      const key = String(sessionId ?? '');
      if (key === '') return false;
      const conversation = typeof conversationKey === 'string' && conversationKey !== ''
        ? conversationKey
        : null;
      const stored = identityStore?.supersede?.(key, conversation) === true;
      const alternate = /^session-/.test(key) ? key.slice('session-'.length) : `session-${key}`;
      const storedAlternate = identityStore?.supersede?.(alternate, conversation) === true;
      if (stored || storedAlternate) {
        cache.delete(key);
        cache.delete(alternate);
      }
      return stored || storedAlternate;
    },
    /** Which session owns a conversation right now, or null when nobody does. */
    ownerOf(conversationKey) {
      const key = String(conversationKey ?? '');
      if (key === '') return null;
      return identityStore?.owner?.(key) ?? null;
    },
    /** Exposed for the diag route. */
    scheduleTasks() {
      return new Map(tasks);
    },
    stop() {
      try {
        scheduleWatcher?.close();
      } catch {
        // already closed
      }
      scheduleWatcher = null;
    }
  };
}
