// Delegation bridge: two tools that start a subagent bound to an assistant.
//
// Why this exists at all: the host's stock `subagent` / `subagent_fork` tools
// lost the `persona` argument, and `agentPreset` is spawn-only, so a child
// started through them cannot be told which assistant it is. The host does,
// however, let a caller reserve the child's session id (`startActivation({ childId })`,
// allowed for local providers that implement `prepareContinuable`). We generate
// the id ourselves, write the (assistant, user) binding into the store BEFORE the
// child exists, and only then start it — so the child's very first prompt already
// resolves the right persona.
//
// The whole approach rests on host internals, so the contract is pinned here and
// probed at registration time: a mismatch disables the bridge with a log line
// instead of silently delegating without a persona.

import { randomUUID } from 'node:crypto'
import { findById } from './model.mjs'

/** Host surface this bridge depends on. Changing the host means changing this table. */
export const DELEGATION_CONTRACT = Object.freeze({
  startMethod: 'startActivation',
  providers: Object.freeze({
    spawn: Object.freeze({ inheritsParentContext: false, agentPreset: true, tool: 'dsha_subagent' }),
    fork: Object.freeze({ inheritsParentContext: true, agentPreset: false, tool: 'dsha_subagent_fork' })
  })
})

/** Tool names, exported so prompt text and tests never spell them by hand. */
export const DELEGATION_TOOL_NAMES = Object.freeze({
  spawn: DELEGATION_CONTRACT.providers.spawn.tool,
  fork: DELEGATION_CONTRACT.providers.fork.tool
})

const readProvider = (subagents, name) => {
  try {
    return subagents.getProvider(name) ?? null
  } catch {
    return null
  }
}

/**
 * Check the host surface the bridge needs.
 *
 * Providers register in their own order, so this is meant to be called lazily
 * (per tool call, per prompt render) rather than once at mount.
 *
 * @param {object} options
 * @param {object} options.subagents host `subagents` service
 * @returns {{ ok: boolean, violations: string[], providers: object }}
 */
export function probeDelegation ({ subagents } = {}) {
  const violations = []
  const providers = {}
  if (subagents === null || subagents === undefined || typeof subagents !== 'object') {
    return { ok: false, violations: ['subagents service is missing'], providers }
  }
  if (typeof subagents[DELEGATION_CONTRACT.startMethod] !== 'function') {
    violations.push(`subagents.${DELEGATION_CONTRACT.startMethod}() is missing`)
  }
  if (typeof subagents.getProvider !== 'function') {
    violations.push('subagents.getProvider() is missing')
  }
  for (const [name, expected] of Object.entries(DELEGATION_CONTRACT.providers)) {
    const provider = readProvider(subagents, name)
    providers[name] = provider === null ? null : { available: true }
    if (provider === null) {
      violations.push(`subagent provider "${name}" is not registered`)
      continue
    }
    // A reserved child id is only accepted for backends that can prepare a
    // continuable session; without it the host throws UNSUPPORTED_CAPABILITY.
    if (typeof provider.prepareContinuable !== 'function') {
      violations.push(`subagent provider "${name}" cannot reserve a child id (prepareContinuable() is missing)`)
    }
    if (provider.inheritsParentContext !== expected.inheritsParentContext) {
      violations.push(`subagent provider "${name}" inheritsParentContext=${String(provider.inheritsParentContext)}, expected ${String(expected.inheritsParentContext)}`)
    }
    const preset = provider.capabilities?.agentPreset
    if (preset !== undefined && preset !== expected.agentPreset) {
      violations.push(`subagent provider "${name}" agentPreset capability changed to ${String(preset)}`)
    }
  }
  return { ok: violations.length === 0, violations, providers }
}

const stringProp = (description) => ({ type: 'string', description })

/**
 * The two model-facing definitions. Real JSON Schema on purpose: `ctx.tools.register`
 * hands `parameters` to the provider unchanged, and the `defineTool` short form
 * (`required: true` inside a property) is rejected there — that mistake once took
 * every session down, so the shape is pinned by a test.
 *
 * @param {object} options
 * @param {(kind: 'spawn'|'fork') => object} options.execute callable per tool
 * @returns {object[]} tool definitions
 */
export function delegationToolDefinitions ({ execute } = {}) {
  const common = {
    type: 'object',
    additionalProperties: false,
    properties: {
      assistant: stringProp('Assistant id from the assistants list. Omit to inherit the calling session persona.'),
      prompt: stringProp('The complete task for the subagent.'),
      description: stringProp('A short (3-5 word) description of the delegated task, for display.'),
      cwd: stringProp('Initial child working directory. Relative paths use your current directory; omitted inherits it.')
    },
    required: ['prompt', 'description']
  }
  const output = {
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'subagentId'],
      properties: {
        kind: { type: 'string', enum: ['activation'] },
        subagentId: { type: 'string' }
      }
    },
    render: (_args, value) => [{ type: 'text', text: `started subagent ${value.subagentId}` }]
  }
  return [
    {
      name: DELEGATION_TOOL_NAMES.fork,
      description: 'Delegate to a subagent that inherits this conversation (the child sees all completed turns). ' +
        'Use it when the subtask builds on this context. Pass `assistant` to run the child as another assistant persona; ' +
        'omit it to keep the current one.',
      parameters: common,
      output,
      isConcurrencySafe: () => true,
      execute: (args, exec) => execute('fork')(args, exec)
    },
    {
      name: DELEGATION_TOOL_NAMES.spawn,
      description: 'Delegate a self-contained task to a subagent that does NOT inherit this conversation ' +
        '(the prompt must carry everything it needs). Cheaper than a fork on another model. ' +
        'Pass `assistant` to run the child as another assistant persona.',
      parameters: common,
      output,
      isConcurrencySafe: () => true,
      execute: (args, exec) => execute('spawn')(args, exec)
    }
  ]
}

/**
 * Build the per-kind executor: resolve the pair, reserve an id, persist the
 * binding, then hand the reservation to the host.
 *
 * @param {object} options
 * @param {(sessionId: string) => ?object} options.pairFor resolved pair of a session
 * @param {(sessionId: string) => ?object} options.stateOf store reader for assistants
 * @param {(sessionId: string, binding: object) => void} options.bindSession writes the pair for a child session
 * @param {(sessionId: string) => void} options.unbindSession rollback when the start fails
 * @param {() => ?object} options.subagents live host service
 * @param {object} [options.log] host logger
 * @returns {(kind: 'spawn'|'fork') => Function} executor factory
 */
export function createDelegationExecutor ({
  pairFor,
  stateOf,
  bindSession,
  unbindSession,
  subagents,
  log = null
} = {}) {
  let warned = ''

  return function executorFor (kind) {
    const provider = kind === 'spawn' ? 'spawn' : 'fork'
    return async function execute (args, exec) {
      const service = typeof subagents === 'function' ? subagents() : subagents
      const probe = probeDelegation({ subagents: service })
      if (!probe.ok) {
        const reason = probe.violations.join('; ')
        if (warned !== reason) {
          warned = reason
          log?.warn?.(`[dsh-assistants] delegation bridge unavailable: ${reason}`)
        }
        throw new Error(`delegation is unavailable on this host: ${reason}`)
      }

      const parent = exec?.agent ?? null
      if (parent === null || parent === undefined) throw new Error('this tool requires a calling agent')
      const parentSessionId = parent?.session?.id ?? null
      if (typeof parentSessionId !== 'string' || parentSessionId === '') throw new Error('the calling session id is unknown')

      const resolved = pairFor(parentSessionId)?.resolved ?? { assistant: null, user: null }
      const requested = typeof args?.assistant === 'string' ? args.assistant.trim() : ''
      const assistant = requested === '' ? resolved.assistant : findById(stateOf()?.assistants ?? [], requested)
      if (requested !== '' && (assistant === null || assistant === undefined)) {
        const known = (stateOf()?.assistants ?? []).map((entry) => `${entry.id} (${entry.name})`).join(', ')
        throw new Error(`unknown assistant "${requested}"; known assistants: ${known}`)
      }

      const childId = `asst-${randomUUID()}`
      // Persist BEFORE the start: the child's first prompt assembles immediately
      // after creation, so a binding written afterwards would miss it.
      bindSession(childId, {
        assistant: assistant?.id ?? null,
        user: resolved.user?.id ?? null,
        source: 'subagent'
      })

      const request = {
        prompt: [{ type: 'text', text: String(args.prompt ?? '') }],
        parent
      }
      if (typeof args.cwd === 'string' && args.cwd !== '') request.cwd = args.cwd
      const maxDepth = typeof service.resolveMaxDepth === 'function' ? service.resolveMaxDepth(undefined) : undefined
      if (maxDepth !== undefined) request.maxDepth = maxDepth

      try {
        await service[DELEGATION_CONTRACT.startMethod]({
          provider,
          label: String(args.description ?? ''),
          childId,
          request,
          signal: exec?.signal,
          delivery: 'parent'
        })
      } catch (error) {
        try { unbindSession(childId) } catch { /* best effort */ }
        throw error
      }
      return { kind: 'activation', subagentId: childId }
    }
  }
}
