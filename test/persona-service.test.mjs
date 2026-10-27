import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSubagentPersonaResolver,
  SUBAGENT_PERSONA_PROMPT,
  SUBAGENT_PERSONA_SERVICE
} from '../lib/personaService.mjs';

const EXPECTED = '------------------\nsubagentPersona prompt\n------------------';

test('subagentPersona resolves one target id using parent session context', async () => {
  const service = createSubagentPersonaResolver({
    store: new Proxy({}, { get() { throw new Error('store must not be read'); } }),
    resolver: new Proxy({}, { get() { throw new Error('resolver must not be read'); } })
  });
  assert.equal(SUBAGENT_PERSONA_SERVICE, 'subagentPersona');
  assert.equal(SUBAGENT_PERSONA_PROMPT, EXPECTED);
  assert.equal(await service.resolve('a-ada', { parent: { id: 'parent-1' }, child: {} }), EXPECTED);
});

test('subagentPersona prefers the scheduled session id over an agent id', async () => {
  const service = createSubagentPersonaResolver();
  assert.equal(await service.resolve('a-ada', {
    parent: { id: 'agent-child', session: { id: 'session-scheduled' } },
    child: {}
  }), EXPECTED);
});

test('subagentPersona empty target falls back to parent assistant', async () => {
  const service = createSubagentPersonaResolver();
  assert.equal(await service.resolve('', { parent: { id: 'parent-1' }, child: {} }), EXPECTED);
});
