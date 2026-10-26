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
  assert.deepEqual(Object.keys(payload).sort(), ['assistants', 'defaults', 'rules', 'users']);
});

test('an untouched collection is sent as the host has it, so a save never erases it', () => {
  const payload = fullPayload(baseline, { ...EMPTY_DRAFT, assistants: [] });
  assert.deepEqual(payload.assistants, []);
  assert.equal(payload.users.length, 1);
  assert.equal(payload.rules.users.length, 1);
});
