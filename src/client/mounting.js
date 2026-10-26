// Mounting helpers with no React and no DOM, so the failure behaviour that matters
// most — "one contribution could not mount, the others still do" — is testable.

// Composer slots, most specific first. This row has been renamed more than once in
// the harness, so the plugin probes the candidates and takes the first that exists
// instead of betting the whole client half on one name.
export const COMPOSER_SLOTS = Object.freeze([
  'conversation.input.dock',
  'conversation.composer.dock',
  'conversation.input.activity',
  'conversation.input.overlay'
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
 * First composer slot this host actually has, or null.
 *
 * The probe itself is a mount that registers nothing: `inject` throws for an
 * unknown name, which is exactly the signal needed.
 */
export function pickComposerSlot(ctx, warn = null) {
  for (const name of COMPOSER_SLOTS) {
    // Probes are silent on purpose: four "not mounted" lines for one missing row
    // would bury the single warning that says what actually happened.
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
  warn?.(`none of the composer slots exist (${COMPOSER_SLOTS.join(', ')}): the pickers stay off`);
  return null;
}
