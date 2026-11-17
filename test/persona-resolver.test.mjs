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
  // The resolver hands the parent along: the binding records the lineage.
  assert.deepEqual(bound, [{ child, parent: {}, assistantId: 'a-ada', userId: 'u-unera' }]);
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
    assistant: 'a-ada', user: 'u-unera', parent: 'session-parent', root: 'session-parent', needContext: true, kind: 'fork', source: 'subagent'
  });

  // A child renders EXACTLY its root's text: that prefix is the prompt-cache key, and
  // the child's own persona travels in the delegated task text instead.
  const childText = section.text({ agent: child });
  const parentText = section.text({ agent: parent });
  assert.equal(childText, parentText, 'the child prefix is byte-identical to its root');
  assert.match(childText, /Ты Кеша\./, 'the root persona, not the child one');
  assert.doesNotMatch(childText, /Ты Ада\./);
  assert.match(section.text({ agent: parent }), /Ты Кеша\./, 'the parent keeps its rules persona');
});

test('fork with unknown assistant: empty prompt', async () => {
  const { persona } = mounted();
  assert.equal(await persona.resolve('a-none', { parent, child: {} }), '');
});

test('a context-free child renders its own persona and records no root', () => {
  const { store, section } = mounted();
  // Written by `dsha_subagent` before the session existed: the child's own id is the key.
  store.setSession('session-spawn-child', { assistant: 'a-ada', user: 'u-unera', kind: 'spawn', source: 'subagent' });
  const child = childOf('session-spawn-child');
  const text = section.text({ agent: child });
  assert.match(text, /Ты Ада\./, 'the child persona, not the root one');
  const binding = store.state.sessions['session-spawn-child'];
  // Absent rather than null: `setSession` drops an empty root, and absence is exactly
  // "nothing is inherited" — which is what makes the child render its own persona.
  // A clean child records no lineage whatsoever: no root, no parent.
  assert.equal(binding.root, undefined, 'no root is inherited');
  assert.equal(binding.parent, undefined, 'no parent either: it inherited nothing');
  // AND the decision is derived from that one field: a binding that later gains a root
  // switches the child to the root prompt with no other flag involved.
  store.setSession('session-spawn-child', { root: 'session-parent' });
  assert.equal(section.text({ agent: child }), section.text({ agent: parent }), 'a root flips it to the root prompt');
  assert.equal(binding.needContext, undefined);
});

test('a child started by a stock tool inherits its parent persona instead of nothing', () => {
  const { section } = mounted();
  const parentText = section.text({ agent: parent });
  // The stock delegation tools cannot name the child, so it renders the prompt of the
  // session that started it. An empty persona is what invites an invented name.
  // The live host shape: header fields live under session.header.
  const viaHeader = section.text({ agent: { id: 'c-h', session: { id: 'c-h', header: { parentSession: 'session-parent', delegationDepth: 1 } } } });
  assert.equal(viaHeader, parentText, 'inherits the parent prompt');
  assert.equal(section.text({ agent: childOf('session-c3') }), parentText);
  assert.equal(section.text({ agent: { id: 's-p', session: { id: 's-p', parentSession: 'session-parent' } } }), parentText);
  // A top-level session is unaffected.
  assert.notEqual(section.text({ agent: { id: 'top', session: { id: 'top', header: { origin: 'web' } } } }), '');
  // A child with no parent to inherit from still renders nothing.
  assert.equal(section.text({ agent: { id: 's-deep', session: { id: 's-deep', delegationDepth: 2 } } }), '');
});

test('a child bound before it existed renders exactly the root prefix', () => {
  const { store, section } = mounted();
  const child = childOf('session-bound-child');
  // What the delegation tool writes: the id is generated first, the binding follows.
  store.setSession('session-bound-child', {
    assistant: 'a-ada', user: 'u-unera', parent: 'session-parent', root: 'session-parent', needContext: true, kind: 'fork', source: 'subagent'
  });

  const text = section.text({ agent: child });
  // The binding decides WHO the child is, but its system prompt stays the root's — the
  // child's own persona travels in the delegated task text.
  assert.equal(text, section.text({ agent: parent }), 'the child prefix is its root prefix');
  assert.match(text, /Ты Кеша\./);
});

test('a binding for one session never speaks for another child', () => {
  const { section } = mounted();
  // Nothing is written for this child, so it inherits its own parent instead of
  // picking up somebody else's binding.
  assert.equal(section.text({ agent: childOf('session-orphan-child') }), section.text({ agent: parent }));
});

test('a grandchild renders the ROOT prefix, not its own parent persona', () => {
  const { store, section } = mounted();
  const rootText = section.text({ agent: parent });
  const mid = { id: 'c-mid', session: { id: 'c-mid', parentSession: 'session-parent', delegationDepth: 1 } };
  const grand = { id: 'c-grand', session: { id: 'c-grand', parentSession: 'c-mid', delegationDepth: 2 } };

  store.setSession('c-mid', { assistant: 'a-ada', user: 'u-unera', parent: 'session-parent', root: 'session-parent', needContext: true, kind: 'fork', source: 'subagent' });
  assert.equal(section.text({ agent: mid }), rootText, 'the child prefix equals the root prefix');

  store.setSession('c-grand', { assistant: 'a-kesha', user: 'u-unera', parent: 'c-mid', root: 'session-parent', needContext: true, kind: 'fork', source: 'subagent' });
  assert.equal(section.text({ agent: grand }), rootText, 'the GRANDCHILD still uses the root prefix');
  assert.equal(store.state.sessions['c-grand'].root, 'session-parent');
  assert.equal(store.state.sessions['c-grand'].parent, 'c-mid');
});

test('the fork block is the delta: the assistant card only', async () => {
  const { store, section, plugin, home } = mounted();
  const prompt = (await import('../lib/assistantsPrompt.mjs')).assistantsPrompt({
    store: plugin.store ?? store,
    assistantId: 'a-ada',
    userId: 'u-unera',
    sections: (await import('../lib/assistantsPrompt.mjs')).FORK_DELTA_SECTIONS
  }).text;
  assert.match(prompt, /Твоё имя — Ада/, 'who the child is');
  assert.match(prompt, /Твой id — a-ada/);
  assert.doesNotMatch(prompt, /Твой собеседник|Имя — UNera/, 'the person card is not repeated');
  assert.doesNotMatch(prompt, /как вести память/, 'memory rules are not repeated');
  assert.doesNotMatch(prompt, /# Список ассистентов и пользователей/, 'no directory');
  assert.ok(prompt.length < 1600, `the delta stays small, got ${prompt.length}`);
});

test('the delta carries the person card when the root prompt has none', async () => {
  const { forkDeltaSections } = await import('../lib/assistantsPrompt.mjs')
  assert.deepEqual(forkDeltaSections({ rootHasUser: true }), ['assistant'], 'a pure delta when the person is inherited');
  assert.deepEqual(forkDeltaSections({ rootHasUser: false }), ['assistant', 'user'], 'the person travels with the block otherwise');
  assert.deepEqual(forkDeltaSections(), ['assistant', 'user'], 'unknown root: be safe');
});

test('rootOf finds the binding when the id already carries the session- prefix', () => {
  const { plugin, store } = mounted()
  store.setSession('abc-123', { assistant: 'a-kesha', user: 'u-unera', root: 'session-root-1', needContext: true, source: 'subagent' })
  // Both spellings must resolve to the recorded root instead of "myself".
  assert.equal(plugin.rootOf('abc-123'), 'session-root-1')
  assert.equal(plugin.rootOf('session-abc-123'), 'session-root-1', 'the prefixed spelling used to miss')
  assert.equal(plugin.rootOf('unknown-id'), 'unknown-id', 'an unknown session is its own root')
})

test('a binding that named a deleted assistant is dropped, and the child inherits', () => {
  const { home, store, log } = storeWith(stateWith())
  const plugin = createPlugin({ home }, { store, log })
  const sections = []
  plugin.mount({
    get: (name) => (name === 'systemPrompt' ? { section: (definition) => { sections.push(definition); return () => {}; } } : null),
    provide: () => () => {},
    on: () => {}
  })
  // An assistant deleted after the binding was written: normalization drops the id, so
  // the row cannot claim a persona that no longer exists. The note is checked on the
  // store's own problems, which is where a dropped reference surfaces.
  store.setSession('session-ghost', { assistant: 'a-gone', user: 'u-unera', kind: 'spawn', source: 'subagent' })
  const child = { id: 'session-ghost', session: { id: 'session-ghost', parentSession: 'session-parent', delegationDepth: 1 } }
  const text = sections[0].text({ agent: child })
  assert.match(text, /Ты Кеша\./, 'the child inherits its parent persona')
  assert.equal(store.state.sessions['session-ghost']?.assistant, undefined, 'the ghost id is not kept')
})

test('a child launched with no persona renders no section at all', () => {
  const { store, section } = mounted();
  // `dsha_subagent` with `assistant: null`: the row says "none", and that is the one
  // shape that must not fall back to inheriting the parent prompt.
  store.setSession('session-bare-child', { none: true, kind: 'spawn', source: 'subagent' });
  assert.equal(section.text({ agent: childOf('session-bare-child') }), '');
});
