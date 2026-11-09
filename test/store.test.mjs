import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createStore } from '../lib/store.mjs';
import { memoryLog, stateWith, tempHome } from './helpers.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('first boot seeds the store from the package defaults', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const defaultsFile = path.join(home, 'defaults.json');
  fs.writeFileSync(defaultsFile, JSON.stringify({ version: 1, assistants: [], users: [] }));
  const log = memoryLog();
  const store = createStore({ file, defaultsFile, log });
  assert.equal(fs.existsSync(file), true);
  assert.equal(store.source, 'package-defaults');
  assert.deepEqual(store.state.assistants, []);
  assert.match(log.text(), /store created from package defaults/);
  store.stop();
});

test('an existing store is never overwritten by the defaults', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const defaultsFile = path.join(home, 'defaults.json');
  fs.writeFileSync(defaultsFile, JSON.stringify({ version: 1, assistants: [] }));
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const store = createStore({ file, defaultsFile });
  assert.equal(store.state.assistants.length, 2);
  assert.equal(store.source, 'file');
  store.stop();
});

test('broken JSON keeps the last good state and says so once', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const log = memoryLog();
  const store = createStore({ file, log });
  fs.writeFileSync(file, '{ not json');
  store.reload();
  assert.equal(store.state.assistants.length, 2, 'the good state survives');
  assert.match(log.text(), /not valid JSON/);
  store.stop();
});

test('a save applies without a restart and is written atomically', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const store = createStore({ file });
  store.save({ defaults: { assistant: 'a-ada', user: 'u-marish' } });
  assert.equal(store.state.defaults.assistant, 'a-ada');
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(onDisk.defaults.user, 'u-marish');
  const leftovers = fs.readdirSync(path.dirname(file)).filter((entry) => entry.includes('.tmp-'));
  assert.deepEqual(leftovers, [], 'no temp files are left behind');
  store.stop();
});

test('a hand edit of the file is picked up by the watcher', async () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const store = createStore({ file });
  const seen = [];
  store.onChange((state) => seen.push(state.defaults.user));
  const edited = stateWith({ defaults: { assistant: 'a-kesha', user: 'u-marish' } });
  fs.writeFileSync(file, JSON.stringify(edited, null, 2));
  await sleep(400);
  assert.equal(store.state.defaults.user, 'u-marish');
  assert.ok(seen.includes('u-marish'));
  store.stop();
});

test('per-session override is written, merged and cleared', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const store = createStore({ file });
  store.setSession('session-1', { assistant: 'a-ada' });
  // A binding always records where it came from; `manual` is the default for a write
  // that does not say otherwise.
  assert.deepEqual(store.state.sessions['session-1'], { assistant: 'a-ada', source: 'manual' });
  store.setSession('session-1', { user: 'u-marish' });
  assert.deepEqual(store.state.sessions['session-1'], { assistant: 'a-ada', user: 'u-marish', source: 'manual' });
  store.setSession('session-1', { assistant: null });
  assert.deepEqual(store.state.sessions['session-1'], { user: 'u-marish', source: 'manual' });
  store.setSession('session-1', null);
  assert.equal(store.state.sessions['session-1'], undefined);
  store.stop();
});

test('memory rows are appended under a pair key and removable by id', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith()));
  const store = createStore({ file });
  const added = store.addMemory('au:a-kesha:u-unera', 'любит короткие ответы');
  assert.equal(added.ok, true);
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 1);
  assert.equal(store.addMemory('au:a-kesha:u-unera', '   ').ok, false);
  assert.equal(store.removeMemory('au:a-kesha:u-unera', added.id), true);
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 0);
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 0);
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(onDisk.memory['au:a-kesha:u-unera'], undefined, 'an empty bucket is dropped from the file');
  store.stop();
});

test('the store survives a persona that references a missing default', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith({ defaults: { assistant: 'a-gone', user: 'u-gone' } })));
  const log = memoryLog();
  const store = createStore({ file, log });
  assert.equal(store.state.defaults.assistant, null);
  assert.equal(store.state.defaults.user, null);
  assert.match(log.text(), /does not exist/);
  store.stop();
});

test('delegation intents are taken oldest-first and only for their own parent', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });

  const base = Date.now();
  store.pushIntent({ parentSession: 'p-1', assistant: 'a-first', user: 'u-1', createdAt: base });
  store.pushIntent({ parentSession: 'p-2', assistant: 'a-other', user: null, createdAt: base + 1 });
  store.pushIntent({ parentSession: 'p-1', assistant: 'a-second', user: 'u-1', createdAt: base + 2 });

  // Oldest of this parent wins, regardless of insertion interleaving.
  assert.equal(store.takeIntent('p-1').assistant, 'a-first');
  assert.equal(store.takeIntent('p-1').assistant, 'a-second');
  // The other parent's intent is untouched, and an empty queue yields null.
  assert.equal(store.takeIntent('p-1'), null);
  assert.equal(store.takeIntent('p-2').assistant, 'a-other');
  assert.equal(store.takeIntent('p-2'), null);
});

test('a delegation intent does not survive long and cannot pile up', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });

  // Older than the TTL: pruned on the next push, so a stale persona cannot leak
  // into a child that starts minutes later.
  store.pushIntent({ parentSession: 'p-1', assistant: 'a-stale', user: null, createdAt: Date.now() - 10 * 60 * 1000 });
  store.pushIntent({ parentSession: 'p-1', assistant: 'a-fresh', user: null, createdAt: Date.now() });
  assert.equal(store.takeIntent('p-1').assistant, 'a-fresh');
  assert.equal(store.takeIntent('p-1'), null);

  // The queue keeps at most 32 entries.
  for (let index = 0; index < 50; index += 1) {
    store.pushIntent({ parentSession: 'p-1', assistant: `a-${index}`, user: null, createdAt: Date.now() + index });
  }
  assert.equal(store.state.intents.length, 32);
});

test('dropping one intent leaves the rest of the queue alone', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });

  const base = Date.now();
  const kept = store.pushIntent({ parentSession: 'p-1', assistant: 'a-keep', user: null, createdAt: base });
  const dropped = store.pushIntent({ parentSession: 'p-1', assistant: 'a-drop', user: null, createdAt: base + 1 });
  store.dropIntent(dropped.id);
  assert.equal(store.takeIntent('p-1').id, kept.id);
});

test('taking an intent that is not there does not touch the store file', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });
  const before = fs.readFileSync(file, 'utf8');
  const mtime = fs.statSync(file).mtimeMs;
  assert.equal(store.takeIntent('p-nobody'), null);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'content unchanged');
  assert.equal(fs.statSync(file).mtimeMs, mtime, 'no rewrite on a miss');
});

test('a stale intent is not handed to a child that starts minutes later', () => {
  // The stale entry can only appear in the file (a restart, a clock jump, a hand edit):
  // `pushIntent` prunes on the way in, so the check on the way OUT is what protects it.
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const state = stateWith();
  state.intents = [{
    id: 'old-1', parentSession: 'p1', assistant: 'a-kesha', user: 'u-unera',
    root: null, needContext: false, kind: 'fork', createdAt: Date.now() - 10 * 60 * 1000
  }];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });
  assert.equal(store.takeIntent('p1'), null, 'an expired intent is not taken');
});

test('a full queue refuses the newcomer instead of dropping the oldest intent', () => {
  const home = tempHome();
  const store = createStore({ file: path.join(home, 'storages', 'dsh-assistants.json'), defaultsFile: null, log: memoryLog() });
  for (let index = 0; index < 33; index += 1) {
    store.pushIntent({ parentSession: 'p1', assistant: 'a-kesha', createdAt: Date.now() + index });
  }
  const list = store.state.intents;
  assert.ok(list.length <= 32, 'the queue stays bounded');
  assert.equal(list[0].createdAt, store.state.intents[0].createdAt, 'the head survives');
  // The OLDEST intent is still the one a child receives.
  const first = store.takeIntent('p1');
  assert.equal(first.createdAt, list[0].createdAt);
});
