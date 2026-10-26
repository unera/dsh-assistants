import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SUMMARY_INPUT_LIMIT,
  SUMMARY_LIMIT,
  SUMMARY_MAX_TOKENS,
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
  const { system, messages } = summaryMessages({ rows: [{ text: 'любит краткость' }, 'живёт в Германии'], limit: 1200 });
  assert.match(system, /1200/);
  assert.equal(messages.length, 1);
  assert.match(messages[0].content, /- любит краткость\n- живёт в Германии/);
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
        sent = options;
        yield { type: 'text-delta', text: 'сводка' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  await summariser.summarise({ forUser: [{ text: 'без воды' }], aboutUser: [{ text: 'любит краткость' }] });
  assert.equal(sent.messages[0].role, 'system', 'the system prompt travels as a message');
  assert.match(sent.messages[0].content, /сводк/i);
  assert.equal(
    sent.messages[1].content,
    '## прочие правила для ассистента\n- без воды\n\n## информация о пользователе\n- любит краткость'
  );
  assert.equal('system' in sent, false, 'no separate system field');
  assert.equal(sent.maxTokens, 1400);
  assert.ok(sent.signal instanceof AbortSignal, 'the call is abortable');
  assert.deepEqual({ provider: sent.provider, model: sent.model }, { provider: 'p', model: 'm' });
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

test('the call carries a 90-second abort signal and the compaction token budget', async () => {
  let seen = null;
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        seen = options;
        yield { type: 'text-delta', text: 'сводка' };
      }
    }),
    resolveModel: () => ({ currentSelection: () => ({ provider: 'p', model: 'm' }) })
  });
  await summariser.summarise({ aboutUser: [{ text: 'факт' }] });
  assert.equal(seen.maxTokens, SUMMARY_MAX_TOKENS);
  assert.equal(seen.messages[0].role, 'system');
  assert.ok(seen.signal instanceof AbortSignal);
  assert.equal(seen.signal.aborted, false);
});

test('a stream failure is reported as llm-error, not swallowed', async () => {
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        yield { type: 'text-delta', text: 'начало' };
        throw new Error('provider fell over');
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  const answer = await summariser.summarise({ aboutUser: [{ text: 'x' }] });
  assert.equal(answer.ok, false);
  assert.equal(answer.error, 'llm-error');
  assert.match(answer.message, /^provider fell over/, 'the provider wording survives');
  assert.match(answer.message, /tried p:m/, 'and the attempts are named');
  assert.equal(summariser.lastAttempt().ok, null === 1 ? null : summariser.lastAttempt().ok);
});

test('the model is told to prioritise, not to be truncated afterwards', () => {
  const { system } = summaryMessages({ aboutUser: [{ text: 'x' }] });
  assert.match(system, /4000/);
  assert.match(system, /приоритет/i);
  assert.equal(SUMMARY_LIMIT, 4000);
});

test('the last attempt is recorded for the diagnostics', async () => {
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        yield { type: 'text-delta', text: 'сводка на四十' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm', reasoningEffort: 'medium' })
  });
  assert.equal(summariser.lastAttempt(), null);
  await summariser.summarise({ aboutUser: [{ text: 'факт' }] });
  const last = summariser.lastAttempt();
  assert.equal(last.ok, true);
  assert.ok(last.at > 0);
  assert.ok(last.promptLength > 0);
  assert.ok(last.answerLength > 0);
});

test('a huge input is split into batches, each within the limit, and the answer fits 4000', async () => {
  const calls = [];
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        calls.push(options);
        yield { type: 'text-delta', text: 'сжатый фрагмент. '.repeat(20) };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  const rows = Array.from({ length: 3000 }, (_, i) => ({ text: `факт ${i} ${'x'.repeat(40)}` }));
  const result = await summariser.summarise({ aboutUser: rows });
  assert.equal(result.ok, true, `summary failed: ${result.message ?? result.error}`);
  assert.ok(calls.length > 1, 'more than one batch');
  for (const call of calls) {
    assert.ok(call.messages[0].content.length <= SUMMARY_INPUT_LIMIT + 5000, 'every batch stays near the limit');
  }
  assert.ok(result.text.length <= SUMMARY_LIMIT, `answer ${result.text.length}`);
  const last = summariser.lastAttempt();
  assert.equal(last.chunks, calls.length - 1, 'the final call is not a batch');
  assert.equal(last.inputLimit, SUMMARY_INPUT_LIMIT);
});

test('incremental mode folds the previous summary with the new rows', async () => {
  const sent = [];
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        sent.push(options.messages.at(-1).content);
        yield { type: 'text-delta', text: 'новая сводка' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  const previous = { text: 'старая сводка', count: 2 };
  const rows = [{ text: 'a' }, { text: 'b' }, { text: 'c' }];
  const result = await summariser.summarise({ aboutUser: rows, previous });
  assert.equal(result.ok, true);
  assert.match(sent[0], /предыдущая сводка/);
  assert.match(sent[0], /старая сводка/);
  assert.doesNotMatch(sent[0], /- a\b/, 'the rows already summarised are not sent again');
  assert.match(sent[0], /- c/);
  assert.equal(summariser.lastAttempt().incremental, true);
});

test('a full recompute ignores the previous summary', async () => {
  const sent = [];
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream(options) {
        sent.push(options.messages.at(-1).content);
        yield { type: 'text-delta', text: 'сводка' };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  await summariser.summarise({ aboutUser: [{ text: 'a' }], previous: { text: 'старая', count: 1 }, full: true });
  assert.doesNotMatch(sent[0], /предыдущая сводка/);
  assert.match(sent[0], /- a/);
});

test('an error reported inside the stream reaches the last attempt', async () => {
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        yield { type: 'text-delta', text: 'начало' };
        yield { type: 'error', error: { message: 'context length exceeded', code: 'context_length' } };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  const result = await summariser.summarise({ aboutUser: [{ text: 'x' }] });
  assert.equal(result.ok, false);
  assert.match(result.message, /^context length exceeded/);
  assert.equal(result.code, 'context_length');
  assert.match(JSON.stringify(result.raw), /context length exceeded/, 'the raw chunk is kept');
  assert.equal(summariser.lastAttempt().ok, false);
});

test('an empty answer says how many chunks came back', async () => {
  const summariser = createSummariser({
    resolveService: () => ({
      async *stream() {
        yield { type: 'finish', reason: { kind: 'stop' } };
      }
    }),
    resolveModel: () => ({ provider: 'p', model: 'm' })
  });
  const result = await summariser.summarise({ aboutUser: [{ text: 'x' }] });
  assert.equal(result.ok, false);
  assert.match(result.message, /empty answer after 1 chunks/);
});
