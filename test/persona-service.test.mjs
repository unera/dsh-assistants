import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPersonaService } from '../lib/persona-service.mjs'

test('the service reports the assistant and the user of a session', () => {
  const service = createPersonaService({
    resolver: {
      forSession: (sessionId) => ({
        sessionId,
        transport: 'nodes',
        assistant: { id: 'a-kesha', name: 'Кеша', icon: '🦜', prompt: 'ты Кеша' },
        user: { id: 'u-unera', name: 'UNera', prompt: 'имя: UNera' },
      }),
    },
  })

  assert.deepEqual(service.personaOf('session-1'), {
    assistant: { id: 'a-kesha', name: 'Кеша', icon: '🦜' },
    user: { id: 'u-unera', name: 'UNera', icon: '' },
    transport: 'nodes',
  })
})

test('a session with nothing assigned answers with nulls, not a crash', () => {
  const service = createPersonaService({
    resolver: { forSession: () => ({ transport: 'unknown', assistant: null, user: null }) },
  })
  assert.deepEqual(service.personaOf('session-2'), { assistant: null, user: null, transport: 'unknown' })
})

test('a resolver that throws is a warning and an empty answer', () => {
  const lines = []
  const service = createPersonaService({
    resolver: { forSession: () => { throw new Error('rules are broken') } },
    log: { warn: (line) => lines.push(line), info: () => {} },
  })
  assert.deepEqual(service.personaOf('session-3'), { assistant: null, user: null, transport: 'unknown' })
  assert.equal(lines.length, 1)
  assert.match(lines[0], /personaOf\(session-3\) failed/)
})

test('the real resolver turns a stored assistant into a name', async () => {
  const { storeWith, stateWith } = await import('./helpers.mjs')
  const { createResolver } = await import('../lib/resolve.mjs')
  const { createIdentityStore } = await import('../lib/identity-store.mjs')
  const { join } = await import('node:path')
  const { home, store, log } = storeWith(stateWith())
  // The identity resolver reads a sqlite store, not the assistants state: without it every
  // session looks like an unknown transport.
  const identityStore = createIdentityStore({ file: join(home, 'identity.sqlite'), log })
  try {
    const resolver = createResolver({ store, identity: { resolveSync: () => ({ transport: 'nodes' }) }, log })
    const service = createPersonaService({ resolver, log })

    const persona = service.personaOf('session-1')
    assert.equal(persona.assistant.name, 'Кеша', 'the default assistant from the store')
    assert.equal(persona.user.name, 'UNera')
    assert.equal(persona.transport, 'nodes')
  } finally {
    identityStore.close()
  }
})
