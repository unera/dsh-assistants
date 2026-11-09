import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DELEGATION_TOOL_NAMES,
  createDelegationExecutor,
  delegationToolDefinitions,
  probeDelegation
} from '../lib/delegation.mjs'

const assistants = [
  { id: 'a-kesha', name: 'Кеша', prompt: 'p1' },
  { id: 'a-dushman', name: 'Душман', prompt: 'p2' }
]

const makeHost = ({ failStart = false, providers = 'ok' } = {}) => {
  const calls = []
  const bindings = new Map()
  const host = {
    startActivation: async (spec) => {
      calls.push({ step: 'start', spec, boundAtStart: bindings.get(spec.childId) ?? null })
      if (failStart) throw new Error('start failed')
      return { childId: spec.childId, messageId: 'm1' }
    },
    resolveMaxDepth: () => 2,
    getProvider: (name) => {
      if (providers === 'missing') return null
      const base = name === 'spawn'
        ? { inheritsParentContext: false, capabilities: { agentPreset: true } }
        : { inheritsParentContext: true, capabilities: { agentPreset: false } }
      return { ...base, prepareContinuable: () => ({}) }
    }
  }
  const executor = createDelegationExecutor({
    pairFor: () => ({ resolved: { assistant: assistants[0], user: { id: 'u-1' } } }),
    stateOf: () => ({ assistants }),
    bindSession: (id, binding) => { bindings.set(id, binding) },
    unbindSession: (id) => { bindings.delete(id); calls.push({ step: 'unbind', id }) },
    subagents: () => host,
    log: null
  })
  const exec = { agent: { session: { id: 'session-parent' } }, signal: undefined }
  return { executor, calls, bindings, exec }
}

test('fork binds the assistant before the host starts the child', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  const value = await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'review' }, exec)
  assert.equal(value.kind, 'activation')
  assert.equal(calls.length, 1)
  const started = calls[0]
  assert.equal(started.spec.provider, 'fork')
  assert.equal(started.spec.request.parent, exec.agent)
  assert.equal(started.spec.request.maxDepth, 2)
  // The binding existed when the host was asked to start: that is the whole point.
  assert.deepEqual(started.boundAtStart, { assistant: 'a-dushman', user: 'u-1', source: 'subagent' })
  assert.equal(value.subagentId, started.spec.childId)
  assert.ok(bindings.has(value.subagentId))
})

test('spawn uses the spawn provider and can inherit the parent persona', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({ prompt: 'сделай', description: 'task' }, exec)
  assert.equal(calls[0].spec.provider, 'spawn')
  assert.equal(calls[0].boundAtStart.assistant, 'a-kesha')
})

test('unknown assistant is rejected with the known ids', async () => {
  const { executor, calls, exec } = makeHost()
  await assert.rejects(
    () => executor('fork')({ assistant: 'a-nobody', prompt: 'x', description: 'd' }, exec),
    /unknown assistant "a-nobody".*a-dushman/s
  )
  assert.equal(calls.length, 0)
})

test('a failed start rolls the binding back', async () => {
  const { executor, calls, bindings, exec } = makeHost({ failStart: true })
  await assert.rejects(() => executor('fork')({ prompt: 'x', description: 'd' }, exec), /start failed/)
  assert.equal(bindings.size, 0)
  assert.equal(calls.some((call) => call.step === 'unbind'), true)
})

test('a host without the contract refuses instead of delegating blind', async () => {
  const { executor, exec } = makeHost({ providers: 'missing' })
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

test('the contract probe reports what it is missing', () => {
  assert.equal(probeDelegation({ subagents: null }).ok, false)
  const missing = probeDelegation({ subagents: { getProvider: () => null } })
  assert.equal(missing.ok, false)
  assert.equal(missing.violations.some((v) => v.includes('startActivation')), true)
  const host = {
    startActivation: async () => ({}),
    getProvider: (name) => ({
      inheritsParentContext: name === 'fork',
      capabilities: { agentPreset: name === 'spawn' },
      prepareContinuable: () => ({})
    })
  }
  assert.equal(probeDelegation({ subagents: host }).ok, true)
})
