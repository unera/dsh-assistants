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

test('the model policy and its slots travel through one save', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });
  // Default: inherit, both slots empty — the panel must render without a first save.
  assert.deepEqual(store.state.models, {
    policy: 'inherit',
    advanced: { provider: '', model: '', effort: '' },
    simple: { provider: '', model: '', effort: '' }
  });
  store.save({ models: { policy: 'card', advanced: { provider: 'p', model: 'm', effort: 'high' } } });
  assert.equal(store.state.models.policy, 'card');
  assert.deepEqual(store.state.models.advanced, { provider: 'p', model: 'm', effort: 'high' });
  assert.deepEqual(store.state.models.simple, { provider: '', model: '', effort: '' });
  // Reloaded from disk, the same decision comes back.
  const again = createStore({ file, defaultsFile: null, log: memoryLog() });
  assert.equal(again.state.models.policy, 'card');
  assert.equal(again.state.models.advanced.model, 'm');
  again.stop();
  store.stop();
});

test('a binding written under a generated child id is what a lookup finds', () => {
  const home = tempHome();
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(stateWith(), null, 2));
  const store = createStore({ file, defaultsFile: null, log: memoryLog() });
  // Exactly what the delegation tool does: the id exists in the store before the session.
  store.setSession('11111111-2222-3333-4444-555555555555', {
    assistant: 'a-kesha', user: 'u-unera', parent: 'p-root', root: 'p-root', needContext: true, kind: 'fork', source: 'subagent'
  });
  assert.equal(store.state.sessions['11111111-2222-3333-4444-555555555555'].assistant, 'a-kesha');
  // A failed start removes it again, leaving no persona waiting for a session.
  store.setSession('11111111-2222-3333-4444-555555555555', null);
  assert.equal(store.state.sessions['11111111-2222-3333-4444-555555555555'], undefined);
  store.stop();
});
