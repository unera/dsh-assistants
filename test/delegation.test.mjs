import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DELEGATION_TOOL_NAMES,
  SUBAGENT_PROVIDER,
  createDelegationExecutor,
  delegationToolDefinitions,
  hasCompletedTurn,
  resolveAssistantModel
} from '../lib/delegation.mjs'
import { MODEL_POLICIES, MODEL_TIERS, normalizeModelSettings, normalizeModelTier } from '../lib/model.mjs'

const assistants = [
  { id: 'a-kesha', name: 'Кеша', prompt: 'p1' },
  { id: 'a-dushman', name: 'Душман', prompt: 'p2' }
]

const makeHost = ({ startFails = false, noService = false, models = undefined } = {}) => {
  const calls = []
  const bindings = new Map()
  const service = {
    resolveMaxDepth: () => 1,
    startActivation: async (spec) => {
      calls.push({ step: 'start', spec })
      if (startFails) throw new Error('transport failed')
      return { childId: spec.childId, messageId: 'm-1' }
    }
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
    stateOf: () => ({ assistants, ...(models === undefined ? {} : { models }) }),
    subagents: () => (noService ? null : service),
    bindChild: (childId, binding) => bindings.set(childId, binding),
    dropChild: (childId) => bindings.delete(childId),
    noHistoryNote: 'Контекста у тебя нет: сессия, из которой тебя запустили, ещё не завершила ни одного хода, поэтому наследовать было нечего. Работай по тексту задания.',
    log: null
  })
  // Default: the parent has finished a turn, so a fork really does inherit something.
  const exec = {
    agent: { id: 'session-parent', session: { id: 'session-parent', ownEvents: () => [{ type: 'turn/end' }] } },
    signal: new AbortController().signal
  }
  return { executor, calls, bindings, exec, service }
}

const started = (calls) => calls.find((call) => call.step === 'start')?.spec ?? null

test('the child id is ours, and the binding is written before the start', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  const value = await executor('spawn')({ assistant: 'a-dushman', prompt: 'проверь', description: 'review' }, exec)
  const spec = started(calls)
  assert.equal(spec.provider, SUBAGENT_PROVIDER.spawn)
  assert.equal(spec.label, 'review')
  assert.match(spec.childId, /^[0-9a-f-]{36}$/, 'a generated uuid, not a host-allocated id')
  assert.deepEqual(value, { kind: 'activation', subagentId: spec.childId })
  // The binding names the child by the very id the host was asked to create.
  assert.deepEqual(bindings.get(spec.childId), {
    assistant: 'a-dushman', user: 'u-1', kind: 'spawn', source: 'subagent'
  })
  // The pair is resolved WITH the calling agent: transport lives on it.
  assert.deepEqual(calls[0], { step: 'pair', sessionId: 'session-parent', agent: exec.agent })
  assert.equal(spec.request.prompt[0].text, 'проверь', 'a spawn states no persona block: the system prompt has it')
})

test('the activation spec is flat: the host reads spec.parent.id first', async () => {
  // 0.2.2 declares `SubagentActivationSpec extends Omit<SubagentStartRequest, …>` — `parent`
  // and `prompt` moved to the top level. Nested inside `request` they left `spec.parent`
  // undefined and every delegation died with "Cannot read properties of undefined (reading
  // 'id')" before the child existed. Both shapes travel, so the older host still finds its
  // `request`; the new one reads the spread. Asserted here because the previous test only
  // looked at `spec.request` and could not notice the change.
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({ assistant: 'a-dushman', prompt: 'проверь', description: 'review' }, exec)
  const spec = started(calls)
  assert.equal(spec.parent, exec.agent, 'the calling agent itself, not a copy and not undefined')
  assert.equal(spec.parent.id, 'session-parent')
  assert.ok(Array.isArray(spec.prompt) && spec.prompt.length > 0, 'the prompt is top level too')
  assert.equal(spec.prompt[0].text, 'проверь')
  // the older host's shape stays: it reads spec.request, and dropping it would break 0.2.1
  assert.deepEqual(spec.request.parent, exec.agent)
  assert.equal(spec.request.prompt[0].text, 'проверь')
  assert.equal(spec.delivery, 'parent')
  assert.equal(spec.maxDepth, 1, 'the host depth policy is passed through')
})

test('two delegations in one turn bind two different children', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await executor('spawn')({ assistant: 'a-dushman', prompt: 'a', description: 'first' }, exec)
  await executor('spawn')({ assistant: 'a-kesha', prompt: 'b', description: 'second' }, exec)
  const ids = calls.filter((call) => call.step === 'start').map((call) => call.spec.childId)
  assert.equal(ids.length, 2)
  assert.notEqual(ids[0], ids[1], 'no shared queue slot: each call owns its id')
  assert.equal(bindings.get(ids[0]).assistant, 'a-dushman')
  assert.equal(bindings.get(ids[1]).assistant, 'a-kesha')
})

test('a failed start drops the binding again', async () => {
  const { executor, bindings, exec } = makeHost({ startFails: true })
  await assert.rejects(() => executor('fork')({ prompt: 'x', description: 'd' }, exec), /transport failed/)
  assert.equal(bindings.size, 0)
})

test('an omitted assistant inherits the parent persona explicitly', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await executor('spawn')({ prompt: 'x', description: 'd' }, exec)
  const spec = started(calls)
  // Children are never resolved by rules, so "inherit" has to be a written binding:
  // without it the child would render no persona at all.
  assert.equal(bindings.get(spec.childId).assistant, 'a-kesha')
  assert.equal(bindings.get(spec.childId).kind, 'spawn')
})

test('unknown assistant is rejected before anything is started', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await assert.rejects(
    () => executor('spawn')({ assistant: 'a-nobody', prompt: 'x', description: 'd' }, exec),
    /unknown assistant "a-nobody".*a-dushman/s
  )
  assert.equal(bindings.size, 0)
  assert.equal(calls.filter((call) => call.step === 'start').length, 0)
})

test('a host without the subagents service refuses instead of delegating blind', async () => {
  const { executor, exec } = makeHost({ noService: true })
  await assert.rejects(
    () => executor('fork')({ prompt: 'x', description: 'd' }, exec),
    /delegation is unavailable on this host/
  )
})

test('only the spawn tool offers an assistant, and a nullable one', () => {
  const definitions = delegationToolDefinitions({ execute: () => async () => ({}) })
  assert.deepEqual(definitions.map((d) => d.name).sort(), [DELEGATION_TOOL_NAMES.spawn, DELEGATION_TOOL_NAMES.fork].sort())
  const fork = definitions.find((definition) => definition.name === DELEGATION_TOOL_NAMES.fork)
  const spawn = definitions.find((definition) => definition.name === DELEGATION_TOOL_NAMES.spawn)
  assert.equal('assistant' in fork.parameters.properties, false, 'a fork keeps the caller persona; it offers no choice')
  // `assistant: null` is a decision (no persona at all), so the schema has to allow it —
  // as `oneOf`, because this host rejects type arrays.
  assert.deepEqual(spawn.parameters.properties.assistant.oneOf, [{ type: 'string' }, { type: 'null' }])
  for (const definition of definitions) {
    assert.equal(definition.parameters.type, 'object')
    assert.deepEqual(definition.parameters.required, ['prompt', 'description'])
    // No queue any more: every call owns its child id, so two may run at once.
    assert.equal(definition.isConcurrencySafe(), true)
    // `ctx.tools.register` forwards parameters to the provider unchanged, so the
    // short defineTool form (`required: true` inside a property) must never appear.
    for (const property of Object.values(definition.parameters.properties)) {
      assert.equal(Object.hasOwn(property, 'required'), false)
    }
  }
})

test('a fork states its persona in the task when there is no inherited history', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  // Nothing completed yet: a fork taken here arrives empty, so nothing names the child and
  // it would answer with the root's persona.
  exec.agent.session.ownEvents = () => [{ type: 'turn/start' }]
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)

  const text = started(calls).request.prompt[0].text
  // Block first, then the "nothing inherited" note, then the task.
  assert.match(text, /^Ты a-kesha/)
  assert.match(text, /Контекста у тебя нет/)
  assert.match(text, /проверь код$/)
  assert.equal(calls.some((call) => call.step === 'persona'), true)
  const binding = bindings.get(started(calls).childId)
  assert.equal(binding.assistant, 'a-kesha', 'a fork keeps the caller persona')
  assert.equal(binding.root, 'session-root')
  assert.equal(binding.needContext, true, 'a fork carries the context flag')
});

test('inheriting the parent persona adds no block: it is already in the system prompt', async () => {
  const { executor, calls, exec, bindings } = makeHost()
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  assert.equal(started(calls).request.prompt[0].text, 'проверь код')
  assert.equal(calls.some((call) => call.step === 'persona'), false)
  assert.equal(bindings.get(started(calls).childId).assistant, 'a-kesha')
})

test('a context-free child carries no persona block and is its own root', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await executor('spawn')({ assistant: 'a-dushman', prompt: 'сделай', description: 'task' }, exec)

  // No inherited prefix exists, so the persona belongs in the child's own system prompt:
  // the task text stays exactly as written.
  assert.equal(started(calls).request.prompt[0].text, 'сделай')
  assert.equal(calls.some((call) => call.step === 'persona'), false)
  const binding = bindings.get(started(calls).childId)
  assert.equal(binding.needContext, undefined)
  assert.equal(binding.root, undefined, 'no root to inherit: the child is its own root')
  assert.equal(binding.parent, undefined)
})

test('a fork with nothing to inherit says so in the task', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => [{ type: 'turn/start' }]
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  const text = started(calls).request.prompt[0].text
  // Nothing inherited: the child is told so, AND it gets a persona block, because there is
  // no inherited history that could state who it is.
  assert.match(text, /Контекста у тебя нет/, 'the child is told there is no history')
  assert.match(text, /^Ты a-kesha/, 'a block is stated when nothing is inherited')
  assert.match(text, /проверь код$/)
})

test('a fork with a completed turn in the parent stays silent about history', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => [{ type: 'turn/start' }, { type: 'turn/end' }]
  await executor('fork')({ prompt: 'проверь код', description: 'review' }, exec)
  assert.equal(started(calls).request.prompt[0].text, 'проверь код')
})

test('a spawn never claims to have inherited anything', async () => {
  const { executor, calls, exec } = makeHost()
  exec.agent.session.ownEvents = () => []
  await executor('spawn')({ prompt: 'сделай', description: 'task' }, exec)
  assert.equal(started(calls).request.prompt[0].text, 'сделай')
})

test('hasCompletedTurn reads OWN events only', () => {
  const inheritedOnly = { session: { ownEvents: () => [], snapshotEvents: () => [{ type: 'turn/end' }] } }
  assert.equal(hasCompletedTurn(inheritedOnly), false, 'an inherited turn/end is not ours to fork')
  assert.equal(hasCompletedTurn({ session: { ownEvents: () => [{ type: 'turn/end' }] } }), true)
  assert.equal(hasCompletedTurn(null), false)
})

test('a fork ignores a stray assistant argument instead of obeying it', async () => {
  const service = { resolveMaxDepth: () => 1, startActivation: async (spec) => ({ childId: spec.childId }) }
  const bindings = new Map()
  const executor = createDelegationExecutor({
    pairFor: () => ({ resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-1' } } }),
    stateOf: () => ({ assistants: [{ id: 'a-kesha' }, { id: 'a-dushman' }] }),
    subagents: () => service,
    bindChild: (childId, binding) => bindings.set(childId, binding),
    dropChild: () => {},
    rootOf: () => 'session-root',
    log: null
  })
  const exec = {
    agent: { id: 'session-caller', session: { id: 'session-caller', ownEvents: () => [{ type: 'turn/end' }] } },
    signal: new AbortController().signal
  }
  // The schema no longer offers `assistant` on a fork. If a model sends it anyway, the
  // child still inherits this conversation and therefore the caller's persona.
  await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'd' }, exec)
  const [binding] = [...bindings.values()]
  assert.equal(binding.assistant, 'a-kesha');
  await executor('fork')({ assistant: null, prompt: 'проверь', description: 'd' }, exec)
  assert.deepEqual([...bindings.values()][1].none, undefined, 'a fork cannot ask for "no persona" either');
});

test('model selection asked for by the tool travels, unless the panel decides', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({
    prompt: 'сделай', description: 'task', provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoning_effort: 'high'
  }, exec)
  assert.deepEqual(started(calls).request.agentOptions, {
    provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high'
  })

  const panel = makeHost({ models: { policy: 'advanced', advanced: { provider: 'deepseek-official', model: 'deepseek-v4-flash', effort: 'low' }, simple: {} } })
  await panel.executor('spawn')({
    prompt: 'сделай', description: 'task', provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoning_effort: 'high'
  }, panel.exec)
  assert.deepEqual(started(panel.calls).request.agentOptions, {
    provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'low'
  }, 'a panel assignment is a decision, not a hint')
})

test('blank model fields are not forwarded at all', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({ prompt: 'сделай', description: 'task', provider: '   ', model: '' }, exec)
  assert.equal('agentOptions' in started(calls).request, false)
})

test('the host depth policy is passed through, not invented', async () => {
  const { executor, calls, exec } = makeHost()
  await executor('spawn')({ prompt: 'сделай', description: 'task' }, exec)
  assert.equal(started(calls).request.maxDepth, 1)

  const noPolicy = makeHost()
  noPolicy.service.resolveMaxDepth = () => undefined
  await noPolicy.executor('spawn')({ prompt: 'сделай', description: 'task' }, noPolicy.exec)
  assert.equal('maxDepth' in started(noPolicy.calls).request, false)
})

test('the resolved model route follows the panel policy', () => {
  const models = normalizeModelSettings({
    policy: 'card',
    advanced: { provider: 'p', model: 'm-adv', effort: 'high' },
    simple: { provider: 'p', model: 'm-simple', effort: '' }
  })
  // card: the assistant decides, and "not assigned" means inherit.
  assert.deepEqual(resolveAssistantModel({ models, assistant: { model: 'simple' } }), {
    tier: 'simple', provider: 'p', model: 'm-simple'
  })
  assert.equal(resolveAssistantModel({ models, assistant: {} }), null)
  // inherit: nothing at all, whatever the slots say.
  assert.equal(resolveAssistantModel({ models: { ...models, policy: 'inherit' }, assistant: { model: 'advanced' } }), null)
  // An explicit policy applies one tier to every assistant.
  assert.deepEqual(resolveAssistantModel({ models: { ...models, policy: 'advanced' }, assistant: {} }), {
    tier: 'advanced', provider: 'p', model: 'm-adv', reasoningEffort: 'high'
  })
  // No assistant at all: no assignment, whatever the policy says. A persona-less child
  // must not inherit a model from a slot meant for assistants.
  assert.equal(resolveAssistantModel({ models: { ...models, policy: 'advanced' }, assistant: null }), null)
  assert.equal(resolveAssistantModel({ models: { ...models, policy: 'simple' }, assistant: undefined }), null)
  // A half-filled slot is "not assigned", not an error.
  assert.equal(resolveAssistantModel({ models: { ...models, policy: 'simple', simple: { provider: 'p', model: '' } }, assistant: {} }), null)
  assert.deepEqual(MODEL_POLICIES, ['inherit', 'card', 'advanced', 'simple'])
  assert.deepEqual(MODEL_TIERS, ['advanced', 'simple'])
  assert.equal(normalizeModelTier('advanced'), 'advanced')
  assert.equal(normalizeModelTier('inherited'), null)
})

test('a same-assistant fork inside the first turn still gets a block: it inherited nothing', async () => {
  const calls = []
  const service = { resolveMaxDepth: () => 1, startActivation: async (spec) => { calls.push(spec.request.prompt[0].text); return { childId: spec.childId } } }
  const executor = createDelegationExecutor({
    pairFor: () => ({ resolved: { assistant: { id: 'a-dushman' }, user: { id: 'u-1' } } }),
    stateOf: () => ({ assistants: [{ id: 'a-dushman' }] }),
    subagents: () => service,
    bindChild: () => {},
    dropChild: () => {},
    rootOf: () => 'session-root',
    personaFor: () => '# Важно\n\nТы — Душман',
    noHistoryNote: 'контекста нет',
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
    },
    signal: new AbortController().signal
  }
  await executor('fork')({ assistant: 'a-dushman', prompt: 'проверь', description: 'd' }, exec)
  assert.match(calls[0], /^# Важно/, 'no history means the persona has to be stated')
  assert.match(calls[0], /контекста нет/)
})

test('a panel route the host does not advertise is reported, not refused', async () => {
  const warnings = []
  const calls = []
  const service = { resolveMaxDepth: () => 1, startActivation: async (spec) => { calls.push(spec); return { childId: spec.childId } } }
  const executor = createDelegationExecutor({
    pairFor: () => ({ resolved: { assistant: { id: 'a-kesha' }, user: null } }),
    stateOf: () => ({
      assistants: [{ id: 'a-kesha' }],
      models: { policy: 'advanced', advanced: { provider: 'p', model: 'm-typo' }, simple: {} }
    }),
    subagents: () => service,
    bindChild: () => {},
    dropChild: () => {},
    llm: () => ({ resolveModelInfo: async () => { throw new Error('unknown model') } }),
    log: { warn: (line) => warnings.push(line), info: () => {} }
  })
  const exec = { agent: { id: 'p-1', session: { id: 'p-1', ownEvents: () => [] } }, signal: new AbortController().signal }
  await executor('spawn')({ prompt: 'x', description: 'd' }, exec)
  assert.deepEqual(calls[0].request.agentOptions, { provider: 'p', model: 'm-typo' }, 'the route is still used')
  assert.match(warnings.join('\n'), /p\/m-typo is not advertised/)
})

test('assistant: null launches a child with no persona at all', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await executor('spawn')({ assistant: null, prompt: 'сделай', description: 'task' }, exec)
  const binding = bindings.get(started(calls).childId)
  assert.deepEqual(binding, { none: true, kind: 'spawn', source: 'subagent' });
  // No block: there is no persona to state, and the child renders no section at all.
  assert.equal(started(calls).request.prompt[0].text, 'сделай')
});

test('an omitted assistant still means "keep the caller persona"', async () => {
  const { executor, calls, bindings, exec } = makeHost()
  await executor('spawn')({ prompt: 'сделай', description: 'task' }, exec)
  const binding = bindings.get(started(calls).childId)
  assert.equal(binding.assistant, 'a-kesha', 'omitted is not null')
  assert.equal(binding.none, undefined)
});

test('a fork taken from a session with no persona does not reach for assistant.id', async () => {
  const calls = []
  const bindings = new Map()
  const service = { resolveMaxDepth: () => 1, startActivation: async (spec) => { calls.push(spec); return { childId: spec.childId } } }
  const executor = createDelegationExecutor({
    // The caller runs without a persona: its own picker said "none", or it was launched
    // with `assistant: null`. This is the crash the review found — `needsPersona` was true
    // (nothing inherited) while there was no assistant to name.
    pairFor: () => ({ resolved: { assistant: null, user: null } }),
    stateOf: () => ({ assistants }),
    subagents: () => service,
    bindChild: (childId, binding) => bindings.set(childId, binding),
    dropChild: () => {},
    rootOf: () => 'session-root',
    personaFor: () => { throw new Error('no persona to state: personaFor must not be called') },
    noHistoryNote: 'контекста нет',
    log: null
  })
  const exec = {
    agent: { id: 'bare-parent', session: { id: 'bare-parent', ownEvents: () => [{ type: 'turn/start' }] } },
    signal: new AbortController().signal
  }
  await executor('fork')({ prompt: 'проверь', description: 'd' }, exec)
  assert.equal(calls.length, 1, 'the child was started anyway');
  assert.equal(bindings.size, 0, 'nothing is bound: there is no persona to bind');
  assert.equal(calls[0].request.prompt[0].text, 'контекста нет\n\nпроверь', 'only the note and the task');
});
