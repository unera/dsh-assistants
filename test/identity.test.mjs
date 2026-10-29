import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createIdentityResolver } from '../lib/identity.mjs';
import { fakeIm, memoryLog, tempHome } from './helpers.mjs';

test('im: the conversation is taken from the IM service', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({
    home,
    log,
    dshIm: fakeIm({
      'session-im': {
        channel: 'dsh-telegram',
        botId: 'bot-1',
        conversationKey: 'group:-1004337494578:64',
        chatId: '-1004337494578',
        senderId: '777',
        senderName: 'UNera'
      }
    })
  });
  const context = identity.resolveSync('session-im');
  assert.equal(context.transport, 'im:telegram');
  assert.equal(context.botId, 'bot-1');
  assert.equal(context.chatId, 'group:-1004337494578:64');
  assert.equal(context.groupId, '-1004337494578');
  assert.equal(context.senderId, '777');
  identity.stop();
});

test('web: a session the service knows nothing about is web with no other facts', () => {
  const home = tempHome();
  const identity = createIdentityResolver({ home, log: memoryLog(), dshIm: fakeIm({}) });
  const context = identity.resolveSync('session-web');
  assert.deepEqual(
    { transport: context.transport, botId: context.botId, senderId: context.senderId, conversation: context.conversation },
    { transport: 'unknown', botId: null, senderId: null, conversation: null }
  );
  identity.stop();
});

test('cron: a scheduled task is found by its session and becomes the conversation', () => {
  const home = tempHome();
  const schedule = {
    unit: 'schedule',
    tables: { tasks: [{ id: 'job-7', title: 'Утренний дайджест', sessionId: 'session-cron', owner: 'u-unera' }] }
  };
  fs.writeFileSync(path.join(home, 'storages', 'schedule.json'), JSON.stringify(schedule));
  const identity = createIdentityResolver({ home, log: memoryLog() });
  const context = identity.resolveSync('session-cron');
  assert.equal(context.transport, 'cron');
  assert.equal(context.conversation, 'cron:job-7');
  assert.equal(context.senderId, 'u-unera');
  assert.equal(context.title, 'Утренний дайджест');
  identity.stop();
});

test('a host without the IM service falls back to default resolution and warns once', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({ home, log, dshIm: { listTargets() {} } });
  identity.resolveSync('session-a');
  identity.resolveSync('session-b');
  assert.equal(contextTransport(identity, 'session-a'), 'unknown');
  const warnings = log.lines.filter((line) => /describeConversation/.test(line.message));
  assert.equal(warnings.length, 1, 'only one warning, not one per session');
  identity.stop();
});

test('an IM service that answers with a promise is prefetched, never awaited inline', async () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({
    home,
    log,
    dshIm: {
      async describeConversation(sessionId) {
        return sessionId === 'session-late'
          ? { channel: 'dsh-telegram', botId: 'bot-1', conversationKey: 'direct:161161619', senderId: '161161619' }
          : null;
      }
    }
  });
  const first = identity.resolveSync('session-late');
  assert.equal(first.transport, 'unknown', 'the first synchronous read has nothing to go on');
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = identity.resolveSync('session-late');
  assert.equal(second.transport, 'im:telegram');
  assert.equal(second.senderId, '161161619');
  identity.stop();
});

test('a throwing IM service does not break resolution', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({
    home,
    log,
    dshIm: {
      describeConversation() {
        throw new Error('boom');
      }
    }
  });
  assert.equal(identity.resolveSync('session-x').transport, 'unknown');
  assert.match(log.text(), /describeConversation failed: boom/);
  identity.stop();
});

function contextTransport(identity, sessionId) {
  return identity.resolveSync(sessionId).transport;
}

test('im: the synchronous lookup answers on the very first prompt', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({
    home,
    log,
    dshIm: {
      // The async method would answer later; the prompt cannot wait for it.
      async describeConversation() {
        return null;
      },
      describeConversationSync(sessionId) {
        return sessionId === 'session-sync'
          ? { channel: 'dsh-telegram', botId: 'telegram_ada', conversationKey: 'group:-1003909414176:65', chatId: '-1003909414176', threadId: '65', senderId: '161161619' }
          : null;
      }
    }
  });
  const context = identity.resolveSync('session-sync');
  assert.equal(context.transport, 'im:telegram');
  assert.equal(context.botId, 'telegram_ada');
  assert.equal(context.groupId, '-1003909414176');
  assert.equal(context.threadId, '65');
  assert.equal(context.senderId, '161161619');
  identity.stop();
});

test('a host without the synchronous lookup still works, and says so', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  assert.equal(identity.resolveSync('session-old-host').transport, 'unknown');
  assert.match(log.text(), /could not determine the session parameters/);
  identity.stop();
});

test('a synchronous lookup that answers with a promise is ignored, not awaited', () => {
  const home = tempHome();
  const log = memoryLog();
  const identity = createIdentityResolver({
    home,
    log,
    dshIm: { describeConversationSync: async () => ({ channel: 'dsh-telegram', botId: 'bot-1', conversationKey: 'group:-1' }) }
  });
  assert.equal(identity.resolveSync('session-promise').transport, 'unknown');
  assert.match(log.text(), /describeConversationSync returned a promise/);
  identity.stop();
});
