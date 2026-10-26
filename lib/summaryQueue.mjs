// One recompute per burst, not one per row.
//
// `memory_save` may run several times in a row; asking the model every time is both
// slow and expensive. The queue keeps one timer per summary key and only the last
// request survives.

/**
 * @param {object} options
 * @param {number} [options.delayMs] debounce window
 * @param {Function} [options.timer] setTimeout-compatible, for tests
 * @param {Function} [options.clear] clearTimeout-compatible, for tests
 */
export function createSummaryQueue({ delayMs = 8000, timer = setTimeout, clear = clearTimeout } = {}) {
  const pending = new Map();

  /**
   * @param {string} key summary key
   * @param {Function} run async job; may throw
   */
  function schedule(key, run) {
    if (typeof key !== 'string' || key === '') return;
    const existing = pending.get(key);
    if (existing !== undefined) clear(existing.handle);
    const handle = timer(async () => {
      pending.delete(key);
      try {
        await run();
      } catch {
        // The job is responsible for its own errors; a throw here must not kill the
        // process or the next schedule.
      }
    }, delayMs);
    // Node timers keep the loop alive; the plugin should not.
    if (handle !== null && typeof handle === 'object' && typeof handle.unref === 'function') handle.unref();
    pending.set(key, { handle, run });
  }

  /** Run every pending job now (used by tests and by shutdown). */
  async function flush() {
    const jobs = [...pending.entries()];
    pending.clear();
    for (const [, job] of jobs) {
      clear(job.handle);
      try {
        await job.run();
      } catch {
        // same story as above
      }
    }
  }

  function stop() {
    for (const job of pending.values()) clear(job.handle);
    pending.clear();
  }

  return { schedule, flush, stop, size: () => pending.size };
}
