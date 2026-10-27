import test from 'node:test';
import assert from 'node:assert/strict';

import { createSubagentPersonaResolver, SUBAGENT_PERSONA_SERVICE } from '../lib/personaService.mjs';
import { createResolver } from '../lib/resolve.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';

test('subagentPersona resolves one target id using parent session context', async () => {
  const { home, store, log } = storeWith(stateWith({
    sessions: { 'parent-1': { assistant: 'a-kesha', user: 'u-unera', source: 'manual' } }
  }));
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  store.addMemory('au:a-ada:u-unera', 'short answers');
  store.addMemory('ua:u-unera:a-ada', 'no filler');
  const service = createSubagentPersonaResolver({ store, resolver });
  assert.equal(SUBAGENT_PERSONA_SERVICE, 'subagentPersona');
  const text = await service.resolve('a-ada', { parent: { id: 'parent-1' }, child: {} });
  assert.match(text, /Твоё имя — Ада/);
  assert.match(text, /short answers/);
  assert.match(text, /no filler/);
});

test('subagentPersona empty target falls back to parent assistant', async () => {
  const { home, store, log } = storeWith(stateWith({
    sessions: { 'parent-1': { assistant: 'a-kesha', user: 'u-unera', source: 'manual' } }
  }));
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const service = createSubagentPersonaResolver({ store, resolver });
  const text = await service.resolve('', { parent: { id: 'parent-1' }, child: {} });
  assert.match(text, /Твоё имя — Кеша/);
});
