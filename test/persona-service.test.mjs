import test from 'node:test';
import assert from 'node:assert/strict';

import { createSubagentPersonaResolver, SUBAGENT_PERSONA_SERVICE } from '../lib/personaService.mjs';
import { assistantsPrompt } from '../lib/assistantsPrompt.mjs';
import { createPlugin } from '../index.mjs';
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
  const { store } = storeWith(stateWith({
    memory: {
      'au:a-ada:u-unera': [{ text: 'Любит Lua.' }],
      'ua:u-unera:a-ada': [{ text: 'Отвечать коротко.' }],
      'au:a-kesha:u-unera': [{ text: 'Чужая пара.' }]
    }
  }));
  const text = assistantsPrompt({ store, assistantId: 'a-ada', userId: 'u-unera' }).text;
  assert.match(text, /Любит Lua\./);
  assert.match(text, /Отвечать коротко\./);
  assert.doesNotMatch(text, /Чужая пара\./);
});

test('resolver: user comes from the parent, unknown assistant gives empty and no mark', async () => {
  const seen = [];
  const service = createSubagentPersonaResolver({
    userOfParent: (parent) => parent.user,
    promptFor: (pair) => {
      seen.push(pair);
      return pair.assistantId === 'a-ada' ? 'ADA' : '';
    }
  });
  const childOk = {};
  const childBad = {};
  assert.equal(await service.resolve('a-ada', { parent: { user: 'u-unera' }, child: childOk }), 'ADA');
  assert.equal(await service.resolve('a-none', { parent: { user: 'u-unera' }, child: childBad }), '');
  assert.deepEqual(seen, [
    { assistantId: 'a-ada', userId: 'u-unera' },
    { assistantId: 'a-none', userId: 'u-unera' }
  ]);
  assert.equal(service.owns({ ctx: childOk }), true);
  assert.equal(service.owns(childOk), true);
  assert.equal(service.owns({ ctx: childBad }), false);
  assert.equal(service.owns(null), false);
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
  return { plugin, section: sections[0], persona: provided.get('subagentPersona') };
}

test('fork with assistant: chosen persona + parent user, plugin section empty for the child', async () => {
  const { section, persona } = mounted();
  assert.ok(persona, 'subagentPersona is provided');
  const parent = { id: 'session-parent', session: { id: 'session-parent' } };
  const childCtx = {};
  const child = { id: 'session-child', session: { id: 'session-child' }, ctx: childCtx };

  const prompt = await persona.resolve('a-ada', { parent, child: childCtx });
  assert.match(prompt, /Ты Ада\./);
  assert.match(prompt, /Имя: UNera\./, 'user of the parent session');
  assert.doesNotMatch(prompt, /Ты Кеша\./);

  assert.equal(section.text({ agent: child }), '', 'no second persona for the forked child');
  const parentText = section.text({ agent: parent });
  assert.match(parentText, /Ты Кеша\./, 'the parent keeps its rules persona');
});

test('fork with unknown assistant: empty prompt, child not muted', async () => {
  const { section, persona } = mounted();
  const childCtx = {};
  const prompt = await persona.resolve('a-none', {
    parent: { id: 'session-parent', session: { id: 'session-parent' } },
    child: childCtx
  });
  assert.equal(prompt, '');
  const text = section.text({ agent: { id: 'session-c2', session: { id: 'session-c2' }, ctx: childCtx } });
  assert.match(text, /Ты Кеша\./);
});

test('fork without assistant: resolver is not involved, child gets the section as before', () => {
  const { section } = mounted();
  const text = section.text({ agent: { id: 'session-c3', session: { id: 'session-c3' }, ctx: {} } });
  assert.match(text, /Ты Кеша\./);
});
