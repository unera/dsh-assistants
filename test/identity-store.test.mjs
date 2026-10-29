import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createIdentityStore, createSessionFileCheck } from '../lib/identity-store.mjs';
import { memoryLog } from './helpers.mjs';

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-db-'));
  return path.join(dir, 'identity.sqlite');
}

const GROUP = {
  channel: 'telegram',
  botId: 'telegram_ada',
  conversationKey: 'group:-1003909414176:25',
  chatType: 'thread',
  chatId: '-1003909414176',
  threadId: '25',
  senderId: '161161619'
};

test('an announced session is readable afterwards', () => {
  const store = createIdentityStore({ file: tempDb(), log: memoryLog() });
  assert.equal(store.remember('session-a', GROUP), true);
  assert.deepEqual(store.get('session-a'), GROUP);
  assert.equal(store.get('session-unknown'), null);
  store.close();
});

test('a later announcement replaces the previous one', () => {
  const store = createIdentityStore({ file: tempDb(), log: memoryLog() });
  store.remember('session-a', GROUP);
  store.remember('session-a', { ...GROUP, threadId: '26' });
  assert.equal(store.get('session-a').threadId, '26');
  store.close();
});

test('the identity survives a reopen', () => {
  const file = tempDb();
  const first = createIdentityStore({ file, log: memoryLog() });
  first.remember('session-a', GROUP);
  first.close();
  const second = createIdentityStore({ file, log: memoryLog() });
  assert.equal(second.get('session-a').botId, 'telegram_ada');
  second.close();
});

test('an empty or malformed announcement is refused', () => {
  const store = createIdentityStore({ file: tempDb(), log: memoryLog() });
  assert.equal(store.remember('', GROUP), false);
  assert.equal(store.remember('session-a', null), false);
  assert.equal(store.get('session-a'), null);
  store.close();
});

test('pruning drops sessions that are gone, and keeps the recent ones', () => {
  let clock = 1_000_000;
  const store = createIdentityStore({ file: tempDb(), log: memoryLog(), now: () => clock });
  store.remember('session-gone', GROUP);
  clock += 60 * 60 * 1000; // an hour later: past the grace window
  store.remember('session-fresh', GROUP);

  const removed = store.prune((id) => id !== 'session-gone');
  assert.equal(removed, 1, 'only the session without a file is dropped');
  assert.equal(store.get('session-gone'), null);
  assert.notEqual(store.get('session-fresh'), null, 'a session younger than the window stays');
  store.close();
});

test('a session directory on disk is found under any workspace', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-home-'));
  fs.mkdirSync(path.join(home, 'sessions', '--workspace--', 'session-here'), { recursive: true });
  const exists = createSessionFileCheck({ home });
  assert.equal(exists('session-here'), true);
  assert.equal(exists('session-gone'), false);
});
