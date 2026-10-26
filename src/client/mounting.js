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

/**
 * Run one mount, isolating its failure.
 *
 * `ctx.slots.inject` throws when the slot does not exist on this host, and an
 * exception escaping `apply` marks the entire client bundle as failed: the user
 * sees "plugin failed" and loses every other part too.
 *
 * @param {object} ctx client root context (only `logger` is used)
 * @param {string} label what is being mounted, for the warning
 * @param {Function} run the mount
 * @returns {boolean} whether it mounted
 */
export function safeMount(ctx, label, run) {
  try {
    run();
    return true;
  } catch (error) {
    try {
      ctx?.logger?.warn?.(`[dsh-assistants] ${label} not mounted: ${error?.message ?? String(error)}`);
    } catch {
      // A logger that throws must not defeat the point of this helper.
    }
    return false;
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
