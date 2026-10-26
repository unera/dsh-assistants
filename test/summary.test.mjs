import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SUMMARY_LIMIT,
  bucketKeyFor,
  clampSummary,
  createSummariser,
  summaryKeyFor,
  summaryMessages
} from '../lib/summary.mjs';

test('the summary keys sit beside the buckets they summarise', () => {
  assert.equal(summaryKeyFor('au', 'a-kesha', 'u-unera'), 'rau:a-kesha:u-unera');
  assert.equal(summaryKeyFor('ua', 'a-kesha', 'u-unera'), 'rua:u-unera:a-kesha');
  assert.equal(bucketKeyFor('au', 'a-kesha', 'u-unera'), 'au:a-kesha:u-unera');
  assert.equal(bucketKeyFor('ua', 'a-kesha', 'u-unera'), 'ua:u-unera:a-kesha');
  assert.equal(summaryKeyFor('xx', 'a', 'u'), null);
});

test('a long answer is cut on a sentence boundary, not mid-word', () => {
  const text = `${'Первое предложение. '.repeat(60)}Хвост.`;
  const clamped = clampSummary(text, 200);
  assert.ok(clamped.length <= 201, `length ${clamped.length}`);
  assert.match(clamped, /\.$/);
  assert.equal(clampSummary('Коротко.', 200), 'Коротко.');
  assert.equal(clampSummary('   ', 200), '');
  assert.ok(clampSummary('x'.repeat(3000)).length <= SUMMARY_LIMIT + 1);
});

test('the model prompt carries the facts and the limit', () => {
  const messages = summaryMessages({ rows: [{ text: 'любит краткость' }, 'живёт в Германии'], limit: 1200 });
  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /1200/);
  assert.match(messages[1].content, /- любит краткость\n- живёт в Германии/);
});

test('without the llm service the summariser says so instead of guessing', async () => {
  const summariser = createSummariser({ resolveService: () => null });
  assert.equal(summariser.available(), false);
  assert.deepEqual(await summariser.summarise({ rows: [{ text: 'x' }] }), { ok: false, error: 'llm-unavailable' });
});

test('a model answer becomes the summary, clamped', async () => {
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        yield { type: 'text-delta', text: 'UNera любит краткость. ' };
        yield { type: 'text-delta', text: 'Живёт в Германии.' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  assert.equal(summariser.available(), true);
  const result = await summariser.summarise({ rows: [{ text: 'x' }] });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'UNera любит краткость. Живёт в Германии.');
});

test('an empty bucket needs no model at all', async () => {
  const summariser = createSummariser({ resolveService: () => null });
  assert.deepEqual(await summariser.summarise({ rows: [] }), { ok: true, text: '' });
});
