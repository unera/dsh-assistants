import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPersonaPrompt } from '../lib/personaPrompt.mjs';
import { renderPrompt } from '../lib/prompt.mjs';
import { demoteHeadings } from '../lib/markdown.mjs';
import { createResolver } from '../lib/resolve.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { createRoutes } from '../lib/routes.mjs';
import * as memory from '../lib/memory.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';

function harness() {
  const { home, store, log } = storeWith(stateWith({
    sessions: { 'session-1': { assistant: 'a-kesha', user: 'u-unera', source: 'manual' } }
  }));
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  return { store, resolver, log };
}

test('persona_prompt returns target persona, pair au/ua memory, and no mneme data', () => {
  const { store, resolver } = harness();
  store.state.assistants.find((entry) => entry.id === 'a-ada').prompt = 'Ты Ада.\n# Assistant-specific heading\nAssistant-specific text';
  store.addMemory('au:a-ada:u-unera', 'Ada knows the user prefers short answers.');
  store.addMemory('ua:u-unera:a-ada', 'Ada should be concise.');
  store.addMemory('mneme:a-ada:u-unera', 'must never be included');
  const result = buildPersonaPrompt({ store, resolver, targetId: 'a-ada', sessionId: 'session-1' });
  const assistant = store.state.assistants.find((entry) => entry.id === 'a-ada');
  const user = store.state.users.find((entry) => entry.id === 'u-unera');
  const direct = renderPrompt({
    assistant,
    user,
    aboutUser: store.memoryOf('au:a-ada:u-unera'),
    forUser: store.memoryOf('ua:u-unera:a-ada'),
    availableAssistants: store.state.assistants,
    availableUsers: [],
    includePersonaDirective: false
  });
  assert.equal(demoteHeadings(direct.text), result.text);
  assert.equal(result.ok, true);
  assert.equal(result.assistantId, 'a-ada');
  assert.equal(result.userId, 'u-unera');
  assert.match(result.text, /Твоё имя — Ада/);
  assert.match(result.text, /Assistant-specific text/);
  assert.match(result.text, /## Assistant-specific heading/);
  assert.doesNotMatch(result.text, /```markdown[\s\S]*## Действуй/);
  assert.match(result.text, /Ada knows the user prefers short answers/);
  assert.match(result.text, /Ada should be concise/);
  assert.doesNotMatch(result.text, /must never be included/);
  assert.match(result.text, /## кто ты/);
  assert.match(result.text, /## доступные ассистенты и пользователи/);
  assert.match(result.text, /## Запуск сабагентов/);
  assert.match(result.text, /Для запуска сабагента используй идентификатор/);
  assert.doesNotMatch(result.text, /- UNera \(user;/);
  assert.doesNotMatch(result.text, /Действуй как выбранная персона/);
  assert.match(result.text, /Кеша \(ассистент; идентификатор: a-kesha; роль:/);
  assert.doesNotMatch(result.text.replace(/```markdown[\s\S]*?```/g, ''), /^# (?!#)/m);
  assert.ok(result.text.indexOf('## кто ты') < result.text.indexOf('## с кем ты общаешься'));
  assert.ok(result.text.indexOf('## с кем ты общаешься') < result.text.indexOf('## доступные ассистенты и пользователи'));
  assert.ok(result.text.indexOf('## доступные ассистенты и пользователи') < result.text.indexOf('## о том, с кем ты общаешься'));
});

test('empty target falls back to current assistant id', () => {
  const { store, resolver } = harness();
  const result = buildPersonaPrompt({ store, resolver, targetId: '', sessionId: 'session-1' });
  assert.equal(result.ok, true);
  assert.equal(result.assistantId, 'a-kesha');
  assert.match(result.text, /Твоё имя — Кеша/);
});

test('unknown target is rejected', () => {
  const { store, resolver } = harness();
  const result = buildPersonaPrompt({ store, resolver, targetId: 'a-missing', sessionId: 'session-1' });
  assert.deepEqual(result, { ok: false, error: 'unknown-assistant', assistantId: 'a-missing' });
});

test('persona_prompt HTTP route accepts one target and returns base prompt', async () => {
  const { store, resolver } = harness();
  store.state.assistants.find((entry) => entry.id === 'a-ada').prompt = 'Ты Ада.\n# HTTP assistant heading\nHTTP assistant text';
  const routes = createRoutes({
    store,
    resolver,
    memory,
    personaPrompt: ({ targetId, sessionId }) => buildPersonaPrompt({ store, resolver, targetId, sessionId })
  });
  const body = Buffer.from(JSON.stringify({ target: 'a-ada', session: 'session-1' }));
  const request = {
    method: 'POST',
    url: '/__as/persona_prompt',
    async *[Symbol.asyncIterator]() { yield body; }
  };
  let status = 0;
  let text = '';
  const response = { writeHead(code) { status = code; }, end(value) { text = value; } };
  await routes.handler(request, response);
  assert.equal(status, 200);
  const result = JSON.parse(text);
  assert.equal(result.assistantId, 'a-ada');
  assert.match(result.text, /Твоё имя — Ада/);
  assert.match(result.text, /HTTP assistant text/);
  assert.match(result.text, /## HTTP assistant heading/);
});
