import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSavePayload,
  moveItem,
  newPersonaId,
  parseChatLink,
  personaLabel,
  removeItem,
  validateRuleDraft
} from '../src/client/format.js';

test('a rule with an assign and one condition validates into the host shape', () => {
  const result = validateRuleDraft({ assign: 'u-marish', bot_id: ' bot-1 ', transport: 'im:telegram' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.rule, { assign: 'u-marish', bot_id: 'bot-1', transport: 'im:telegram' });
});

test('an empty assign, a bad id, a broken regexp and an unknown transport are named', () => {
  assert.deepEqual(validateRuleDraft({}).errors, ['rule.assignRequired']);
  assert.deepEqual(validateRuleDraft({ assign: 'bad id!' }).errors, ['rule.assignInvalid']);
  assert.deepEqual(validateRuleDraft({ assign: 'u-1', regexp: '([' }).errors, ['rule.regexpInvalid']);
  assert.deepEqual(validateRuleDraft({ assign: 'u-1', transport: 'carrier-pigeon' }).errors, ['rule.transportInvalid']);
});

test('a rule with only an assign is a valid default rule', () => {
  const result = validateRuleDraft({ assign: 'u-unera' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.rule, { assign: 'u-unera' });
});

test('moving and removing entries keeps the list consistent', () => {
  const list = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(list, 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(list, 2, 0), ['c', 'a', 'b']);
  assert.equal(moveItem(list, 1, 1), list, 'a move onto itself is a no-op');
  assert.equal(moveItem(list, 0, 9), list);
  assert.deepEqual(removeItem(list, 1), ['a', 'c']);
  assert.equal(removeItem(list, 9), list);
});

test('a telegram message link becomes a chat id', () => {
  assert.deepEqual(parseChatLink('https://t.me/c/4337494578/1973/1975'), {
    ok: true,
    chatId: '-1004337494578',
    threadId: '1973'
  });
  assert.deepEqual(parseChatLink('t.me/c/4337494578/1973'), {
    ok: true,
    chatId: '-1004337494578',
    threadId: '1973'
  });
});

test('a link that cannot give a numeric chat id is refused with a reason', () => {
  assert.equal(parseChatLink('').reason, 'link.empty');
  assert.equal(parseChatLink('не ссылка').reason, 'link.invalid');
  assert.equal(parseChatLink('https://example.com/c/1/2').reason, 'link.notTelegram');
  assert.equal(parseChatLink('https://t.me/somechannel/12').reason, 'link.publicChannel');
});

test('the save payload carries only the slices it was given, trimmed', () => {
  const payload = buildSavePayload({
    users: [{ id: 'u-1', name: ' UNera ', prompt: 'p', facts: 'f', permission: 'read-only' }]
  });
  assert.deepEqual(Object.keys(payload), ['users']);
  assert.deepEqual(payload.users[0], {
    id: 'u-1',
    name: 'UNera',
    prompt: 'p',
    facts: 'f',
    permission: 'read-only'
  });
  const noPermission = buildSavePayload({ users: [{ id: 'u-2', name: 'n', permission: '' }] });
  assert.equal(noPermission.users[0].permission, null);
  const defaults = buildSavePayload({ defaults: { assistant: 'a-1', user: ' ' } });
  assert.deepEqual(defaults.defaults, { assistant: 'a-1', user: null });
});

test('assistant payload never carries a permission field', () => {
  const payload = buildSavePayload({ assistants: [{ id: 'a-1', name: 'Кеша', permission: 'read-only' }] });
  assert.equal('permission' in payload.assistants[0], false);
});

test('a fresh persona id does not collide with the taken ones', () => {
  const taken = ['a-aaaaaa', 'a-bbbbbb'];
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = newPersonaId('a', taken);
    assert.match(id, /^a-[a-z0-9]+$/);
    assert.equal(taken.includes(id), false);
  }
});

test('a persona label shows the icon when there is one', () => {
  assert.equal(personaLabel({ id: 'a-1', name: 'Кеша', icon: '🦜' }), '🦜 Кеша');
  assert.equal(personaLabel({ id: 'a-1', name: 'Кеша' }), 'Кеша');
  assert.equal(personaLabel(null), '');
});
