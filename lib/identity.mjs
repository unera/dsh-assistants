// Who is this session talking to, and through what transport?
//
// The plugin only ever learns a session id. Everything else has to come from the
// component that created the session:
//
//   im    → `dshIm.describeConversation(sessionId)` (channel, bot, chat, sender)
//   cron  → a task in the schedule store whose `sessionId` is this session
//   web   → nothing but "this is web", until the person picks in the form
//
// Resolution is deliberately synchronous when it can be: the prompt section is
// assembled synchronously, and a value that arrives after that assembly is a value
// the model never saw. When the IM service answers with a promise, the identity is
// prefetched at session creation and the first assembly may fall back to defaults
// — with one warning, not one per message.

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
 * @param {object} [options.dshIm] the IM service, when the host already has it
 * @param {Function} [options.resolveService] lazy alternative: `() => dshIm | null`.
 *   Preferred over `dshIm`, because at plugin apply time the host may not have
 *   mounted its services yet and an eagerly captured null would stay null forever.
 * @param {object} [options.log]
 * @param {Function} [options.onResolved] called when an async identity is available
 */
export function createIdentityResolver({ home, dshIm = null, resolveService = null, log = null, onResolved = null } = {}) {
  const serviceOf = () => (typeof resolveService === 'function' ? resolveService() : dshIm);
  const cache = new Map();
  const tasks = new Map();
  let scheduleWatcher = null;
  let warnMissingService = false;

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

function fromConversation(sessionId) {
    const service = serviceOf();
    if (service === null || service === undefined || typeof service.describeConversation !== 'function') {
      if (service !== null && service !== undefined) {
        warnOnce(
          log,
          'no-describe-conversation',
          '[dsh-assistants] dshIm has no describeConversation(sessionId); im sessions fall back to defaults'
        );
      }
      return null;
    }
    let answer;
    try {
      answer = service.describeConversation(sessionId);
    } catch (error) {
      warnOnce(log, 'describe-throws', `[dsh-assistants] describeConversation failed: ${error.message}`);
      return null;
    }
    if (answer === null || answer === undefined) return null;
    if (typeof answer.then === 'function') {
      // A promise cannot be awaited inside prompt assembly; the caller prefetches.
      warnMissingService = true;
      answer.then((value) => {
        if (value !== null && value !== undefined) {
          cache.set(String(sessionId), { ...value, transport: transportOf(value) });
          try {
            onResolved?.(String(sessionId));
          } catch (error) {
            warnOnce(log, 'identity-resolved-callback', `[dsh-assistants] async identity callback failed: ${error.message}`);
          }
        }
      }).catch((error) => {
        warnOnce(log, 'describe-rejects', `[dsh-assistants] describeConversation rejected: ${error.message}`);
      });
      return null;
    }
    return { ...answer, transport: transportOf(answer) };
  }

  /**
   * The identity the service can name *right now*, without awaiting anything.
   *
   * Prompt assembly is synchronous; `describeConversation` answers with a promise a
   * prompt cannot wait for. The synchronous variant reads what the IM plugin already
   * has in memory, so an active conversation answers on its very first step.
   */
  function fromConversationSync(sessionId) {
    const service = serviceOf();
    if (service === null || service === undefined || typeof service.describeConversationSync !== 'function') {
      return null;
    }
    let answer;
    try {
      answer = service.describeConversationSync(sessionId);
    } catch (error) {
      warnOnce(log, 'describe-sync-throws', `[dsh-assistants] describeConversationSync failed: ${error.message}`);
      return null;
    }
    if (answer === null || answer === undefined) return null;
    // A promise here would be a contract violation: the caller could not use it.
    if (typeof answer.then === 'function') {
      warnOnce(
        log,
        'describe-sync-promise',
        '[dsh-assistants] describeConversationSync returned a promise; it is ignored'
      );
      return null;
    }
    const described = { ...answer, transport: transportOf(answer) };
    cache.set(String(sessionId), described);
    return described;
  }

  function transportOf(value) {
    const channel = typeof value.channel === 'string' ? value.channel : '';
    if (channel === '' || channel === 'web') return 'web';
    return `im:${channel.replace(/^dsh-/, '')}`;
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

    const described = fromConversationSync(key);
    if (described !== null) return toContext(described, key);

    const conversation = fromConversation(key);
    if (conversation !== null) {
      cache.set(key, conversation);
      return toContext(conversation, key);
    }

    if (warnMissingService) {
      warnOnce(
        log,
        'async-identity',
        '[dsh-assistants] the IM service answers asynchronously; the identity is prefetched at session creation'
      );
      warnMissingService = false;
    }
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
      threadId: threadOf(value.conversationKey),
      senderId: value.senderId ?? null,
      conversation: value.conversationKey ?? null,
      title: value.chatTitle ?? '',
      sessionId
    };
  }

  /** Fire-and-forget warm-up so the first assembly has something to read. */
  function prefetch(sessionId) {
    const key = String(sessionId ?? '');
    if (key === '' || cache.has(key) || tasks.has(key)) return;
    fromConversation(key);
  }

  return {
    resolveSync,
    prefetch,
    forget(sessionId) {
      cache.delete(String(sessionId ?? ''));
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
