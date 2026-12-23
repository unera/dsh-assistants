import test from 'node:test';
import assert from 'node:assert/strict';

import { aboutUserKey, forUserKey } from '../src/client/memoryKeys.js';

import {
  CONDITION_FIELDS,
  copyPromptText,
  HOST_TRANSPORTS,
  ICONS,
  randomIcon,
  TRANSPORTS,
  buildSavePayload,
  duplicatePersona,
  exportPayload,
  innerPanel,
  pickerMode,
  PICKER_NONE,
  sessionChoice,
  editMemoryRow,
  memoryPayload,
  memoryRows,
  moveItem,
  newPersonaId,
  removeMemoryRow,
  parseChatLink,
  parseImport,
  personaLabel,
  removeItem,
  restoreFromTemplate,
  CHANNELS,
  botOptions,
  botsForState,
  channelOf,
  transportsFor,
  showsMessageLink,
  stripRuleKeys,
  withRuleKeys,
  transportOptions,
  validateRuleDraft,
  visibleConditions
} from '../src/client/format.js';
import { EMPTY_DRAFT, changedTabs, isDirty } from '../src/client/dirty.js';

test('copyPromptText preserves Markdown headings and fenced blocks', () => {
  const raw = '# outer\n```markdown\n# nested\n```';
  assert.equal(copyPromptText(raw), raw);
  assert.equal(copyPromptText(null), '');
});

test('a rule with an assign and one condition validates into the host shape', () => {
  const result = validateRuleDraft({
    assign: 'u-marish',
    bot_id: ' telegram_3037d8760e6c374ca9c3eacd ',
    transport: 'im:telegram'
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.rule, {
    assign: 'u-marish',
    bot_id: 'telegram_3037d8760e6c374ca9c3eacd',
    transport: 'im:telegram'
  });
});

test('an empty assign, a bad id and an unknown transport are named', () => {
  assert.deepEqual(validateRuleDraft({}).errors, ['rule.assignRequired']);
  assert.deepEqual(validateRuleDraft({ assign: 'bad id!' }).errors, ['rule.assignInvalid']);
  assert.deepEqual(validateRuleDraft({ assign: 'u-1', transport: 'carrier-pigeon' }).errors, ['rule.transportInvalid']);
});

test('a regexp the form does not show is carried through, and still validated', () => {
  const kept = validateRuleDraft({ assign: 'u-1', regexp: '^group:-100' });
  assert.equal(kept.ok, true);
  assert.equal(kept.rule.regexp, '^group:-100');
  assert.deepEqual(validateRuleDraft({ assign: 'u-1', regexp: '([' }).errors, ['rule.regexpInvalid']);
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

test('a link with a topic fills the group and the topic', () => {
  // `group:<chat>:<thread>` is the conversation key the host reports, so the numbers
  // have to land in group_id/thread_id — that is the invariant.
  assert.deepEqual(parseChatLink('https://t.me/c/4337494578/1/2455'), {
    ok: true,
    groupId: '-1004337494578',
    chatId: null,
    threadId: '1',
    messageId: '2455'
  });
});

test('a link without a topic fills the group only', () => {
  assert.deepEqual(parseChatLink('https://t.me/c/4337494578/2455'), {
    ok: true,
    groupId: '-1004337494578',
    chatId: null,
    threadId: null,
    messageId: '2455'
  });
});

test('a topic of 0 means the chat itself, not a group topic', () => {
  assert.deepEqual(parseChatLink('t.me/c/4337494578/0/2455'), {
    ok: true,
    groupId: null,
    chatId: '-1004337494578',
    threadId: null,
    messageId: '2455'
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
    users: [{ id: 'u-1', name: ' UNera ', prompt: 'p', icon: ' 👤 ', permission: 'read-only' }]
  });
  assert.deepEqual(Object.keys(payload), ['users']);
  assert.deepEqual(payload.users[0], {
    id: 'u-1',
    name: 'UNera',
     icon: '👤',
    prompt: 'p',
    permission: 'read-only'
  });
  const noPermission = buildSavePayload({ users: [{ id: 'u-2', name: 'n', permission: '' }] });
  assert.equal(noPermission.users[0].permission, null);
  const defaults = buildSavePayload({ defaults: { assistant: 'a-1', user: ' ' } });
  assert.deepEqual(defaults.defaults, { assistant: 'a-1', user: null });
});

test('random icons are category-specific and empty payload icons are filled', () => {
  assert.equal(ICONS.user.length, 10);
  assert.equal(ICONS.assistant.length, 10);
  assert.ok(ICONS.user.includes(randomIcon('user')));
  assert.ok(ICONS.assistant.includes(randomIcon('assistant')));
  const payload = buildSavePayload({ users: [{ id: 'u-1' }], assistants: [{ id: 'a-1' }] });
  assert.ok(ICONS.user.includes(payload.users[0].icon));
  assert.ok(ICONS.assistant.includes(payload.assistants[0].icon));
});

test('assistant payload never carries a permission field', () => {
  const payload = buildSavePayload({ assistants: [{ id: 'a-1', name: 'Кеша', permission: 'read-only', notes: 'x' }] });
  assert.equal('permission' in payload.assistants[0], false);
  assert.equal('notes' in payload.assistants[0], false, 'the field no longer exists');
});

test('a fresh persona id does not collide with the taken ones', () => {
  const taken = ['a-aaaaaa', 'a-bbbbbb'];
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = newPersonaId('a', taken);
    assert.match(id, /^a-[a-z0-9]+$/);
    assert.equal(taken.includes(id), false);
  }
});

test('picker labels use persona name and icon, never the id', () => {
  const label = personaLabel({ id: 'a-1', name: 'Кеша', icon: '🦜' });
  assert.equal(label, '🦜 Кеша');
  assert.equal(label.includes('a-1'), false);
  assert.equal(personaLabel({ id: 'a-1', name: 'Кеша' }), 'Кеша');
  assert.equal(personaLabel(null), '');
});

test('duplicating a persona keeps its content and gives it a new id', () => {
  const source = { id: 'a-kesha', name: 'Кеша', icon: '🦜', prompt: 'Ты Кеша.', notes: 'n' };
  const copy = duplicatePersona(source, ['a-kesha', 'a-kesha-copy'], 'копия');
  assert.notEqual(copy.id, 'a-kesha');
  assert.equal(copy.prompt, 'Ты Кеша.');
  assert.equal(copy.icon, '🦜');
  assert.match(copy.name, /\(копия\)$/);
  const taken = new Set(['a-kesha', 'a-kesha-copy', 'a-kesha-copy-1']);
  assert.equal(taken.has(duplicatePersona(source, [...taken], 'копия').id), false);
});

test('restore fills one persona from the template and keeps its id', () => {
  const current = { id: 'a-kesha', name: 'Старое', icon: '🦜', prompt: 'старый' };
  const restored = restoreFromTemplate(current, { name: 'Новый', icon: '🤖', prompt: '' });
  assert.deepEqual(restored, { id: 'a-kesha', name: 'Новый', icon: '🤖', prompt: '' });
  assert.equal('notes' in restored, false, 'no notes field comes back from a template');
});

test('restore only touches the fields the template has', () => {
  const user = { id: 'u-1', name: 'Старое', prompt: 'p', facts: 'f', permission: 'read-only' };
  const restored = restoreFromTemplate(user, { name: 'Новый', prompt: '', facts: '' });
  assert.equal(restored.permission, undefined, 'a template without permission leaves no permission');
  assert.equal(restored.id, 'u-1');
});

test('an export carries configuration, not sessions or memory', () => {
  const payload = exportPayload({
    assistants: [{ id: 'a-1' }],
    users: [{ id: 'u-1' }],
    rules: { assistants: [{ assign: 'a-1' }], users: [] },
    defaults: { assistant: 'a-1', user: 'u-1' },
    sessions: { s: {} },
    memory: { 'au:a-1:u-1': [{ id: 'm' }] }
  });
  assert.equal(payload.format, 'dsh-assistants');
  assert.equal('sessions' in payload, false);
  assert.equal('memory' in payload, false);
  assert.equal(payload.assistants.length, 1);
  assert.equal(payload.rules.assistants[0].assign, 'a-1');
});

test('an import is refused with a reason when it is not ours', () => {
  assert.equal(parseImport('').reason, 'import.empty');
  assert.equal(parseImport('{oops').reason, 'import.notJson');
  assert.equal(parseImport('[]').reason, 'import.notObject');
  assert.equal(parseImport('{"format":"other"}').reason, 'import.foreign');
  assert.equal(parseImport('{"format":"dsh-assistants"}').reason, 'import.nothing');
});

test('an import round-trips what an export wrote', () => {
  const source = {
    assistants: [{ id: 'a-1', name: 'A', prompt: 'p', notes: 'n' }],
    users: [{ id: 'u-1', name: 'U', prompt: '', facts: 'f', permission: 'read-only' }],
    rules: { assistants: [{ assign: 'a-1' }], users: [] },
    defaults: { assistant: 'a-1', user: 'u-1' }
  };
  const parsed = parseImport(JSON.stringify(exportPayload(source)));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value.assistants, source.assistants);
  assert.deepEqual(parsed.value.users, source.users);
  assert.deepEqual(parsed.value.rules, source.rules);
});

test('only telegram shows the message-link box', () => {
  assert.equal(showsMessageLink('im:telegram'), true);
  assert.equal(showsMessageLink(''), false);
  assert.equal(showsMessageLink(undefined), false);
  assert.equal(showsMessageLink('web'), false);
});

test('the form has no regexp field any more', () => {
  assert.equal(CONDITION_FIELDS.includes('regexp'), false);
  assert.equal(CONDITION_FIELDS.includes('thread_id'), true);
});

test('order buttons move one entry and the new order is what gets saved', () => {
  const list = [{ id: 'a-1', name: 'Первый' }, { id: 'a-2', name: 'Второй' }, { id: 'a-3', name: 'Третий' }];
  const movedDown = moveItem(list, 0, 1);
  assert.deepEqual(movedDown.map((entry) => entry.id), ['a-2', 'a-1', 'a-3']);
  const movedUp = moveItem(movedDown, 2, 1);
  assert.deepEqual(movedUp.map((entry) => entry.id), ['a-2', 'a-3', 'a-1']);
  assert.equal(moveItem(list, 0, -1), list, 'the first entry cannot move up');
  assert.equal(moveItem(list, 2, 3), list, 'the last entry cannot move down');

  const payload = buildSavePayload({ assistants: movedUp });
  assert.deepEqual(payload.assistants.map((entry) => entry.id), ['a-2', 'a-3', 'a-1'], 'order is preserved in the payload');
});

test('facts and notes are gone from the payload and the form', () => {
  const payload = buildSavePayload({
    users: [{ id: 'u-1', name: 'U', prompt: 'p', facts: 'f', permission: 'read-only' }]
  });
  assert.equal('facts' in payload.users[0], false);
  assert.equal('notes' in payload.users[0], false);
});

test('a rule accepts every transport the host can produce', () => {
  assert.deepEqual([...HOST_TRANSPORTS], ['web', 'cron', 'cli', 'unknown'], 'no bots means no IM transport');
  for (const value of ['web', 'cron', 'cli', 'unknown', 'im:telegram', 'im:matrix']) {
    const result = validateRuleDraft({ assign: 'u-1', transport: value });
    assert.equal(result.ok, true, `${value} must validate`);
    assert.equal(result.rule.transport, value);
  }
});

test('binding fields follow the transport', () => {
  assert.deepEqual(visibleConditions('im:telegram'), ['bot_id', 'group_id', 'chat_id', 'thread_id', 'sender_id']);
  assert.deepEqual(visibleConditions('web'), []);
  assert.deepEqual(visibleConditions('cron'), []);
  assert.deepEqual(visibleConditions(''), []);
  assert.equal(showsMessageLink('im:telegram'), true);
  assert.equal(showsMessageLink('web'), false);
  assert.equal(showsMessageLink('cron'), false);
});

test('a rule keeps only the conditions its transport can answer', () => {
  // What the form would send for a web rule: transport plus whatever was typed
  // before the transport changed. The host drops conditions a web session has not.
  const result = validateRuleDraft({ assign: 'u-1', transport: 'web' });
  assert.deepEqual(result.rule, { assign: 'u-1', transport: 'web' });
});

test('every transport option is unique and has its own label', () => {
  const options = transportOptions([{ id: 'telegram_1', channel: 'telegram' }]);
  const values = options.map((row) => row.value);
  assert.deepEqual(new Set(values).size, values.length, 'no duplicate values');
  const labels = options.map((row) => row.labelKey);
  assert.equal(new Set(labels).size, labels.length, 'no duplicate labels either');
  assert.deepEqual(values, ['', 'web', 'cron', 'cli', 'unknown', 'im:telegram']);
  assert.deepEqual(labels, ['transport.any', 'transport.web', 'transport.cron', 'transport.cli', 'transport.unknown', 'transport.telegram']);
});

test('the channel table knows every channel dsh-im ships and declares no availability', () => {
  // 13 IM channels as `dsh-im` ships them, plus the `nodes` transport that carries
  // a device rather than a channel.
  assert.equal(CHANNELS.length, 14);
  assert.deepEqual(
    CHANNELS.filter((channel) => 'host' in channel),
    [],
    'availability comes from listBots, not from the table'
  );
  const values = CHANNELS.map((channel) => channel.value);
  assert.equal(new Set(values).size, values.length, 'channel values are unique');
  for (const channel of CHANNELS) {
    // Every IM channel is `im:<channel>`; `nodes` is the one entry that is not a
    // channel at all — it carries a device, and a voice session names it as
    // `transport: "nodes"`, so the value must stay unprefixed.
    if (channel.value !== 'nodes') assert.match(channel.value, /^im:[a-z-]+$/);
    assert.ok(channel.labelKey.startsWith('transport.'), `${channel.value} has a label key`);
    assert.ok(Array.isArray(channel.fields), `${channel.value} declares its binding fields`);
  }
});

test('a channel quirk decides whether the message link is offered', () => {
  assert.equal(channelOf('im:telegram').nuance, 'messageLink');
  assert.equal(channelOf('im:telegram').link, true);
  assert.equal(channelOf('im:discord').link, false);
  assert.equal(channelOf('im:matrix').link, false);
  assert.equal(channelOf('web'), null);
  assert.equal(channelOf(undefined), null);
});

test('binding fields come from the channel description', () => {
  assert.deepEqual(visibleConditions('im:matrix'), ['bot_id', 'chat_id', 'sender_id']);
  assert.deepEqual(visibleConditions('im:email'), ['sender_id']);
  assert.deepEqual(visibleConditions('im:telegram'), ['bot_id', 'group_id', 'chat_id', 'thread_id', 'sender_id']);
  assert.deepEqual(visibleConditions('web'), []);
  assert.deepEqual(visibleConditions('cron'), []);
});

test('the transport list comes from configured bots, not from a hardcoded channel', () => {
  const none = transportsFor([]);
  assert.deepEqual(none, ['web', 'cron', 'cli', 'unknown'], 'no bots: only the host transports');

  const telegram = transportsFor([{ id: 'telegram_1', channel: 'telegram' }]);
  assert.deepEqual(telegram, ['web', 'cron', 'cli', 'unknown', 'im:telegram']);

  const both = transportsFor([
    { id: 'telegram_1', channel: 'telegram' },
    { id: 'discord_1', channel: 'discord' }
  ]);
  assert.deepEqual(both, ['web', 'cron', 'cli', 'unknown', 'im:telegram', 'im:discord'], 'table order, no duplicates');
});

test('two telegram bots are two distinct options', () => {
  const bots = [
    { id: 'telegram_3037d8760e6c374ca9c3eacd', channel: 'telegram', label: 'Кеша (telegram)' },
    { id: 'telegram_aaaaaaaabbbbbbbbcccccccc', channel: 'telegram', label: 'Ада (telegram)' }
  ];
  const options = botOptions(bots, 'im:telegram');
  assert.equal(options.length, 2);
  assert.equal(new Set(options.map((option) => option.value)).size, 2);
  assert.deepEqual(options.map((option) => option.value), [
    'telegram_3037d8760e6c374ca9c3eacd',
    'telegram_aaaaaaaabbbbbbbbcccccccc'
  ]);
});

test('bots of other channels, or of no channel, are not offered', () => {
  const bots = [
    { id: 'telegram_1', channel: 'telegram' },
    { id: 'discord_1', channel: 'discord' }
  ];
  assert.deepEqual(botOptions(bots, 'im:telegram').map((o) => o.value), ['telegram_1']);
  assert.deepEqual(botOptions(bots, 'web'), []);
  assert.deepEqual(botOptions(bots, 'cron'), []);
  assert.deepEqual(botOptions([], 'im:telegram'), []);
});

test('an empty bot list leaves only "any transport" and the host transports', () => {
  assert.deepEqual(transportOptions([]).map((row) => row.value), ['', 'web', 'cron', 'cli', 'unknown']);
});

test('a state without bots asks the dedicated route once, and uses the answer', () => {
  const empty = botsForState({ available: false, bots: [] }, null);
  assert.deepEqual(empty, { bots: [], available: false, needsRequest: true });

  const missing = botsForState(undefined, null);
  assert.equal(missing.needsRequest, true);

  const answered = botsForState({ available: false, bots: [] }, {
    available: true,
    bots: [{ id: 'telegram_1', channel: 'telegram', label: 'Кеша (telegram)' }]
  });
  assert.equal(answered.needsRequest, false);
  assert.equal(answered.available, true);
  assert.deepEqual(transportsFor(answered.bots), ['web', 'cron', 'cli', 'unknown', 'im:telegram'], 'Telegram appears in the select');
});

test('a state that already carries bots does not need a second request', () => {
  const state = { available: true, bots: [{ id: 'telegram_1', channel: 'telegram' }] };
  const source = botsForState(state, null);
  assert.equal(source.needsRequest, false);
  assert.deepEqual(source.bots, state.bots);
});

test('rules carry a stable key that follows them when they move', () => {
  const list = withRuleKeys([{ assign: 'a-1' }, { assign: 'a-2' }]);
  assert.equal(list[0].__key === list[1].__key, false, 'each rule has its own key');
  const moved = moveItem(list, 0, 1);
  assert.equal(moved[0].__key, list[1].__key, 'the key travels with the rule');
  assert.deepEqual(moved.map((rule) => rule.assign), ['a-2', 'a-1']);
  // Re-keying the moved list keeps the same keys: they are what React matches on.
  assert.deepEqual(withRuleKeys(moved).map((rule) => rule.__key), moved.map((rule) => rule.__key));
});

test('the form-only keys never reach the host', () => {
  const keys = withRuleKeys([{ assign: 'a-1', bot_id: 'telegram_1' }]);
  const payload = buildSavePayload({ rules: { assistants: keys, users: [] } });
  assert.equal('__key' in payload.rules.assistants[0], false);
  assert.equal('__linkError' in payload.rules.assistants[0], false);
  assert.equal(payload.rules.assistants[0].assign, 'a-1');
});

test('reordering two rules makes the page dirty', () => {
  const baseline = {
    assistants: [],
    users: [],
    rules: { assistants: [{ assign: 'a-1' }, { assign: 'a-2' }], users: [] }
  };
  const moved = moveItem(baseline.rules.assistants, 0, 1);
  assert.deepEqual(moved.map((rule) => rule.assign), ['a-2', 'a-1']);
  assert.deepEqual(changedTabs(baseline, { ...EMPTY_DRAFT, rules: { ...baseline.rules, assistants: moved } }), [
    'rulesAssistants'
  ]);
  assert.equal(isDirty(baseline, { ...EMPTY_DRAFT, rules: { ...baseline.rules, assistants: moved } }), true);
});

test('a single rule cannot be moved, and the ends are blocked', () => {
  const one = [{ assign: 'a-1' }];
  assert.equal(moveItem(one, 0, -1), one);
  assert.equal(moveItem(one, 0, 1), one);
  const two = [{ assign: 'a-1' }, { assign: 'a-2' }];
  assert.equal(moveItem(two, 0, -1), two, 'the first rule cannot move up');
  assert.equal(moveItem(two, 1, 2), two, 'the last rule cannot move down');
});

test('only the selected inner panel is rendered for both persona axes', () => {
  assert.equal(innerPanel('details', false), 'details');
  assert.equal(innerPanel('preview', false), 'preview');
  assert.equal(innerPanel('preview', true), 'preview', 'a virtual user has a prompt preview');
  assert.equal(innerPanel(undefined, false), 'details');
});

test('memory rows can be reordered, edited and removed without touching the others', () => {
  const rows = [
    { id: 'm1', text: 'первое' },
    { id: 'm2', text: 'второе' },
    { id: 'm3', text: 'третье' }
  ];
  assert.deepEqual(moveItem(rows, 0, 2).map((row) => row.id), ['m2', 'm3', 'm1']);
  assert.deepEqual(editMemoryRow(rows, 1, 'новый текст').map((row) => row.text), ['первое', 'новый текст', 'третье']);
  assert.deepEqual(removeMemoryRow(rows, 0).map((row) => row.id), ['m2', 'm3']);
  assert.equal(editMemoryRow(rows, 9, 'x'), rows, 'an out-of-range edit is a no-op');
  assert.equal(removeMemoryRow(rows, -1), rows);
});

test('user-only memory uses the empty assistant context keys', () => {
  assert.equal(aboutUserKey('', 'u-1'), 'au::u-1');
  assert.equal(forUserKey('', 'u-1'), 'ua:u-1:');
});

test('the memory payload drops empty lists and keeps the order', () => {
  const payload = memoryPayload({
    'au:a-1:u-1': [{ id: 'm2', text: ' второе ', at: 2 }, { id: 'm1', text: 'первое', at: 1 }],
    'ua:u-1:a-1': []
  });
  assert.deepEqual(Object.keys(payload), ['au:a-1:u-1'], 'an empty bucket is not sent');
  assert.deepEqual(payload['au:a-1:u-1'].map((row) => row.text), ['второе', 'первое']);
  assert.deepEqual(memoryRows({ 'au:a-1:u-1': payload['au:a-1:u-1'] }, 'au:a-1:u-1').length, 2);
  assert.deepEqual(memoryRows({}, 'nope'), [], 'a missing key is an empty list, never undefined');
});

test('the three inner panels are chosen one at a time, in order', () => {
  assert.equal(innerPanel('details', false), 'details');
  assert.equal(innerPanel('memory', false), 'memory');
  assert.equal(innerPanel('preview', false), 'preview');
  assert.equal(innerPanel('memory', true), 'memory', 'a virtual user has memory tabs');
});

test('sentinel choices stay empty independently from the preset', () => {
  assert.equal(sessionChoice({ noneAssistant: true, user: 'u-1' }, 'assistant', 'a-preset'), PICKER_NONE.assistant);
  assert.equal(sessionChoice({ noneAssistant: true, user: 'u-1' }, 'user', 'u-preset'), 'u-1');
  assert.equal(sessionChoice({ noneUser: true, assistant: 'a-1' }, 'assistant', 'a-preset'), 'a-1');
  assert.equal(sessionChoice({ noneUser: true, assistant: 'a-1' }, 'user', 'u-preset'), PICKER_NONE.user);
  assert.equal(sessionChoice({ none: true }, 'assistant', 'a-preset'), PICKER_NONE.assistant);
});

test('the composer pickers are editable until the conversation starts', () => {
  assert.equal(pickerMode({ hasMessages: false, unknown: false }), 'edit');
  assert.equal(pickerMode({ hasMessages: true, unknown: false }), 'read');
  assert.equal(pickerMode({ promptAttempted: true, unknown: true }), 'read', 'a submitted prompt locks immediately');
  assert.equal(pickerMode({ unknown: true }), 'edit', 'an unknown session keeps its pickers usable');
  assert.equal(pickerMode(), 'edit');
});

test('conditions that do not belong to the transport are dropped, not saved', () => {
  const web = validateRuleDraft({ assign: 'a-1', transport: 'web', group_id: '-1004337494578', bot_id: 'telegram_1' });
  assert.deepEqual(web.rule, { assign: 'a-1', transport: 'web' }, 'a leftover group_id cannot survive');

  const telegram = validateRuleDraft({ assign: 'a-1', transport: 'im:telegram', bot_id: 'telegram_1' });
  assert.equal('group_id' in telegram.rule, false);
  assert.equal('sender_id' in telegram.rule, false);
  assert.equal(telegram.rule.bot_id, 'telegram_1');

  const none = validateRuleDraft({ assign: 'a-1', group_id: '-100' });
  assert.deepEqual(none.rule, { assign: 'a-1' }, 'no transport means no binding conditions');
});

test('what a transport keeps is exactly its table row', () => {
  const result = validateRuleDraft({
    assign: 'a-1',
    transport: 'im:telegram',
    bot_id: 'b',
    group_id: 'g',
    chat_id: 'c',
    thread_id: 't',
    sender_id: 's'
  });
  assert.deepEqual(Object.keys(result.rule).sort(), ['assign', 'bot_id', 'chat_id', 'group_id', 'sender_id', 'thread_id', 'transport']);
});
