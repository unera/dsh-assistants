import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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

test('a detached session keeps its identity but stops owning the conversation', () => {
  let clock = 1_000_000;
  const store = createIdentityStore({ file: tempDb(), log: memoryLog(), now: () => clock });
  store.remember('session-a', GROUP);
  assert.equal(store.owner(GROUP.conversationKey), 'session-a');

  clock += 1_000;
  assert.equal(store.supersede('session-a'), true);
  assert.deepEqual(store.get('session-a'), GROUP, 'the row still answers what chat this session is');
  assert.equal(store.status('session-a').supersededAt, clock);
  assert.equal(store.owner(GROUP.conversationKey), null, 'nobody owns it after the detach');

  clock += 1_000;
  assert.equal(store.remember('session-a', GROUP), true, 'a later announcement revives the row');
  assert.equal(store.status('session-a').supersededAt, null);
  assert.equal(store.owner(GROUP.conversationKey), 'session-a');
  store.close();
});

test('detaching twice reports the second one as a no-op', () => {
  const store = createIdentityStore({ file: tempDb(), log: memoryLog() });
  store.remember('session-a', GROUP);
  assert.equal(store.supersede('session-a'), true);
  assert.equal(store.supersede('session-a'), false);
  assert.equal(store.supersede('session-unknown'), false);
  store.close();
});

test('the newest live session owns a conversation after a switch', () => {
  let clock = 1_000_000;
  const store = createIdentityStore({ file: tempDb(), log: memoryLog(), now: () => clock });
  store.remember('session-a', GROUP);
  clock += 1_000;
  store.remember('session-b', GROUP);
  // The messenger announces the new binding and reports the old one as detached.
  store.supersede('session-a');

  assert.equal(store.owner(GROUP.conversationKey), 'session-b');
  assert.equal(store.owner('group:-1003909414176:99'), null, 'an unknown conversation has no owner');
  assert.equal(store.owner(''), null);
  store.close();
});

test('a database written before the detach column is migrated in place', () => {
  const file = tempDb();
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    CREATE TABLE session_identity (
      session_id TEXT PRIMARY KEY,
      seen_at    INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      identity   TEXT NOT NULL
    );
  `);
  legacy.prepare('INSERT INTO session_identity (session_id, seen_at, updated_at, identity) VALUES (?, ?, ?, ?)')
    .run('session-old', 1, 1, JSON.stringify(GROUP));
  legacy.close();

  const store = createIdentityStore({ file, log: memoryLog() });
  assert.deepEqual(store.get('session-old'), GROUP, 'the existing row survives the migration');
  assert.equal(store.status('session-old').supersededAt, null);
  assert.equal(store.owner(GROUP.conversationKey), 'session-old');
  assert.equal(store.supersede('session-old'), true);
  store.close();
});
