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
    rootOf: (sessionId) => sessionId === 'session-parent' ? 'session-root' : sessionId,
    personaFor: ({ assistantId, userId }) => {
      calls.push({ step: 'persona', assistantId, userId })
      return `Ты ${assistantId}`
    },
    stateOf: () => ({ assistants }),
    pushIntent: (entry) => { const stored = { ...entry, id: `i-${intents.length}` }; intents.push(stored); return stored },
    dropIntent: (id) => { const index = intents.findIndex((item) => item.id === id); if (index >= 0) intents.splice(index, 1) },
    noHistoryNote: 'Контекста у тебя нет: сессия, из которой тебя запустили, ещё не завершила ни одного хода, поэтому наследовать было нечего. Работай по тексту задания.',
    tools: () => tools,
    log: null
  })
  // Default: the parent has finished a turn, so a fork really does inherit something.
  const exec = {
    agent: { id: 'session-parent', session: { id: 'session-parent', ownEvents: () => [{ type: 'turn/end' }] } },
    signal: undefined
  }
  return { executor, calls, intents, exec }
}

test('the intent is queued before the stock transport is called', async () => {
  const { executor, calls, intents, exec } = makeHost()
  const value = await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'review' }, exec)
  assert.deepEqual(value, { kind: 'activation', subagentId: 'child-1' })
  // The pair is resolved WITH the calling agent: transport lives on it. That single lookup
  // is enough — the persona decision compares with the PARENT, not with the root.
  assert.deepEqual(calls[0], { step: 'pair', sessionId: 'session-parent', agent: exec.agent })
  assert.equal(calls.filter((call) => call.step === 'pair').length, 1, 'no root lookup any more')
  const stock = calls.find((call) => call.step === 'stock')
  assert.match(stock.args.prompt, /проверь$/)
  assert.equal(stock.args.description, 'review')
  // The stock tool is asked with the same agent, so the host still knows the parent.
  assert.equal(calls.find((call) => call.step === 'stock').agent, exec.agent)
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
    // Two delegations must never interleave: the intent queue is order-based.
    assert.equal(definition.isConcurrencySafe(), false)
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

test('the child persona rides in the task text, and only when it differs from the root', async () => {
  const { executor, calls, intents, exec } = makeHost()
  await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь код', description: 'review' }, exec)

  const stock = calls.find((call) => call.step === 'stock')
  // The system prompt of every descendant is the root's, so the persona is stated in
  // the task instead: it lands after the shared cache prefix, wrapped as a switch.
  assert.match(stock.args.prompt, /^Ты a-dushman\n\nпроверь код$/)
  assert.equal(calls.some((call) => call.step === 'persona'), true)
  // The intent carries the lineage the binding will be written from.
  assert.equal(intents[0].root, 'session-root')
  assert.equal(intents[0].kind, 'fork')
  assert.equal(intents[0].needContext, true, 'a fork carries the context flag')
})

test('inheriting the root persona adds no block: it is already in the system prompt', async () => {
  const { executor, calls, exec, intents } = makeHost()
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  assert.equal(stock.args.prompt, 'проверь код')
  assert.equal(calls.some((call) => call.step === 'persona'), false)
  assert.equal(intents[0].assistant, 'a-kesha')
})

test('a context-free child carries no persona block and is its own root', async () => {
  const { executor, calls, intents, exec } = makeHost()
  await executor('spawn')({ assistant: 'a-dushman', prompt: 'сделай', description: 'task' }, exec)

  const stock = calls.find((call) => call.step === 'stock')
  // No inherited prefix exists, so the persona belongs in the child's own system prompt:
  // the task text stays exactly as written.
  assert.equal(stock.args.prompt, 'сделай')
  assert.equal(calls.some((call) => call.step === 'persona'), false)
  assert.equal(intents[0].needContext, false)
  assert.equal(intents[0].root, null, 'no root to inherit: the child is its own root')
})

test('a fork with nothing to inherit says so in the task', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => [{ type: 'turn/start' }]
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  // Nothing inherited: the child is told so, AND it gets a persona block, because there is
  // no inherited history that could state who it is.
  assert.match(stock.args.prompt, /Контекста у тебя нет/, 'the child is told there is no history')
  assert.match(stock.args.prompt, /^Ты a-kesha/, 'a block is stated when nothing is inherited')
  assert.match(stock.args.prompt, /проверь код$/)
})

test('a fork with a completed turn in the parent stays silent about history', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => [{ type: 'turn/start' }, { type: 'turn/end' }]
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  assert.equal(stock.args.prompt, 'проверь код')
})

test('a spawn never claims to have inherited anything', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => []
  await executor('spawn')({ prompt: 'сделай', description: 'task' }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  assert.equal(stock.args.prompt, 'сделай')
})

test('the persona decision compares with the PARENT, not with the tree root', async () => {
  const calls = []
  const stock = { execute: async (args) => { calls.push(args); return { kind: 'activation', subagentId: 'x' } } }
  // Root is Кеша; the caller is Душман, itself a fork child.
  const pairs = {
    'session-caller': { resolved: { assistant: { id: 'a-dushman' }, user: { id: 'u-1' } } },
    'session-root': { resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-1' } } }
  }
  const make = () => createDelegationExecutor({
    pairFor: (sessionId) => pairs[sessionId] ?? pairs['session-caller'],
    stateOf: () => ({ assistants: [{ id: 'a-kesha' }, { id: 'a-dushman' }, { id: 'a-sergey' }] }),
    pushIntent: (entry) => ({ ...entry, id: 'i' }),
    dropIntent: () => {},
    rootOf: () => 'session-root',
    personaFor: () => '# Важно\n\nТы — другой ассистент',
    tools: () => ({ get: (name, scope) => (scope === undefined ? null : stock) }),
    log: null
  })
  const exec = { agent: { id: 'session-caller', session: { id: 'session-caller', ownEvents: () => [{ type: 'turn/end' }] } } }

  // Душман → Душман: the parent's persona is already in the inherited history, so no block
  // — even though it differs from the root's.
  await make()('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'd' }, exec)
  assert.equal(calls[0].prompt, 'проверь', 'no block for an unchanged persona')

  // Душман → Сергей: a different persona has to be stated.
  await make()('fork')({ assistant: 'a-sergey', prompt: 'проверь', description: 'd' }, exec)
  assert.match(calls[1].prompt, /^# Важно/, 'a changed persona is stated')

  // Душман → Кеша (the root): also a change, and history says Душман, so it must be stated.
  await make()('fork')({ assistant: 'a-kesha', prompt: 'проверь', description: 'd' }, exec)
  assert.match(calls[2].prompt, /^# Важно/)
})

test('model selection travels through our tools, so a persona does not cost a model choice', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({
    prompt: 'сделай', description: 'task', provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoning_effort: 'high'
  }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  assert.equal(stock.args.provider, 'deepseek-official')
  assert.equal(stock.args.model, 'deepseek-v4-pro')
  assert.equal(stock.args.reasoning_effort, 'high')
})

test('blank model fields are not forwarded at all', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({ prompt: 'сделай', description: 'task', provider: '   ', model: '' }, exec)
  const stock = calls.find((call) => call.step === 'stock')
  assert.equal('provider' in stock.args, false)
  assert.equal('model' in stock.args, false)
})

test('a same-assistant fork inside the first turn still gets a block: it inherited nothing', async () => {
  const calls = []
  const stock = { execute: async (args) => { calls.push(args); return { kind: 'activation' } } }
  const executor = createDelegationExecutor({
    pairFor: () => ({ resolved: { assistant: { id: 'a-dushman' }, user: { id: 'u-1' } } }),
    stateOf: () => ({ assistants: [{ id: 'a-dushman' }] }),
    pushIntent: (entry) => ({ ...entry, id: 'i' }),
    dropIntent: () => {},
    rootOf: () => 'session-root',
    personaFor: () => '# Важно\n\nТы — Душман',
    noHistoryNote: 'контекста нет',
    tools: () => ({ get: (name, scope) => (scope === undefined ? null : stock) }),
    log: null
  })
  // The caller has completed NOTHING of its own: whatever turn/end events its log carries
  // were inherited from ITS parent, and those do not get seeded further.
  const exec = {
    agent: {
      id: 'c1',
      session: {
        id: 'c1',
        ownEvents: () => [{ type: 'turn/start' }],
        snapshotEvents: () => [{ type: 'turn/start' }, { type: 'turn/end' }]
      }
    }
  }
  await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'd' }, exec)
  assert.match(calls[0].prompt, /^# Важно/, 'no history means the persona has to be stated')
  assert.match(calls[0].prompt, /контекста нет/)
})
