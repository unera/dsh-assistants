import test from 'node:test';
import assert from 'node:assert/strict';

import { createSummaryQueue } from '../lib/summaryQueue.mjs';

/** A timer stub: nothing fires until the test says so. */
function fakeTimers() {
  let next = 1;
  const jobs = new Map();
  return {
    timer(fn, delay) {
      const id = next++;
      jobs.set(id, { fn, delay });
      return id;
    },
    clear(id) {
      jobs.delete(id);
    },
    fireAll() {
      const all = [...jobs.values()];
      jobs.clear();
      for (const job of all) job.fn();
    },
    get pending() {
      return jobs.size;
    },
    delays() {
      return [...jobs.values()].map((job) => job.delay);
    }
  };
}

test('a burst of writes runs the model once', async () => {
  const timers = fakeTimers();
  const queue = createSummaryQueue({ delayMs: 8000, timer: timers.timer, clear: timers.clear });
  let runs = 0;
  const job = async () => {
    runs += 1;
  };
  queue.schedule('rau:a:u', job);
  queue.schedule('rau:a:u', job);
  queue.schedule('rau:a:u', job);
  assert.equal(queue.size(), 1, 'one pending timer per key');
  assert.deepEqual(timers.delays(), [8000]);
  timers.fireAll();
  await queue.flush();
  assert.equal(runs, 1, 'the last request survived, the earlier ones did not');
});

test('different keys keep their own timers', async () => {
  const timers = fakeTimers();
  const queue = createSummaryQueue({ timer: timers.timer, clear: timers.clear });
  const seen = [];
  queue.schedule('rau:a:u', async () => seen.push('au'));
  queue.schedule('rua:u:a', async () => seen.push('ua'));
  assert.equal(queue.size(), 2);
  await queue.flush();
  await queue.flush();
  assert.deepEqual(seen.sort(), ['au', 'ua']);
});

test('a failing job does not stop the next one or throw', async () => {
  const timers = fakeTimers();
  const queue = createSummaryQueue({ timer: timers.timer, clear: timers.clear });
  let second = false;
  queue.schedule('k1', async () => {
    throw new Error('model fell over');
  });
  queue.schedule('k2', async () => {
    second = true;
  });
  await queue.flush();
  assert.equal(second, true);
});

test('stop drops pending work', async () => {
  const timers = fakeTimers();
  const queue = createSummaryQueue({ timer: timers.timer, clear: timers.clear });
  let ran = false;
  queue.schedule('k', async () => {
    ran = true;
  });
  queue.stop();
  await queue.flush();
  assert.equal(ran, false);
});
