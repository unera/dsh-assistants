import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSubagentPersonaResolver, SUBAGENT_PERSONA_SERVICE } from '../lib/personaService.mjs';
import { assistantsPrompt } from '../lib/assistantsPrompt.mjs';
import { createPlugin } from '../index.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';
import { memoryLog, stateWith, storeWith } from './helpers.mjs';

test('service name is what dsh-subagent looks up', () => {
  assert.equal(SUBAGENT_PERSONA_SERVICE, 'subagentPersona');
});

test('assistantsPrompt: nothing given or nothing found is an empty string', () => {
  const { store } = storeWith(stateWith());
  for (const [assistantId, userId] of [[null, null], [undefined, undefined], ['', ''], ['a-none', 'u-none']]) {
    assert.equal(assistantsPrompt({ store, assistantId, userId }).text, '', `${assistantId}/${userId}`);
  }
});

test('assistantsPrompt: assistant only, user only, both', () => {
  const { store } = storeWith(stateWith());
  const onlyAssistant = assistantsPrompt({ store, assistantId: 'a-ada' }).text;
  assert.match(onlyAssistant, /Ты Ада\./);
  assert.doesNotMatch(onlyAssistant, /# с кем ты общаешься/);

  const onlyUser = assistantsPrompt({ store, userId: 'u-unera' }).text;
  assert.match(onlyUser, /Имя: UNera\./);
  assert.doesNotMatch(onlyUser, /# кто ты/);

  const both = assistantsPrompt({ store, assistantId: 'a-ada', userId: 'u-unera' }).text;
  assert.match(both, /Ты Ада\./);
  assert.match(both, /Имя: UNera\./);
  assert.doesNotMatch(both, /# доступные ассистенты и пользователи/);
  assert.doesNotMatch(both, /# Запуск сабагентов/);
});

test('assistantsPrompt includes the pair memory', () => {
  const { store } = storeWith(stateWith());
  const memoryStore = createMemoryStore({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-')), 'memory.sqlite') });
  memoryStore.save({ bucket: 'au', assistantId: 'a-ada', userId: 'u-unera', text: 'Любит Lua.' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-ada', userId: 'u-unera', text: 'Отвечать коротко.' });
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'Чужая пара.' });

  const text = assistantsPrompt({ store, memoryStore, assistantId: 'a-ada', userId: 'u-unera' }).text;
  assert.match(text, /Любит Lua\./);
  assert.match(text, /Отвечать коротко\./);
  assert.match(text, /Чужая пара\./, 'au facts are shared across assistants');
  memoryStore.close();
});

test('resolver: user comes from the parent, unknown assistant gives empty', async () => {
  const seen = [];
  const service = createSubagentPersonaResolver({
    userOfParent: (parent) => parent.user,
    promptFor: (pair) => {
      seen.push(pair);
      return pair.assistantId === 'a-ada' ? 'ADA' : '';
    }
  });
  assert.equal(await service.resolve('a-ada', { parent: { user: 'u-unera' }, child: {} }), 'ADA');
  assert.equal(await service.resolve('a-none', { parent: { user: 'u-unera' }, child: {} }), '');
  assert.deepEqual(seen, [
    { assistantId: 'a-ada', userId: 'u-unera' },
    { assistantId: 'a-none', userId: 'u-unera' }
  ]);
});

test('resolver binds the child only after a persona was built', async () => {
  const bound = [];
  const service = createSubagentPersonaResolver({
    userOfParent: () => 'u-unera',
    promptFor: ({ assistantId }) => assistantId === 'a-ada' ? 'ADA' : '',
    bindChild: (pair) => bound.push(pair)
  });
  const child = { session: { id: 'session-child' } };
  assert.equal(await service.resolve('a-ada', { parent: {}, child }), 'ADA');
  assert.equal(await service.resolve('a-none', { parent: {}, child }), '');
  assert.deepEqual(bound, [{ child, assistantId: 'a-ada', userId: 'u-unera' }]);
});

test('resolver survives a throwing parent lookup', async () => {
  const service = createSubagentPersonaResolver({
    userOfParent: () => { throw new Error('boom'); },
    promptFor: ({ userId }) => `user=${userId}`
  });
  assert.equal(await service.resolve('a-ada', { parent: {}, child: {} }), 'user=null');
});

// End to end through the plugin: a parent session under rules (Кеша × UNera)
// forks with assistant=a-ada.
function mounted() {
  const { home, store } = storeWith(stateWith());
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const sections = [];
  const provided = new Map();
  plugin.mount({
    get: (name) => (name === 'systemPrompt' ? { section: (definition) => { sections.push(definition); return () => {}; } } : null),
    provide: (name, value) => { provided.set(name, value); return () => {}; },
    on: () => {}
  });
  return { plugin, store, section: sections[0], persona: provided.get('subagentPersona') };
}

const parent = { id: 'session-parent', session: { id: 'session-parent' } };
const childOf = (id) => ({ id, session: { id, parentSession: 'session-parent', delegationDepth: 1 }, ctx: {} });

test('fork with assistant: chosen persona + parent user, and the bound child renders it', async () => {
  const { store, section, persona } = mounted();
  assert.ok(persona, 'subagentPersona is provided');
  const child = childOf('session-child');

  const prompt = await persona.resolve('a-ada', { parent, child });
  assert.match(prompt, /Ты Ада\./);
  assert.match(prompt, /Имя: UNera\./, 'user of the parent session');
  assert.doesNotMatch(prompt, /Ты Кеша\./);
  assert.deepEqual(store.state.sessions['session-child'], {
    assistant: 'a-ada', user: 'u-unera', source: 'subagent'
  });

  // The binding written by resolve() is what the child's own section reads: the
  // child renders the persona card, and nothing that would let it recruit others.
  const childText = section.text({ agent: child });
  assert.match(childText, /Ты Ада\./, 'the bound child renders the chosen assistant');
  assert.match(childText, /Имя: UNera\./, 'and the user of the parent session');
  assert.doesNotMatch(childText, /# Список ассистентов и пользователей/, 'no directory for a child');
  assert.doesNotMatch(childText, /dsha_subagent/, 'no launch rules for a child');
  assert.match(section.text({ agent: parent }), /Ты Кеша\./, 'the parent keeps its rules persona');
});

test('fork with unknown assistant: empty prompt', async () => {
  const { persona } = mounted();
  assert.equal(await persona.resolve('a-none', { parent, child: {} }), '');
});

test('a child without a binding gets no plugin section (spawn, nested, plain fork)', () => {
  const { section } = mounted();
  // The live host shape: header fields live under session.header.
  assert.equal(section.text({ agent: { id: 'c-h', session: { id: 'c-h', header: { parentSession: 'session-parent', delegationDepth: 1 } } } }), '');
  assert.equal(section.text({ agent: { id: 'top', session: { id: 'top', header: { origin: 'web' } } } }) === '', false);
  assert.equal(section.text({ agent: childOf('session-c3') }), '');
  assert.equal(section.text({ agent: { id: 's-deep', session: { id: 's-deep', delegationDepth: 2 } } }), '');
  assert.equal(section.text({ agent: { id: 's-p', session: { id: 's-p', parentSession: 'session-parent' } } }), '');
});

test('a child with no binding takes the oldest intent of its parent and keeps it', async () => {
  const { store, section } = mounted();
  const child = childOf('session-intent-child');

  // Two delegations queued in call order: the child that renders first is the first.
  store.pushIntent({ parentSession: 'session-parent', assistant: 'a-ada', user: 'u-unera', createdAt: Date.now() });
  store.pushIntent({ parentSession: 'session-parent', assistant: 'a-kesha', user: 'u-marish', createdAt: Date.now() + 1 });

  const text = section.text({ agent: child });
  assert.match(text, /Ты Ада\./, 'the oldest intent wins');
  assert.match(text, /Имя: UNera\./);
  assert.doesNotMatch(text, /# Список ассистентов и пользователей/, 'no directory for a child');

  // The intent is consumed and the binding persists, so later turns stay Ада even
  // after the queue is empty.
  assert.equal(store.state.intents.length, 1);
  assert.deepEqual(store.state.sessions['session-intent-child'], {
    assistant: 'a-ada', user: 'u-unera', source: 'subagent'
  });
  assert.match(section.text({ agent: child }), /Ты Ада\./);
});

test('an intent for another parent never binds this child', () => {
  const { store, section } = mounted();
  store.pushIntent({ parentSession: 'session-elsewhere', assistant: 'a-ada', user: 'u-unera', createdAt: Date.now() });
  assert.equal(section.text({ agent: childOf('session-orphan-child') }), '');
  // Untouched, because nothing took it.
  assert.equal(store.state.intents.length, 1);
});
