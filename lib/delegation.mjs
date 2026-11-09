// Delegation bridge: two tools that start a subagent bound to an assistant.
//
// Why this exists: the host's stock `subagent` / `subagent_fork` tools lost the
// `persona` argument, and `agentPreset` is spawn-only, so a child started through
// them cannot be told which assistant it plays — measured on the installed host, a
// fork asked to run as another assistant introduced itself as the parent.
//
// How it works instead of touching session creation: the tool QUEUES an intent
// ("this session's next child plays assistant X") in the plugin store and then
// calls the stock tool's own `execute`, so the transport stays the host's. The
// child's first prompt render takes the oldest intent of its parent session and
// binds the pair to the child's real session id before rendering the persona card.
//
// That keeps us out of child-id generation, reserved ids and provider capabilities.
// The only host surface left is the stock tool definition, which is probed on every
// call.

import { findById } from './model.mjs'

/** Stock tool names this bridge calls through, one per delegation flavour. */
export const STOCK_TOOL = Object.freeze({ spawn: 'subagent', fork: 'subagent_fork' })

/** Our model-facing tool names, exported so prompt text and tests never spell them. */
export const DELEGATION_TOOL_NAMES = Object.freeze({
  spawn: 'dsha_subagent',
  fork: 'dsha_subagent_fork'
})

/**
 * Check that the stock tool this flavour delegates to is present for this agent.
 *
 * @param {object} options
 * @param {object} options.tools host `tools` service
 * @param {object} options.agent calling agent (the registry view is scoped)
 * @param {'spawn'|'fork'} options.kind delegation flavour
 * @returns {{ ok: boolean, violations: string[], definition: ?object }}
 */
export function probeStockTransport ({ tools, agent, kind } = {}) {
  const violations = []
  const name = STOCK_TOOL[kind] ?? STOCK_TOOL.fork
  if (tools === null || tools === undefined || typeof tools.get !== 'function') {
    return { ok: false, violations: ['tools.get() is missing'], definition: null }
  }
  let definition = null
  let scopeUsed = null
  // Ask the DISPATCHER first: `resolveExecution` is the host's own gate and returns
  // undefined when this agent may not run the tool. Calling it beats calling `get` and
  // then `execute` behind the dispatcher's back.
  if (typeof tools.resolveExecution === 'function') {
    try {
      definition = tools.resolveExecution(name, agent, true) ?? null
      if (definition !== null) scopeUsed = 'agent'
    } catch {
      definition = null
    }
    if (definition === null) {
      violations.push(`stock tool "${name}" is not permitted for this agent`)
      return { ok: false, violations, definition: null, scopeUsed: null }
    }
  } else {
    for (const scope of [agent, undefined]) {
      try {
        definition = tools.get(name, scope) ?? null
      } catch {
        definition = null
      }
      if (definition !== null) { scopeUsed = scope === undefined ? 'global' : 'agent'; break }
    }
  }
  if (definition === null) {
    violations.push(`stock tool "${name}" is not registered`)
    return { ok: false, violations, definition: null }
  }
  if (typeof definition.execute !== 'function') {
    violations.push(`stock tool "${name}" has no execute()`)
    return { ok: false, violations, definition: null }
  }
  return { ok: true, violations, definition, scopeUsed }
}

/**
 * Whether a fork has anything to inherit.
 *
 * The host seeds a fork with the parent's COMPLETED turns only, so forking inside the
 * first turn of a session silently produces a context-free child. Saying so in the task
 * is better than letting the child believe it read the conversation.
 *
 * @param {object} agent parent agent
 * @returns {boolean} true when at least one turn has ended
 */
export function hasCompletedTurn(agent) {
  try {
    // OWN events only. `snapshotEvents()` includes the prefix a fork inherited, so its
    // parent's `turn/end` events made a child that had completed nothing look as if it had
    // a history to give — and the "there is no context" note was silently skipped.
    const own = agent?.session?.ownEvents?.()
    const events = Array.isArray(own) ? own : (agent?.session?.snapshotEvents?.() ?? [])
    return events.some((event) => event?.type === 'turn/end')
  } catch {
    return false
  }
}

const stringProp = (description) => ({ type: 'string', description })

/**
 * The two model-facing definitions. Real JSON Schema on purpose: `ctx.tools.register`
 * hands `parameters` to the provider unchanged, and the `defineTool` short form
 * (`required: true` inside a property) is rejected there — that mistake once took
 * every session down, so the shape is pinned by a test.
 *
 * @param {object} options
 * @param {(kind: 'spawn'|'fork') => Function} options.execute per-flavour executor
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
      cwd: stringProp('Initial child working directory. Relative paths use your current directory; omitted inherits it.'),
      provider: stringProp('LLM provider route for the child. Omit to inherit.'),
      model: stringProp('Model id for the child. Omit to inherit.'),
      reasoning_effort: stringProp('Reasoning effort for the child. Omit to inherit.')
    },
    required: ['prompt', 'description']
  }
  const output = {
    schema: {
      type: 'object',
      additionalProperties: true,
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
      // EXCLUSIVE on purpose. Intents are matched to children in call order, so the
      // host must not run two delegations at once: a fork seeds the parent's history
      // and starts slower than a spawn, and the faster child then took the other one's
      // intent — measured on a live pair (spawn child, fork binding).
      isConcurrencySafe: () => false,
      execute: (args, exec) => execute('fork')(args, exec)
    },
    {
      name: DELEGATION_TOOL_NAMES.spawn,
      description: 'Delegate a self-contained task to a subagent that does NOT inherit this conversation ' +
        '(the prompt must carry everything it needs). Cheaper than a fork on another model. ' +
        'Pass `assistant` to run the child as another assistant persona.',
      parameters: common,
      output,
      isConcurrencySafe: () => false,
      execute: (args, exec) => execute('spawn')(args, exec)
    }
  ]
}

/**
 * Build the per-flavour executor: queue the intent, then hand the call to the stock
 * tool. The intent is dropped again if the start fails, so a failed delegation does
 * not leave a persona waiting for the next child.
 *
 * @param {object} options
 * @param {(sessionId: string) => ?object} options.pairFor resolved pair of a session
 * @param {() => object} options.stateOf store state reader (assistant catalog)
 * @param {(entry: object) => object} options.pushIntent queue one intent
 * @param {(id: string) => void} options.dropIntent rollback
 * @param {() => ?object} options.tools live host tools service
 * @param {object} [options.log] host logger
 * @returns {(kind: 'spawn'|'fork') => Function} executor factory
 */
export function createDelegationExecutor ({
  pairFor,
  stateOf,
  pushIntent,
  dropIntent,
  rootOf,
  personaFor,
  noHistoryNote = '',
  tools,
  log = null
} = {}) {
  let warned = ''

  return function executorFor (kind) {
    return async function execute (args, exec) {
      const agent = exec?.agent ?? null
      if (agent === null || agent === undefined) throw new Error('this tool requires a calling agent')
      const parentSession = agent?.session?.id ?? agent?.id ?? null
      if (typeof parentSession !== 'string' || parentSession === '') throw new Error('the calling session id is unknown')

      const service = typeof tools === 'function' ? tools() : tools
      const probe = probeStockTransport({ tools: service, agent, kind })
      if (probe.ok && probe.scopeUsed === 'global') {
        // The agent-scoped registry does not offer this tool, but the global one does.
        // Delegation from an agent that should not hold the tool is exactly the case that
        // uses this path, so it is reported rather than hidden.
        log?.warn?.(`[dsh-assistants] stock tool "${STOCK_TOOL[kind]}" resolved through the GLOBAL registry: the agent-scoped view does not expose it`)
      }
      if (!probe.ok) {
        const reason = probe.violations.join('; ')
        if (warned !== reason) {
          warned = reason
          log?.warn?.(`[dsh-assistants] delegation bridge unavailable: ${reason}`)
        }
        throw new Error(`delegation is unavailable on this host: ${reason}`)
      }

      const resolved = pairFor(parentSession, agent)?.resolved ?? { assistant: null, user: null }
      const requested = typeof args?.assistant === 'string' ? args.assistant.trim() : ''
      const assistant = requested === '' ? resolved.assistant : findById(stateOf()?.assistants ?? [], requested)
      if (requested !== '' && (assistant === null || assistant === undefined)) {
        const known = (stateOf()?.assistants ?? []).map((entry) => `${entry.id} (${entry.name})`).join(', ')
        throw new Error(`unknown assistant "${requested}"; known assistants: ${known}`)
      }

      // `needContext` says whether the child inherits this conversation, and it decides
      // where its persona lives. With context (fork) the system prompt must stay the
      // ROOT's so the whole tree shares one cache prefix — the persona then rides in the
      // task. Without context (spawn) there is no prefix to protect, so the child gets
      // its own persona in the system prompt and no block at all.
      const needContext = kind === 'fork'
      const rootSession = typeof rootOf === 'function' ? rootOf(parentSession) : parentSession
      const intent = assistant === null || assistant === undefined
        ? null
        : pushIntent({
          parentSession,
          needContext,
          // Root of the tree for a context-carrying child; the child itself when nothing
          // is inherited, so it resolves its own pair and never looks upwards.
          root: needContext ? rootSession : null,
          kind,
          assistant: assistant.id,
          user: resolved.user?.id ?? null,
          createdAt: Date.now()
        })

      // Only a DIFFERENT persona needs stating, and the comparison is against the PARENT,
      // not the root: a fork inherits its parent's turns, and the parent's own persona is
      // already stated there (in the block its launcher wrote). Repeating it for a child
      // that keeps the same assistant wastes tokens and states nothing new.
      //
      // Measured case that proves it: Кеша → Душман → Душман. Comparing with the root
      // (Кеша) said "different, insert a block" for a child that is Душман twice over.
      const parentAssistant = resolved.assistant?.id ?? null
      // Does this fork inherit anything at all? Only the parent's OWN completed turns are
      // seeded, so a fork taken inside the parent's first turn arrives empty.
      const inheritsContext = needContext ? hasCompletedTurn(agent) : false
      // A block is needed when the persona CHANGES — or when there is no inherited history
      // that could state it. The second half is what a same-assistant fork inside the first
      // turn needs: nothing was inherited, so nothing names the child and it would answer
      // with the root's persona.
      const personaDiffers = assistant !== null && assistant !== undefined && assistant.id !== parentAssistant
      const needsPersona = needContext && (personaDiffers || !inheritsContext)
      if (log?.info) {
        log.info(`[dsh-assistants] persona block: requested=${assistant?.id ?? '-'} parent=${parentAssistant ?? '-'} inherited=${inheritsContext ? 'yes' : 'no'} block=${needsPersona ? 'add' : 'skip'}`)
      }
      const persona = needsPersona && typeof personaFor === 'function'
        ? personaFor({
          assistantId: assistant.id,
          userId: resolved.user?.id ?? null,
          rootSession,
          // The caller IS the launcher: naming it removes a guess the child otherwise makes
          // from the task text or from a session id.
          launcher: resolved.assistant === null || resolved.assistant === undefined
            ? null
            : { name: resolved.assistant.name ?? '', id: resolved.assistant.id ?? '' },
          // Whom the child actually works for. Stated in the block because the inherited
          // person card sits 20k characters back and children were taking the launcher for
          // the interlocutor.
          person: resolved.user === null || resolved.user === undefined
            ? null
            : {
              name: resolved.user.name ?? '',
              id: resolved.user.id ?? '',
              aliases: Array.isArray(resolved.user.aliases) ? resolved.user.aliases : []
            }
        })
        : ''
      let task = String(args?.prompt ?? '')
      if (kind === 'fork' && typeof noHistoryNote === 'string' && noHistoryNote !== '' && !inheritsContext) {
        // Honest to the child: there is no conversation to inherit yet.
        task = `${noHistoryNote}\n\n${task}`
      }
      // The block already ends with its own closing heading, so the task simply follows.
      const forwarded = {
        prompt: persona === '' ? task : `${persona}\n\n${task}`,
        description: String(args?.description ?? '')
      }
      if (typeof args?.cwd === 'string' && args.cwd !== '') forwarded.cwd = args.cwd
      // The stock tools can pin a different model; passing these through keeps that ability
      // on OUR tools. Otherwise picking a model forces the caller onto the stock tools,
      // which cannot carry a persona at all.
      for (const field of ['provider', 'model']) {
        const value = args?.[field]
        if (typeof value === 'string' && value.trim() !== '') forwarded[field] = value.trim()
      }
      if (typeof args?.reasoning_effort === 'string' && args.reasoning_effort.trim() !== '') {
        forwarded.reasoning_effort = args.reasoning_effort.trim()
      }
      try {
        return await probe.definition.execute(forwarded, exec)
      } catch (error) {
        if (intent !== null) {
          try { dropIntent(intent.id) } catch { /* best effort */ }
        }
        throw error
      }
    }
  }
}
