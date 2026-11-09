import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DELEGATION_TOOL_NAMES,
  STOCK_TOOL,
  createDelegationExecutor,
  delegationToolDefinitions,
  probeStockTransport
} from '../lib/delegation.mjs'

const assistants = [
  { id: 'a-kesha', name: 'Кеша', prompt: 'p1' },
  { id: 'a-dushman', name: 'Душман', prompt: 'p2' }
]

const makeHost = ({ startFails = false, stockMissing = false } = {}) => {
  const calls = []
  const intents = []
  const stock = {
    name: STOCK_TOOL.fork,
    execute: async (args, exec) => {
      calls.push({ step: 'stock', args, agent: exec?.agent ?? null })
      if (startFails) throw new Error('transport failed')
      return { kind: 'activation', subagentId: 'child-1' }
    }
  }
  const tools = {
    get: (name, scope) => (stockMissing ? null : (scope === undefined ? null : stock))
  }
  const executor = createDelegationExecutor({
    pairFor: (sessionId, agent) => {
      calls.push({ step: 'pair', sessionId, agent: agent ?? null })
      return { resolved: { assistant: assistants[0], user: { id: 'u-1' } } }
    },
    stateOf: () => ({ assistants }),
    pushIntent: (entry) => { const stored = { ...entry, id: `i-${intents.length}` }; intents.push(stored); return stored },
    dropIntent: (id) => { const index = intents.findIndex((item) => item.id === id); if (index >= 0) intents.splice(index, 1) },
    tools: () => tools,
    log: null
  })
  const exec = { agent: { id: 'session-parent', session: { id: 'session-parent' } }, signal: undefined }
  return { executor, calls, intents, exec }
}

test('the intent is queued before the stock transport is called', async () => {
  const { executor, calls, intents, exec } = makeHost()
  const value = await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'review' }, exec)
  assert.deepEqual(value, { kind: 'activation', subagentId: 'child-1' })
  // The pair is resolved WITH the calling agent: transport lives on it.
  assert.deepEqual(calls[0], { step: 'pair', sessionId: 'session-parent', agent: exec.agent })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].args, { prompt: 'проверь', description: 'review' })
  // The stock tool is asked with the same agent, so the host still knows the parent.
  assert.equal(calls[1].agent, exec.agent)
  assert.equal(intents.length, 1)
  assert.deepEqual(
    { parentSession: intents[0].parentSession, assistant: intents[0].assistant, user: intents[0].user },
    { parentSession: 'session-parent', assistant: 'a-dushman', user: 'u-1' }
  )
})

test('a failed start drops the intent again', async () => {
  const { executor, intents, exec } = makeHost({ startFails: true })
  await assert.rejects(() => executor('fork')({ prompt: 'x', description: 'd' }, exec), /transport failed/)
  assert.equal(intents.length, 0)
})

test('an omitted assistant inherits the parent persona through the queue', async () => {
  const { executor, intents, calls, exec } = makeHost()
  await executor('spawn')({ prompt: 'x', description: 'd' }, exec)
  // Children are never resolved by rules, so "inherit" has to be an explicit intent:
  // without it the child would render no persona at all.
  assert.equal(intents.length, 1)
  assert.equal(intents[0].assistant, 'a-kesha')
  assert.equal(intents[0].parentSession, 'session-parent')
  assert.equal(calls.filter((call) => call.step === 'stock').length, 1)
})

test('unknown assistant is rejected before anything is queued or called', async () => {
  const { executor, intents, calls, exec } = makeHost()
  await assert.rejects(
    () => executor('fork')({ assistant: 'a-nobody', prompt: 'x', description: 'd' }, exec),
    /unknown assistant "a-nobody".*a-dushman/s
  )
  assert.equal(intents.length, 0)
  assert.equal(calls.filter((call) => call.step === 'stock').length, 0)
})

test('a host without the stock tool refuses instead of delegating blind', async () => {
  const { executor, exec } = makeHost({ stockMissing: true })
  await assert.rejects(
    () => executor('fork')({ prompt: 'x', description: 'd' }, exec),
    /delegation is unavailable on this host/
  )
})

test('both tools carry the assistant parameter and a valid schema', () => {
  const definitions = delegationToolDefinitions({ execute: () => async () => ({}) })
  assert.deepEqual(definitions.map((d) => d.name).sort(), [DELEGATION_TOOL_NAMES.spawn, DELEGATION_TOOL_NAMES.fork].sort())
  for (const definition of definitions) {
    assert.equal(definition.parameters.type, 'object')
    assert.ok(definition.parameters.properties.assistant)
    assert.deepEqual(definition.parameters.required, ['prompt', 'description'])
    // `ctx.tools.register` forwards parameters to the provider unchanged, so the
    // short defineTool form (`required: true` inside a property) must never appear.
    for (const property of Object.values(definition.parameters.properties)) {
      assert.equal(Object.hasOwn(property, 'required'), false)
    }
  }
})

test('the transport probe reports a missing stock tool', () => {
  assert.equal(probeStockTransport({ tools: null, agent: {}, kind: 'fork' }).ok, false)
  const missing = probeStockTransport({ tools: { get: () => null }, agent: {}, kind: 'fork' })
  assert.equal(missing.ok, false)
  assert.match(missing.violations[0], /stock tool "subagent_fork"/)
  const present = probeStockTransport({ tools: { get: (name, scope) => (scope === undefined ? null : { execute: () => {} }) }, agent: {}, kind: 'fork' })
  assert.equal(present.ok, true)
})
