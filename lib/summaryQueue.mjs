// One recompute per burst, not one per row.
//
// `pair_memory_save` may run several times in a row; asking the model every time is both
// slow and expensive. The queue keeps one timer per summary key and only the last
// request survives. Jobs for one key are also serialized.

/**
 * @param {object} options
 * @param {number} [options.delayMs] debounce window
 * @param {Function} [options.timer] setTimeout-compatible, for tests
 * @param {Function} [options.clear] clearTimeout-compatible, for tests
 */
export function createSummaryQueue({ delayMs = 8000, timer = setTimeout, clear = clearTimeout } = {}) {
  const pending = new Map();
  const running = new Map();

  function execute(key, job) {
    const promise = (async () => {
      try {
        await job();
      } catch {
        // The job is responsible for its own errors; a throw here must not kill the process.
      } finally {
        if (running.get(key) === promise) running.delete(key);
        const next = pending.get(key);
        if (next !== undefined && next.handle === null) {
          pending.delete(key);
          void execute(key, next.run);
        }
      }
    })();
    running.set(key, promise);
    return promise;
  }

  function schedule(key, run) {
    if (typeof key !== 'string' || key === '') return;
    const existing = pending.get(key);
    if (existing?.handle !== null && existing !== undefined) clear(existing.handle);
    if (running.has(key)) {
      // The current job finishes first; run only the newest request afterwards.
      pending.set(key, { handle: null, run });
      return;
    }
    const handle = timer(async () => {
      const job = pending.get(key);
      if (job === undefined || job.handle !== handle) return;
      pending.delete(key);
      await execute(key, job.run);
    }, delayMs);
    if (handle !== null && typeof handle === 'object' && typeof handle.unref === 'function') handle.unref();
    pending.set(key, { handle, run });
  }

  /** Run every pending job now (used by tests and by shutdown). */
  async function flush() {
    while (pending.size > 0 || running.size > 0) {
      if (running.size > 0) {
        await Promise.all([...running.values()]);
        continue;
      }
      const jobs = [...pending.entries()];
      for (const [key, job] of jobs) {
        if (pending.get(key) !== job || running.has(key)) continue;
        pending.delete(key);
        if (job.handle !== null) clear(job.handle);
        await execute(key, job.run);
      }
    }
  }

  function stop() {
    for (const job of pending.values()) {
      if (job.handle !== null) clear(job.handle);
    }
    pending.clear();
  }

  return { schedule, flush, stop, size: () => pending.size };
}
