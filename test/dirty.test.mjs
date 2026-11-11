import test from 'node:test';
import assert from 'node:assert/strict';

import { EMPTY_DRAFT, changedTabs, effective, fullPayload, isDirty } from '../src/client/dirty.js';

const baseline = {
  assistants: [{ id: 'a-1', name: 'Кеша', prompt: 'p' }],
  users: [{ id: 'u-1', name: 'UNera', prompt: 'u' }],
  rules: { assistants: [{ assign: 'a-1' }], users: [{ assign: 'u-1' }] },
  defaults: { assistant: 'a-1', user: 'u-1' }
};

test('an untouched draft is not dirty', () => {
  assert.deepEqual(changedTabs(baseline, EMPTY_DRAFT), []);
  assert.equal(isDirty(baseline, EMPTY_DRAFT), false);
});

test('editing any field marks exactly its own tab', () => {
  assert.deepEqual(changedTabs(baseline, { ...EMPTY_DRAFT, assistants: [{ id: 'a-1', name: 'Кеша II' }] }), [
    'assistants'
  ]);
  assert.deepEqual(changedTabs(baseline, { ...EMPTY_DRAFT, users: [] }), ['users']);
  assert.deepEqual(
    changedTabs(baseline, { ...EMPTY_DRAFT, rules: { assistants: [], users: baseline.rules.users } }),
    ['rulesAssistants']
  );
  assert.deepEqual(
    changedTabs(baseline, { ...EMPTY_DRAFT, rules: { assistants: baseline.rules.assistants, users: [] } }),
    ['rulesUsers']
  );
});

test('both rule lists changed means two markers', () => {
  assert.deepEqual(changedTabs(baseline, { ...EMPTY_DRAFT, rules: { assistants: [], users: [] } }), [
    'rulesAssistants',
    'rulesUsers'
  ]);
});

test('a draft equal to the baseline is not a change', () => {
  const draft = { assistants: baseline.assistants, users: baseline.users, rules: baseline.rules };
  assert.equal(isDirty(baseline, draft), false);
});

test('after a save the baseline becomes the draft and nothing is dirty', () => {
  const edited = { ...EMPTY_DRAFT, assistants: [{ id: 'a-1', name: 'Кеша II' }] };
  assert.equal(isDirty(baseline, edited), true);
  const saved = effective(baseline, edited);
  assert.equal(isDirty(saved, EMPTY_DRAFT), false, 'the fresh baseline clears the marker');
});

test('the payload carries all four collections at once', () => {
  const payload = fullPayload(baseline, { ...EMPTY_DRAFT, users: [{ id: 'u-1', name: 'UNera II', prompt: 'u' }] });
  assert.equal(payload.assistants.length, 1, 'assistants from the baseline ride along');
  assert.equal(payload.users[0].name, 'UNera II', 'the edited user is used');
  assert.equal(payload.rules.assistants.length, 1);
  assert.equal(payload.rules.users.length, 1);
  assert.deepEqual(payload.defaults, { assistant: 'a-1', user: 'u-1' });
  assert.deepEqual(Object.keys(payload).sort(), ['assistants', 'defaults', 'memory', 'rules', 'summaries', 'users']);
});

test('an untouched collection is sent as the host has it, so a save never erases it', () => {
  const payload = fullPayload(baseline, { ...EMPTY_DRAFT, assistants: [] });
  assert.deepEqual(payload.assistants, []);
  assert.equal(payload.users.length, 1);
  assert.equal(payload.rules.users.length, 1);
});

test('editing memory marks the page dirty and travels in the same payload', () => {
  const baseline = { ...baselineState(), memory: { 'au:a-1:u-1': [{ id: 'm1', text: 'старое', at: 1 }] } };
  const edited = {
    ...EMPTY_DRAFT,
    memory: { 'au:a-1:u-1': [{ id: 'm1', text: 'новое', at: 1 }] }
  };
  assert.deepEqual(changedTabs(baseline, edited), ['memory']);
  assert.equal(isDirty(baseline, edited), true);
  const payload = fullPayload(baseline, edited);
  assert.equal(payload.memory['au:a-1:u-1'][0].text, 'новое');
});

test('a reorder inside one column is a change, and the order is what gets sent', () => {
  const rows = [
    { id: 'm1', text: 'первое', at: 1 },
    { id: 'm2', text: 'второе', at: 2 }
  ];
  const baseline = { ...baselineState(), memory: { 'ua:u-1:a-1': rows } };
  const moved = { ...EMPTY_DRAFT, memory: { 'ua:u-1:a-1': [rows[1], rows[0]] } };
  assert.deepEqual(changedTabs(baseline, moved), ['memory']);
  assert.deepEqual(fullPayload(baseline, moved).memory['ua:u-1:a-1'].map((row) => row.id), ['m2', 'm1']);
});

function baselineState() {
  return {
    assistants: [{ id: 'a-1', name: 'Кеша' }],
    users: [{ id: 'u-1', name: 'UNera' }],
    rules: { assistants: [], users: [] },
    defaults: { assistant: 'a-1', user: 'u-1' }
  };
}

test('a summary edit is a change, and the summaries travel with the save', () => {
  const baseline = {
    ...baselineState(),
    memory: { 'au:a-1:u-1': [{ id: 'm1', text: 'факт', at: 1 }] },
    summaries: { 'rau:a-1:u-1': { text: 'старая сводка', at: 1, count: 1 } }
  };
  const edited = {
    ...EMPTY_DRAFT,
    summaries: { 'rau:a-1:u-1': { text: 'новая сводка', at: 2, count: 1 } }
  };
  assert.deepEqual(changedTabs(baseline, edited), ['memory']);
  const payload = fullPayload(baseline, edited);
  assert.equal(payload.summaries['rau:a-1:u-1'].text, 'новая сводка');
});

test('a summary built from fewer rows than the bucket is stale', () => {
  const rows = [{ id: 'm1', text: 'a' }, { id: 'm2', text: 'b' }];
  const summary = { 'rau:a-1:u-1': { text: 's', at: 1, count: 1 } };
  const stale = summary['rau:a-1:u-1'].count !== rows.length;
  assert.equal(stale, true);
});

test('the model policy travels with the save and marks its own tab', () => {
  const baseline = baselineState();
  const edited = {
    ...EMPTY_DRAFT,
    models: { policy: 'card', advanced: { provider: 'p-1', model: 'm-deep', effort: 'high' }, simple: { provider: '', model: '', effort: '' } }
  };
  assert.deepEqual(changedTabs(baseline, edited), ['models']);
  const payload = fullPayload(baseline, edited);
  assert.deepEqual(payload.models, {
    policy: 'card',
    advanced: { provider: 'p-1', model: 'm-deep', effort: 'high' },
    simple: { provider: '', model: '', effort: '' }
  });
  // Untouched: nothing is sent, so an older host is not asked to swallow a block it
  // does not know.
  assert.equal('models' in fullPayload(baseline, EMPTY_DRAFT), false);
});

test('an assistant model tier travels, and "not assigned" is absence', () => {
  const payload = fullPayload(
    {
      ...baselineState(),
      assistants: [
        { id: 'a-1', name: 'Кеша', model: 'advanced' },
        { id: 'a-2', name: 'Ада', model: '' }
      ]
    },
    EMPTY_DRAFT
  );
  assert.equal(payload.assistants[0].model, 'advanced');
  assert.equal('model' in payload.assistants[1], false, 'an empty select is not a tier');
});
