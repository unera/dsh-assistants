// Delegation: two tools that start a subagent bound to an assistant.
//
// Why this exists: the host's stock `subagent` / `subagent_fork` tools carry no
// assistant at all (`persona` was removed from their config and is now rejected
// outright, `agentPreset` is spawn-only), so a child started through them cannot be
// told which assistant it plays — measured on a live host, a fork asked to run as
// another assistant introduced itself as the parent.
//
// How it works: we call the host's own seam, `ctx.subagents.startActivation`, with a
// child id WE generate. The manager accepts it (`spec.childId`) and refuses an id that
// already exists, so the (assistant, user) binding is in the store before the child
// session exists and its very first prompt resolves the right persona. Nothing is
// guessed from call order any more: the child id is the key.
//
// This deliberately keeps the dependency surface at the published service
// (`startActivation`, `resolveMaxDepth`) instead of the stock tool definition, which is
// what kept breaking when the host changed.

import { randomUUID } from 'node:crypto'
import { findById, resolveAssistantModel } from './model.mjs'

// Re-exported: the delegation tools and their tests read the decision from here.
export { resolveAssistantModel }

/** Our model-facing tool names, exported so prompt text and tests never spell them. */
export const DELEGATION_TOOL_NAMES = Object.freeze({
  spawn: 'dsha_subagent',
  fork: 'dsha_subagent_fork'
})

/** Delegation flavour to the host subagent provider that serves it. */
export const SUBAGENT_PROVIDER = Object.freeze({ spawn: 'spawn', fork: 'fork' })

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
export function delegationToolDefinitions({ execute } = {}) {
  // A nullable string, not a sentinel: the model says `assistant: null` to launch a child
  // with NO persona at all, and that is a decision about the child, not a missing value.
  // The host's schema subset has no type ARRAYS (`type: ['string', 'null']` is rejected
  // loudly, and a rejected tool definition is a tool that silently disappears), but it
  // does allow `oneOf` over single-type branches — that is the same statement, spelled
  // the way this host accepts.
  const assistantProp = {
    oneOf: [{ type: 'string' }, { type: 'null' }],
    description: 'Assistant id from the assistants list, or null to launch the child with no persona. ' +
      'Omit to keep the calling session persona.'
  }
  // Everything except `assistant`: a fork keeps the caller's persona by definition, so it
  // must not offer a choice the plugin would then have to overrule.
  const fields = {
    prompt: stringProp('The complete task for the subagent.'),
    description: stringProp('A short (3-5 word) description of the delegated task, for display.'),
    cwd: stringProp('Initial child working directory. Relative paths use your current directory; omitted inherits it.'),
    provider: stringProp('LLM provider route for the child. Ignored when the panel assigns this assistant a model. Omit to inherit.'),
    model: stringProp('Model id for the child. Ignored when the panel assigns this assistant a model. Omit to inherit.'),
    reasoning_effort: stringProp('Reasoning effort for the child. Omit to inherit.')
  }
  const body = (properties) => ({ type: 'object', additionalProperties: false, properties, required: ['prompt', 'description'] })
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
  // Concurrency is safe now that every call binds its own child id: two delegations
  // started at once no longer compete for one queue slot.
  const isConcurrencySafe = () => true
  return [
    {
      name: DELEGATION_TOOL_NAMES.fork,
      description: 'Delegate to a subagent that inherits this conversation (the child sees all completed turns) ' +
        'and keeps the calling session persona. Use it when the subtask continues this context. ' +
        'The child cannot play another assistant: use dsha_subagent for that.',
      parameters: body(fields),
      output,
      isConcurrencySafe,
      execute: (args, exec) => execute('fork')(args, exec)
    },
    {
      name: DELEGATION_TOOL_NAMES.spawn,
      description: 'Delegate a self-contained task to a subagent that does NOT inherit this conversation ' +
        '(the prompt must carry everything it needs). Cheaper than a fork on another model. ' +
        'Pass `assistant` to run the child as another assistant persona, `assistant: null` for no persona, ' +
        'or omit it to keep the current one.',
      parameters: body({ assistant: assistantProp, ...fields }),
      output,
      isConcurrencySafe,
      execute: (args, exec) => execute('spawn')(args, exec)
    }
  ]
}

/** The (provider, model, effort) triple carried by the tool arguments, if any. */
function explicitRoute(args) {
  const provider = typeof args?.provider === 'string' ? args.provider.trim() : ''
  const model = typeof args?.model === 'string' ? args.model.trim() : ''
  if (provider === '' || model === '') return null
  const effort = typeof args?.reasoning_effort === 'string' ? args.reasoning_effort.trim() : ''
  return { tier: 'explicit', provider, model, ...effort === '' ? {} : { reasoningEffort: effort } }
}

/**
 * Build the per-flavour executor.
 *
 * The child id is ours: it is generated first, the binding is written under that id, and
 * only then does the host create the session. A failed start removes the binding again,
 * so a refused delegation does not leave a persona waiting for a session that will never
 * exist.
 *
 * @param {object} options
 * @param {(sessionId: string, agent?: object) => ?object} options.pairFor resolved pair of a session
 * @param {() => object} options.stateOf store state reader (assistants catalog)
 * @param {() => ?object} options.subagents live host `subagents` service
 * @param {(childId: string, binding: object) => void} options.bindChild write the child's binding
 * @param {(childId: string) => void} options.dropChild rollback
 * @param {(sessionId: string) => string} [options.rootOf] root of a delegation tree
 * @param {(entry: object) => string} [options.personaFor] persona block for the task text
 * @param {string} [options.noHistoryNote] text prepended to a fork that inherits nothing
 * @param {() => ?object} [options.llm] live host `llm` service, for a soft route check
 * @param {object} [options.log] host logger
 * @returns {(kind: 'spawn'|'fork') => Function} executor factory
 */
export function createDelegationExecutor({
  pairFor,
  stateOf,
  subagents,
  bindChild,
  dropChild,
  rootOf,
  personaFor,
  noHistoryNote = '',
  llm = null,
  log = null
} = {}) {
  let warned = ''

  const serviceOf = () => {
    const value = typeof subagents === 'function' ? subagents() : subagents
    return value ?? null
  }

  return function executorFor (kind) {
    return async function execute (args, exec) {
      const agent = exec?.agent ?? null
      if (agent === null || agent === undefined) throw new Error('this tool requires a calling agent')
      const parentSession = agent?.session?.id ?? agent?.id ?? null
      if (typeof parentSession !== 'string' || parentSession === '') throw new Error('the calling session id is unknown')

      const service = serviceOf()
      if (service === null || typeof service.startActivation !== 'function') {
        const reason = 'the host `subagents` service is not available'
        if (warned !== reason) {
          warned = reason
          log?.warn?.(`[dsh-assistants] delegation unavailable: ${reason}`)
        }
        throw new Error(`delegation is unavailable on this host: ${reason}`)
      }

      const state = stateOf() ?? {}
      const resolved = pairFor(parentSession, agent)?.resolved ?? { assistant: null, user: null }
      // A fork keeps the caller's persona by definition: its schema does not even offer
      // `assistant`, and a stray value is ignored rather than silently obeyed — the child
      // inherits the conversation, so it inherits who it is along with it.
      const requested = kind === 'fork' || typeof args?.assistant !== 'string' ? '' : args.assistant.trim()
      // `assistant: null` is a decision, not a missing value: the child runs with NO persona
      // at all. An OMITTED field keeps the caller's persona, as it always did.
      const noPersona = kind !== 'fork' && Object.hasOwn(args ?? {}, 'assistant') && args.assistant === null
      const assistant = noPersona
        ? null
        : requested === ''
          ? resolved.assistant
          : findById(state.assistants ?? [], requested)
      if (requested !== '' && (assistant === null || assistant === undefined)) {
        const known = (state.assistants ?? []).map((entry) => `${entry.id} (${entry.name})`).join(', ')
        throw new Error(`unknown assistant "${requested}"; known assistants: ${known}`)
      }

      // `needContext` says whether the child inherits this conversation, and it decides
      // where its persona lives. With context (fork) the system prompt must stay the
      // ROOT's so the whole tree shares one cache prefix — the persona then rides in the
      // task. Without context (spawn) there is no prefix to protect, so the child gets
      // its own persona in the system prompt and no block at all.
      const needContext = kind === 'fork'
      const rootSession = typeof rootOf === 'function' ? rootOf(parentSession) : parentSession

      // The id is generated here, not by the host: the binding below is written before
      // the session exists, so the child's first prompt already knows who it is.
      const childId = randomUUID()
      if (noPersona) {
        // A binding that says `none` is what tells the prompt section to render nothing at
        // all for this child — a plain absent binding would make it inherit the caller's
        // persona, which is the opposite of what was asked.
        // `none` is only reachable from `spawn` (the fork schema has no assistant), so
        // there is no lineage to record: nothing is inherited.
        bindChild(childId, { none: true, kind, source: 'subagent' })
      } else if (assistant !== null && assistant !== undefined) {
        const userId = resolved.user?.id ?? null
        const binding = { assistant: assistant.id, kind, source: 'subagent' }
        if (typeof userId === 'string' && userId !== '') binding.user = userId
        // A clean child records NO lineage beyond this: it inherited nothing, so
        // `parent` and `root` would only invite a lookup upwards.
        if (needContext) {
          binding.parent = parentSession
          binding.root = rootSession
          binding.needContext = true
        }
        bindChild(childId, binding)
      }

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
      const hasAssistant = assistant !== null && assistant !== undefined
      const personaDiffers = hasAssistant && assistant.id !== parentAssistant
      // No assistant means there is nothing to state: a fork taken from a session that
      // deliberately runs without a persona (its own picker said "none", or it was
      // launched with `assistant: null`) must not reach for `assistant.id`.
      const needsPersona = hasAssistant && !noPersona && needContext && (personaDiffers || !inheritsContext)
      if (log?.info) {
        log.info(`[dsh-assistants] persona block: requested=${noPersona ? 'none' : assistant?.id ?? '-'} parent=${parentAssistant ?? '-'} inherited=${inheritsContext ? 'yes' : 'no'} block=${needsPersona ? 'add' : 'skip'}`)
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

      // The model: the panel decides first (a model assigned to this assistant in the
      // admin page is a decision, not a hint), the tool arguments only when it does not.
      const chosen = resolveAssistantModel({ models: state.models, assistant })
      const route = chosen ?? explicitRoute(args)
      const agentOptions = route === null
        ? null
        : {
          provider: route.provider,
          model: route.model,
          ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }
        }

      // A route picked in the panel is an admin's decision, so it is not silently
      // dropped — but a typo there would otherwise surface as a confusing child failure,
      // so the host is asked whether it knows the route at all. An unadvertised route is
      // reported and still used: pass-through model ids exist.
      if (chosen !== null && typeof llm === 'function') {
        const llmService = llm()
        if (llmService !== null && typeof llmService?.resolveModelInfo === 'function') {
          try {
            await llmService.resolveModelInfo(chosen.provider, chosen.model, exec?.signal)
          } catch (error) {
            log?.warn?.(`[dsh-assistants] panel model route ${chosen.provider}/${chosen.model} is not advertised by the host: ${error?.message ?? error}`)
          }
        }
      }

      const request = {
        prompt: [{ type: 'text', text: persona === '' ? task : `${persona}\n\n${task}` }],
        parent: agent,
        ...agentOptions === null ? {} : { agentOptions },
        ...typeof args?.cwd === 'string' && args.cwd !== '' ? { cwd: args.cwd } : {}
      }
      // The host's own depth policy, not ours: read it per call so a settings change is
      // picked up without a reload.
      let maxDepth
      try {
        if (typeof service.resolveMaxDepth === 'function') maxDepth = service.resolveMaxDepth(undefined)
      } catch {
        maxDepth = undefined
      }
      if (maxDepth !== undefined) request.maxDepth = maxDepth

      try {
        // 0.2.2 flattened the spec: `SubagentActivationSpec extends Omit<SubagentStartRequest, …>`,
        // so `parent` and `prompt` live at the top level now, and the service reads
        // `spec.parent.id` before anything else — a nested `request` left it undefined and
        // every delegation died with "Cannot read properties of undefined (reading 'id')".
        // Both shapes are sent: the older host reads `request`, the newer one the spread.
        const started = await service.startActivation({
          ...request,
          provider: SUBAGENT_PROVIDER[kind] ?? SUBAGENT_PROVIDER.fork,
          label: String(args?.description ?? ''),
          childId,
          request,
          signal: exec?.signal ?? new AbortController().signal,
          delivery: 'parent'
        })
        return { kind: 'activation', subagentId: started?.childId ?? childId }
      } catch (error) {
        try { dropChild(childId) } catch { /* best effort */ }
        throw error
      }
    }
  }
}
