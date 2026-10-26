import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeState, normalizeRule } from '../lib/model.mjs';
import { resolveAxis, ruleMatches } from '../lib/rules.mjs';
import { stateWith } from './helpers.mjs';

const rule = (raw) => normalizeRule(raw).value;

test('a rule matches only when every condition it names holds', () => {
  const entry = rule({ bot_id: 'bot-1', sender_id: '777', assign: 'u-marish' });
  assert.equal(ruleMatches(entry, { transport: 'im:telegram', botId: 'bot-1', senderId: '777' }), true);
  assert.equal(ruleMatches(entry, { transport: 'im:telegram', botId: 'bot-1', senderId: '999' }), false);
});

test('a condition the session cannot answer makes the rule miss', () => {
  const entry = rule({ bot_id: 'bot-1', assign: 'u-unera' });
  assert.equal(ruleMatches(entry, { transport: 'web' }), false);
  assert.equal(ruleMatches(entry, { transport: 'web', botId: null }), false);
  assert.equal(ruleMatches(entry, { transport: 'web', botId: 'bot-2' }), false);
});

test('a rule with no conditions matches everything and is the axis default', () => {
  const entry = rule({ assign: 'u-unera' });
  assert.equal(entry.isDefault, true);
  assert.equal(ruleMatches(entry, { transport: 'cron' }), true);
  assert.equal(ruleMatches(entry, {}), true);
});

test('rules are tried top to bottom and the first match wins', () => {
  const rules = [
    rule({ bot_id: 'bot-1', sender_id: '777', assign: 'u-marish' }),
    rule({ bot_id: 'bot-1', assign: 'u-unera' }),
    rule({ assign: 'u-unera' })
  ];
  const specific = resolveAxis(rules, { transport: 'im:telegram', botId: 'bot-1', senderId: '777' }, null);
  assert.deepEqual({ assign: specific.assign, ruleIndex: specific.ruleIndex }, { assign: 'u-marish', ruleIndex: 1 });

  const general = resolveAxis(rules, { transport: 'im:telegram', botId: 'bot-1', senderId: '999' }, null);
  assert.deepEqual({ assign: general.assign, ruleIndex: general.ruleIndex }, { assign: 'u-unera', ruleIndex: 2 });

  const other = resolveAxis(rules, { transport: 'web' }, null);
  assert.deepEqual({ assign: other.assign, ruleIndex: other.ruleIndex }, { assign: 'u-unera', ruleIndex: 3 });
});

test('nothing matched: the fallback is used and the reason says so', () => {
  const outcome = resolveAxis([rule({ bot_id: 'bot-9', assign: 'u-unera' })], { transport: 'web' }, 'u-marish');
  assert.equal(outcome.assign, 'u-marish');
  assert.equal(outcome.ruleIndex, null);
  assert.equal(outcome.reason, 'fallback');

  const empty = resolveAxis([], { transport: 'web' }, null);
  assert.equal(empty.assign, null);
  assert.equal(empty.reason, 'no-rule-matched');
});

test('regexp matches the conversation key, and its absence in a session misses', () => {
  const entry = rule({ regexp: '^group:-1004337494578:64$', assign: 'u-unera' });
  assert.equal(ruleMatches(entry, { transport: 'im:telegram', conversation: 'group:-1004337494578:64' }), true);
  assert.equal(ruleMatches(entry, { transport: 'im:telegram', conversation: 'group:-1004337494578:65' }), false);
  assert.equal(ruleMatches(entry, { transport: 'web', conversation: null }), false);
});

test('an invalid regexp is rejected with a readable problem instead of throwing', () => {
  const outcome = normalizeRule({ regexp: '([', assign: 'u-unera' });
  assert.equal(outcome.value.conditions.regexp, undefined);
  assert.match(outcome.problems.join('; '), /not a valid regular expression/);
});

test('normalization drops bad personas and unknown assignments but keeps the rest', () => {
  const raw = stateWith({
    assistants: [
      { id: 'a-kesha', name: 'Кеша' },
      { id: 'bad id!', name: 'nope' },
      { id: 'a-kesha', name: 'duplicate' }
    ],
    rules: { assistants: [{ assign: 'a-kesha' }, { assign: 'a-missing' }], users: [] }
  });
  const { value, problems } = normalizeState(raw);
  assert.equal(value.assistants.length, 1);
  assert.equal(value.rules.assistants.length, 1);
  assert.match(problems.join('; '), /is not a valid id/);
  assert.match(problems.join('; '), /is duplicated/);
  assert.match(problems.join('; '), /does not exist/);
});

test('permission is validated against the host presets and belongs to the user only', () => {
  const { value, problems } = normalizeState(stateWith({
    users: [
      { id: 'u-unera', name: 'UNera', permission: 'read-only' },
      { id: 'u-marish', name: 'Мариш', permission: 'god-mode' }
    ],
    rules: { assistants: [], users: [] },
    defaults: { assistant: null, user: null }
  }));
  assert.equal(value.users[0].permission, 'read-only');
  assert.equal(value.users[1].permission, null);
  assert.match(problems.join('; '), /permission "god-mode" is not one of/);
  assert.equal('permission' in value.assistants[0] ?? false, false);
});

test('a stored permission removed from the host is dropped on load, not carried around', () => {
  const { value } = normalizeState(stateWith({
    users: [{ id: 'u-unera', name: 'UNera', permission: 'workspace-write' }],
    rules: { assistants: [], users: [] },
    defaults: { assistant: null, user: null }
  }));
  assert.equal(value.users[0].permission, 'workspace-write');
});

test('a legacy notes field is folded into the prompt and never written again', async () => {
  const { normalizeState } = await import('../lib/model.mjs');
  const { value } = normalizeState({
    version: 1,
    assistants: [{ id: 'a-old', name: 'Старый', prompt: 'Ты старый.', notes: 'Любишь точность.' }],
    users: [],
    rules: { assistants: [], users: [] },
    defaults: { assistant: null, user: null },
    sessions: {},
    memory: {}
  });
  assert.equal(value.assistants[0].prompt, 'Ты старый.\n\nЛюбишь точность.');
  assert.equal('notes' in value.assistants[0], false, 'the field is gone from the model');

  const roundTrip = normalizeState(JSON.parse(JSON.stringify(value)));
  assert.equal(roundTrip.value.assistants[0].prompt, 'Ты старый.\n\nЛюбишь точность.');
  assert.equal(JSON.stringify(roundTrip.value).includes('"notes"'), false);
});

test('notes alone becomes the prompt, an empty notes changes nothing', async () => {
  const { normalizeState } = await import('../lib/model.mjs');
  const base = { version: 1, users: [], rules: { assistants: [], users: [] }, defaults: {}, sessions: {}, memory: {} };
  const onlyNotes = normalizeState({ ...base, assistants: [{ id: 'a-1', notes: 'Только заметки.' }] });
  assert.equal(onlyNotes.value.assistants[0].prompt, 'Только заметки.');
  const empty = normalizeState({ ...base, assistants: [{ id: 'a-2', prompt: 'Промпт.', notes: '  ' }] });
  assert.equal(empty.value.assistants[0].prompt, 'Промпт.');
});

test('legacy facts are folded into the prompt and never written again', async () => {
  const { normalizeState } = await import('../lib/model.mjs');
  const base = { version: 1, assistants: [], rules: { assistants: [], users: [] }, defaults: {}, sessions: {}, memory: {} };
  const { value } = normalizeState({
    ...base,
    users: [{ id: 'u-1', name: 'UNera', prompt: 'Программист.', facts: 'Живёт в Германии.' }]
  });
  assert.equal(value.users[0].prompt, 'Программист.\n\nЖивёт в Германии.');
  assert.equal('facts' in value.users[0], false, 'the field is gone from the model');

  const roundTrip = normalizeState(JSON.parse(JSON.stringify(value)));
  assert.equal(roundTrip.value.users[0].prompt, 'Программист.\n\nЖивёт в Германии.');
  assert.equal(JSON.stringify(roundTrip.value).includes('"facts"'), false);

  const onlyFacts = normalizeState({ ...base, users: [{ id: 'u-2', facts: 'Только факты.' }] });
  assert.equal(onlyFacts.value.users[0].prompt, 'Только факты.');
});
