// Mounting helpers with no React and no DOM, so the failure behaviour that matters
// most — "one contribution could not mount, the others still do" — is testable.

// The hero options row is the preferred home: the host owns the workspace and
// agentPreset entries there, while this plugin adds its own entries after them.
// Older hosts expose only the composer row, so keep those names as fallbacks.
export const COMPOSER_SLOTS = Object.freeze([
  'conversation.hero.options',
  'conversation.input.left',
  'conversation.input.dock',
  'conversation.input.overlay',
  'conversation.composer.dock',
  'conversation.input.activity'
]);

/** Prefix used only when the failure really is "this host has no such slot". */
export const SLOT_MISSING = 'slot-missing';

/**
 * Turn a thrown value into something a report can carry: the real message, the
 * first stack frames, and whether this was the one expected failure (no such slot).
 *
 * `ctx.slots.inject` throws when the slot does not exist on this host, and an
 * exception escaping `apply` marks the entire client bundle as failed: the user
 * sees "plugin failed" and loses every other part too.
 *
 * @param {object} ctx client root context (unused; kept for symmetry)
 * @param {string} label what is being mounted, for the warning
 * @param {Function} run the mount
 * @returns {boolean} whether it mounted
 */
export function describeError(error) {
  const message = typeof error?.message === 'string' && error.message !== '' ? error.message : String(error);
  const stack =
    typeof error?.stack === 'string'
      ? error.stack
          .split('\n')
          .slice(1, 4)
          .map((line) => line.trim())
          .join(' | ')
      : '';
  const slotMissing = /not registered|no such slot|unknown slot|slot .*does not exist|is not a slot/i.test(message);
  return { kind: slotMissing ? SLOT_MISSING : 'error', message, stack };
}

export function safeMount(ctx, label, run) {
  try {
    run();
    return { ok: true };
  } catch (error) {
    // The real message matters: "not mounted on this host" hid the actual cause of a
    // failure that had nothing to do with slots.
    const detail = describeError(error);
    // `logger` is not a client service: declaring it in `inject` made the whole
    // dependency list unresolvable and the host refused `locale` and `slots` too.
    // The browser console is the right place for a client warning.
    try {
      // eslint-disable-next-line no-console
      console.warn(
        `[dsh-assistants] ${label} failed (${detail.kind}): ${detail.message}${detail.stack ? ` @ ${detail.stack}` : ''}`
      );
    } catch {
      // A console that throws must not defeat the point of this helper.
    }
    return { ok: false, error: detail };
  }
}

/**
 * Which composer slot exists right now, or null.
 *
 * The probe itself is a mount that registers nothing: `inject` throws for an unknown
 * name, which is exactly the signal needed.
 */
export function pickComposerSlot(ctx, warn = null) {
  for (const name of COMPOSER_SLOTS) {
    try {
      let found = false;
      ctx.slots.inject(name, () => {
        found = true;
        return () => {};
      });
      if (found) return name;
    } catch {
      // Try the next candidate.
    }
  }
  if (warn !== null) {
    // Once per watcher, not once per retry: a missing row must not spam the journal.
    warn(`none of the composer slots exist (${COMPOSER_SLOTS.join(', ')}): the pickers stay off`);
  }
  return null;
}

/** Retry schedule while the page is still booting: about four seconds in total. */
export const COMPOSER_RETRY_DELAYS = Object.freeze([200, 500, 1000, 2000]);

/**
 * Wait for a composer slot instead of asking once.
 *
 * The slot is registered by the chat page, and `apply` runs before it exists — that
 * is how the pickers vanished when another plugin changed the order of things. So the
 * watcher probes now, then on every slot-registry change, then on a backoff schedule,
 * and stops as soon as one candidate answers.
 *
 * @param {object} options
 * @param {object} options.ctx client root context (`slots`)
 * @param {Function} options.onFound `(name) => void`, called once
 * @param {Function} [options.warn] called once if nothing ever appears
 * @param {Function} [options.timer] setTimeout-compatible, for tests
 * @param {Function} [options.clear] clearTimeout-compatible, for tests
 * @param {number[]} [options.delays]
 * @returns {{tried: string[], found: ?string, attempts: number, stop: Function}}
 */
export function watchComposerSlot({
  ctx,
  onFound,
  warn = null,
  timer = setTimeout,
  clear = clearTimeout,
  delays = COMPOSER_RETRY_DELAYS
} = {}) {
  const state = { tried: [...COMPOSER_SLOTS], found: null, attempts: 0 };
  const timers = [];
  const unsubscribes = [];
  let warned = false;
  let stopped = false;

  const attempt = () => {
    if (stopped || state.found !== null) return;
    state.attempts += 1;
    const name = pickComposerSlot(ctx, null);
    if (name === null) return;
    state.found = name;
    stopTimers();
    try {
      onFound?.(name);
    } catch {
      // A failing mount is reported by the caller; the watcher stays quiet.
    }
  };

  function stopTimers() {
    for (const handle of timers.splice(0)) clear(handle);
    for (const off of unsubscribes.splice(0)) {
      try {
        off?.();
      } catch {
        // already gone
      }
    }
  }

  attempt();
  if (state.found === null) {
    // Registry changes are the fastest signal: the chat page registers its row and
    // the watcher hears it before any timer fires.
    for (const name of COMPOSER_SLOTS) {
      try {
        const off = ctx?.slots?.subscribe?.(name, () => attempt());
        if (typeof off === 'function') unsubscribes.push(off);
      } catch {
        // Older registries have no subscribe; the backoff below still works.
      }
    }
    let elapsed = 0;
    for (const delay of delays) {
      elapsed += delay;
      timers.push(
        timer(() => {
          attempt();
          if (state.found === null && !warned && elapsed >= delays.reduce((sum, value) => sum + value, 0)) {
            warned = true;
            warn?.(`none of the composer slots exist (${COMPOSER_SLOTS.join(', ')}): the pickers stay off`);
          }
        }, elapsed)
      );
    }
  }

  return {
    get tried() {
      return state.tried;
    },
    get found() {
      return state.found;
    },
    get attempts() {
      return state.attempts;
    },
    /** Forget a slot that disappeared: the watcher may look for it again. */
    reset() {
      state.found = null;
    },
    stop: stopTimers
  };
}

/**
 * Wait for a keyed node inside a slot (`conversation.chat.node` and its keys).
 *
 * The chat page registers its nodes when it mounts, which can be after this plugin.
 * Asking once is why the assistant header stayed off while the user one worked.
 *
 * @param {object} options `{ctx, slot, accept(entry), onFound(entry), warn, timer, clear, delays}`
 */
export function watchSlotEntry({
  ctx,
  slot,
  accept,
  onFound,
  warn = null,
  timer = setTimeout,
  clear = clearTimeout,
  delays = COMPOSER_RETRY_DELAYS
} = {}) {
  const entriesOf = () => {
    try {
      const list = ctx?.slots?.entries?.(slot);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  let found = null;
  let attempts = 0;
  let stopped = false;
  const timers = [];
  const unsubscribes = [];

  const attempt = () => {
    if (stopped || found !== null) return;
    attempts += 1;
    const entry = entriesOf().find((candidate) => {
      try {
        return accept(candidate) === true;
      } catch {
        return false;
      }
    });
    if (entry === undefined) return;
    found = entry;
    for (const handle of timers.splice(0)) clear(handle);
    try {
      onFound?.(entry);
    } catch {
      // reported by the caller
    }
  };

  attempt();
  if (found === null) {
    try {
      const off = ctx?.slots?.subscribe?.(slot, () => attempt());
      if (typeof off === 'function') unsubscribes.push(off);
    } catch {
      // no subscription in this registry
    }
    let elapsed = 0;
    const total = delays.reduce((sum, value) => sum + value, 0);
    for (const delay of delays) {
      elapsed += delay;
      const isLast = elapsed >= total;
      timers.push(
        timer(() => {
          attempt();
          if (found === null && isLast) warn?.(`no ${slot} entry matched: that header stays off`);
        }, elapsed)
      );
    }
  }

  return {
    get found() {
      return found;
    },
    get attempts() {
      return attempts;
    },
    stop() {
      stopped = true;
      for (const handle of timers.splice(0)) clear(handle);
      for (const off of unsubscribes.splice(0)) {
        try {
          off?.();
        } catch {
          // already gone
        }
      }
    }
  };
}
