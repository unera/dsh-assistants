import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createIdentityResolver } from '../lib/identity.mjs';
import { createIdentityStore } from '../lib/identity-store.mjs';
import { memoryLog, tempHome } from './helpers.mjs';

function withStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-id-'));
  const store = createIdentityStore({ file: path.join(dir, 'identity.sqlite'), log: memoryLog() });
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

const ANNOUNCEMENT = {
  channel: 'telegram',
  botId: 'telegram_ada',
  conversationKey: 'group:-1003909414176:65',
  chatType: 'thread',
  chatId: '-1003909414176',
  threadId: '65',
  senderId: '161161619',
  senderName: 'UNera'
};

test('a remembered IM session resolves with every field', () => {
  const home = tempHome();
  const resolver = createIdentityResolver({
    home,
    log: memoryLog(),
    identityStore: { get: () => null, remember: () => {} }
  });
  assert.equal(resolver.remember('session-im', ANNOUNCEMENT), true);
  const context = resolver.resolveSync('session-im');
  assert.equal(context.transport, 'im:telegram');
  assert.equal(context.botId, 'telegram_ada');
  assert.equal(context.groupId, '-1003909414176');
  assert.equal(context.chatId, 'group:-1003909414176:65');
  assert.equal(context.threadId, '65');
  assert.equal(context.senderId, '161161619');
  resolver.stop();
});

test('remember writes through to the durable store and back', () => {
  const home = tempHome();
  withStore((store) => {
    const identity = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    assert.equal(identity.remember('session-im', ANNOUNCEMENT), true);
    assert.deepEqual(store.get('session-im').botId, 'telegram_ada');
    // A second resolver over the same store sees it, as after a restart.
    const again = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    assert.equal(again.resolveSync('session-im').transport, 'im:telegram');
    again.stop();
    identity.stop();
  });
});

test('an unannounced session is unknown and the log says so', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({ home, log, identityStore: { get: () => null, remember: () => {} } });
  const context = identity.resolveSync('session-web');
  assert.equal(context.transport, 'unknown');
  assert.match(log.text(), /could not determine the session parameters/);
  identity.stop();
});

test('cron: a scheduled task is found by its session and becomes the conversation', () => {
  const home = tempHome();
  const schedule = {
    unit: 'schedule',
    tables: { tasks: [{ id: 'job-7', title: 'Утренний дайджест', sessionId: 'session-cron', owner: 'u-unera' }] }
  };
  fs.writeFileSync(path.join(home, 'storages', 'schedule.json'), JSON.stringify(schedule));
  const identity = createIdentityResolver({ home, log: memoryLog(), identityStore: { get: () => null, remember: () => {} } });
  const context = identity.resolveSync('session-cron');
  assert.equal(context.transport, 'cron');
  assert.equal(context.conversation, 'cron:job-7');
  assert.equal(context.senderId, 'u-unera');
  assert.equal(context.title, 'Утренний дайджест');
  identity.stop();
});

test('the same session is found under both spellings after a restart', () => {
  const home = tempHome();
  withStore((store) => {
    const writer = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    writer.remember('session-im', ANNOUNCEMENT);
    writer.stop();
    // A fresh resolver reads only the store, so the alias matters here.
    const reader = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    assert.equal(reader.resolveSync('session-im').transport, 'im:telegram');
    assert.equal(reader.resolveSync('session-im'.replace('session-', '')).transport, 'im:telegram');
    reader.stop();
  });
});

test('a later announcement replaces the previous one and notifies the host', () => {
  const home = tempHome();
  const notified = [];
  const identity = createIdentityResolver({
    home,
    log: memoryLog(),
    identityStore: { get: () => null, remember: () => {} },
    onResolved: (sessionId) => notified.push(sessionId)
  });
  identity.remember('session-im', ANNOUNCEMENT);
  identity.remember('session-im', { ...ANNOUNCEMENT, threadId: '66' });
  assert.equal(identity.resolveSync('session-im').threadId, '66');
  assert.deepEqual(notified, ['session-im', 'session-im']);
  identity.stop();
});

test('a malformed announcement is refused', () => {
  const home = tempHome();
  const identity = createIdentityResolver({ home, log: memoryLog(), identityStore: { get: () => null, remember: () => {} } });
  assert.equal(identity.remember('', ANNOUNCEMENT), false);
  assert.equal(identity.remember('session-x', null), false);
  assert.equal(identity.resolveSync('session-x').transport, 'unknown');
  identity.stop();
});

test('a detach drops the cache but keeps the answer for that session', () => {
  withStore((store) => {
    const home = tempHome();
    const resolver = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    resolver.remember('session-im', ANNOUNCEMENT);
    assert.equal(resolver.resolveSync('session-im').chatId, ANNOUNCEMENT.conversationKey);

    assert.equal(resolver.supersede('session-im'), true);
    const after = resolver.resolveSync('session-im');
    assert.equal(after.transport, 'im:telegram', 'the session still knows its chat');
    assert.equal(after.chatId, ANNOUNCEMENT.conversationKey);
    assert.equal(resolver.ownerOf(ANNOUNCEMENT.conversationKey), null);
  });
});

test('the newest live session owns the conversation', () => {
  withStore((store) => {
    const home = tempHome();
    const resolver = createIdentityResolver({ home, log: memoryLog(), identityStore: store });
    resolver.remember('session-old', ANNOUNCEMENT);
    resolver.remember('session-new', ANNOUNCEMENT);
    resolver.supersede('session-old');
    assert.equal(resolver.ownerOf(ANNOUNCEMENT.conversationKey), 'session-new');
  });
});

test('superseding a session that was never announced is a no-op', () => {
  withStore((store) => {
    const resolver = createIdentityResolver({ home: tempHome(), log: memoryLog(), identityStore: store });
    assert.equal(resolver.supersede('session-unknown'), false);
    assert.equal(resolver.ownerOf(''), null);
  });
});
