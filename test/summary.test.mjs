import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SUMMARY_LIMIT,
  bucketKeyFor,
  clampSummary,
  buildFactsMarkdown,
  createSummariser,
  llmMethod,
  routeOf,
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

test('both buckets empty means an error, and the model is never asked', async () => {
  let called = false;
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        called = true;
        yield { type: 'text-delta', text: 'x' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  assert.deepEqual(await summariser.summarise({ forUser: [], aboutUser: [] }), {
    ok: false,
    error: 'empty-buckets'
  });
  assert.equal(called, false, 'no request was made');
});

test('the model receives markdown with both sections, rules first', async () => {
  let sent = null;
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        sent = options.messages;
        yield { type: 'text-delta', text: 'сводка' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  await summariser.summarise({ forUser: [{ text: 'без воды' }], aboutUser: [{ text: 'любит краткость' }] });
  assert.equal(
    sent[1].content,
    '## прочие правила для ассистента\n- без воды\n\n## информация о пользователе\n- любит краткость'
  );
});

test('an empty bucket leaves its section out of the markdown', () => {
  assert.equal(buildFactsMarkdown({ aboutUser: [{ text: 'факт' }] }), '## информация о пользователе\n- факт');
  assert.equal(buildFactsMarkdown({ forUser: [{ text: 'правило' }] }), '## прочие правила для ассистента\n- правило');
  assert.equal(buildFactsMarkdown({ forUser: [], aboutUser: [] }), '');
});

test('available() is true when the service has a callable method, false when it has none', () => {
  assert.equal(createSummariser({ resolveService: () => ({ stream() {} }) }).available(), true);
  assert.equal(createSummariser({ resolveService: () => ({ complete: async () => 'x' }) }).available(), true);
  assert.equal(createSummariser({ resolveService: () => ({}) }).available(), false);
  assert.equal(createSummariser({ resolveService: () => null }).available(), false);
  assert.equal(llmMethod({ chat: async () => '' }), 'chat');
  assert.equal(llmMethod({}), null);
});

test('the route comes from the default model selection, not the service object', () => {
  const service = { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) };
  assert.deepEqual(routeOf(service), { provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(routeOf({}), null, 'the object itself is not a route');
  assert.equal(routeOf(null), null);
  assert.equal(routeOf({ currentSelection: () => null }), null);
  assert.equal(routeOf({ currentSelection: () => ({ provider: 'only-provider' }) }), null, 'half a route is no route');
  assert.equal(
    routeOf({
      currentSelection: () => {
        throw new Error('boom');
      }
    }),
    null
  );
});

test('a summariser with a service but no model route says which one is missing', async () => {
  const summariser = createSummariser({
    resolveService: () => ({ async *stream() { yield { type: 'text-delta', text: 'x' }; } }),
    resolveModel: () => ({})
  });
  assert.deepEqual(await summariser.summarise({ aboutUser: [{ text: 'a' }] }), { ok: false, error: 'model-unavailable' });
});

test('the call goes out with the resolved provider and model', async () => {
  let seen = null;
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        seen = options;
        yield { type: 'text-delta', text: 'сводка' };
      }
    }),
    resolveModel: () => ({ currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) })
  });
  const result = await summariser.summarise({ aboutUser: [{ text: 'факт' }] });
  assert.equal(result.ok, true);
  assert.equal(seen.provider, 'deepseek');
  assert.equal(seen.model, 'deepseek-chat');
});
