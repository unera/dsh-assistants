// Summaries of a memory bucket.
//
// The prompt wants a short, coherent text, not a pile of raw rows. The summary is a
// separate record — `rau:<assistant>:<user>` for `au:`, `rua:<user>:<assistant>` for
// `ua:` — carrying the number of rows it was built from, so "stale" is a comparison
// rather than a guess.
//
// Who computes it: the model, through the host's `llm` service (the same one
// `dsh-mneme` uses). Without that service the summary is simply absent and a person
// can write it by hand — the route says `available: false` instead of pretending.

export const SUMMARY_LIMIT = 4000;
/** Token budget for one summary call, as dsh-agent-profiles uses for compaction. */
export const SUMMARY_MAX_TOKENS = 1400;
/** The call must not hang the card: same ceiling the profiles plugin uses. */
export const SUMMARY_TIMEOUT_MS = 90_000;

/** Reduce a model answer to the limit on a sentence boundary. */
export function clampSummary(text, limit = SUMMARY_LIMIT) {
  const body = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (body === '') return '';
  if (body.length <= limit) return body;
  const cut = body.slice(0, limit);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('; '));
  if (lastStop > limit * 0.5) return cut.slice(0, lastStop + 1).trim();
  return `${cut.trimEnd()}…`;
}

/** The bucket a summary key belongs to. */
export function summaryKeyFor(kind, assistantId, userId) {
  if (kind === 'au') return `rau:${assistantId}:${userId}`;
  if (kind === 'ua') return `rua:${userId}:${assistantId}`;
  return null;
}

/** Raw key a summary is built from. */
export function bucketKeyFor(kind, assistantId, userId) {
  if (kind === 'au') return `au:${assistantId}:${userId}`;
  if (kind === 'ua') return `ua:${userId}:${assistantId}`;
  return null;
}

/** The two sections the model sees, in this order, each dropped when empty. */
export const SECTION_HEADINGS = Object.freeze({
  forUser: '## прочие правила для ассистента',
  aboutUser: '## информация о пользователе'
});

function linesOf(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (typeof row === 'string' ? row : row?.text))
    .filter((line) => typeof line === 'string' && line.trim() !== '')
    .map((line) => `- ${line.trim()}`);
}

/**
 * Markdown for the model: both buckets, rules first, an empty bucket left out.
 *
 * @param {object} options `{forUser, aboutUser}`
 * @returns {string} markdown, or '' when both buckets are empty
 */
export function buildFactsMarkdown({ forUser = [], aboutUser = [] } = {}) {
  const blocks = [];
  const rules = linesOf(forUser);
  if (rules.length > 0) blocks.push(`${SECTION_HEADINGS.forUser}\n${rules.join('\n')}`);
  const facts = linesOf(aboutUser);
  if (facts.length > 0) blocks.push(`${SECTION_HEADINGS.aboutUser}\n${facts.join('\n')}`);
  return blocks.join('\n\n');
}

/** The prompt shown to the model: one instruction, the facts, one limit. */
export function summaryMessages({ forUser = [], aboutUser = [], rows, limit = SUMMARY_LIMIT, language = 'ru' } = {}) {
  const facts = buildFactsMarkdown({
    forUser: rows !== undefined && forUser.length === 0 && aboutUser.length === 0 ? rows : forUser,
    aboutUser: rows !== undefined ? [] : aboutUser
  });
  // The model shapes the text to the limit; clamping is only a guard against junk.
  const instruction =
    language === 'en'
      ? `Write one coherent summary of these facts, no longer than ${limit} characters. If it does not fit, set priorities and drop what matters least; invent nothing. Answer with the summary only.`
      : language === 'zh'
        ? `把这些事实写成一段不超过 ${limit} 字符的连贯摘要。放不下时请排定优先级、去掉最次要的内容；不要编造。只回答摘要本身。`
        : `Напиши по этим фактам одну связную сводку не длиннее ${limit} символов. Если не помещается — расставь приоритеты и убери то, что считаешь малозначимым; ничего не выдумывай. Ответь только сводкой.`;
  // `system` travels beside `messages`, the way the host's llm.stream expects it.
  return { system: instruction, messages: [{ role: 'user', content: facts }] };
}

/**
 * @param {object} options
 * @param {Function} options.resolveService `() => llm | null`, looked up lazily
 * @param {Function} [options.resolveModel] `() => ({provider, model}) | null`
 * @param {object} [options.log]
 */
/** The call shapes an llm service may expose, in the order we try them. */
export const LLM_METHODS = Object.freeze(['stream', 'complete', 'chat', 'run']);

/** The method this service actually has, or null. */
export function llmMethod(llm) {
  if (llm === null || llm === undefined) return null;
  for (const name of LLM_METHODS) {
    if (typeof llm[name] === 'function') return name;
  }
  return null;
}

/**
 * The route the host's default model resolves to: `{provider, model}`.
 *
 * Passing the service object itself as a route was the bug — `agentDefaultModel`
 * answers with the current selection, and that is what `llm.stream` wants.
 */
export function routeOf(agentDefaultModel) {
  if (agentDefaultModel === null || agentDefaultModel === undefined) return null;
  const usable = (value) =>
    value !== null &&
    value !== undefined &&
    typeof value.provider === 'string' &&
    value.provider !== '' &&
    typeof value.model === 'string' &&
    value.model !== ''
      ? { ...value }
      : null;
  try {
    // The object is the service, not a route: ask it for the current selection. A
    // plain `{provider, model}` is accepted too, which is what tests pass.
    const selection = typeof agentDefaultModel.currentSelection === 'function'
      ? agentDefaultModel.currentSelection()
      : agentDefaultModel.selection ?? agentDefaultModel.current ?? null;
    return usable(selection) ?? usable(agentDefaultModel) ?? null;
  } catch {
    return usable(agentDefaultModel) ?? null;
  }
}

export function createSummariser({ resolveService = () => null, resolveModel = () => null, log = null } = {}) {
  const service = () => {
    try {
      return typeof resolveService === 'function' ? resolveService() : null;
    } catch {
      return null;
    }
  };

  function available() {
    return llmMethod(service()) !== null;
  }

  /** Everything the diagnostics need to explain a failure without guessing. */
  let last = null;

  /** The last attempt, for `/__as/diag`: what was sent and how it ended. */
  function lastAttempt() {
    return last;
  }

  function describe() {
    const llm = service();
    const method = llmMethod(llm);
    const model = typeof resolveModel === 'function' ? resolveModel() : null;
    const route = routeOf(model);
    return {
      service: llm !== null && llm !== undefined,
      method,
      route: route === null ? null : `${route.provider}:${route.model}`,
      using: method === null ? null : 'live',
      selection: model === null || model === undefined ? null : typeof model
    };
  }

  /**
   * @param {object} options `{rows, limit, language}`
   * @returns {Promise<{ok: boolean, text?: string, error?: string}>}
   */
  async function summarise({ forUser = [], aboutUser = [], rows, limit = SUMMARY_LIMIT, language = 'ru' } = {}) {
    // One caller still passes a plain list; keep that working without a second path.
    const rules = rows !== undefined && (forUser.length === 0 && aboutUser.length === 0) ? rows : forUser;
    const facts = rows !== undefined && forUser.length === 0 && aboutUser.length === 0 ? [] : aboutUser;
    const markdown = buildFactsMarkdown({ forUser: rules, aboutUser: facts });
    if (markdown === '') return { ok: false, error: 'empty-buckets' };
    const llm = service();
    const method = llmMethod(llm);
    if (method === null) return { ok: false, error: 'llm-unavailable' };
    const route = routeOf(typeof resolveModel === 'function' ? resolveModel() : null);
    if (route === null) return { ok: false, error: 'model-unavailable' };
    // Everything the selection carries goes along: a provider may refuse a request
    // that lacks its own fields (`reasoningEffort` and friends).

    const { system, messages } = summaryMessages({ forUser: rules, aboutUser: facts, limit, language });
    const startedAt = Date.now();
    const promptLength = system.length + (messages[0]?.content?.length ?? 0);
    last = { at: startedAt, ok: null, error: null, promptLength, answerLength: 0 };
    let collected = '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('summary-timeout')), SUMMARY_TIMEOUT_MS);
    try {
      const call = {
        ...route,
        system,
        messages,
        maxTokens: SUMMARY_MAX_TOKENS,
        signal: controller.signal
      };
      const stream = llm[method](call);
      // `complete`/`chat` may answer with a string instead of a stream.
      if (typeof stream === 'string') collected = stream;
      for await (const chunk of typeof stream === 'string' ? [] : stream) {
        if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') collected += chunk.text;
        if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') {
          return { ok: false, error: 'llm-error' };
        }
      }
    } catch (error) {
      // The real error, not a code: guessing costs another round.
      const message = String(error?.message ?? error);
      log?.warn?.(`[dsh-assistants] summary failed: ${message}${error?.code ? ` (${error.code})` : ''}`);
      return {
        ok: false,
        error: 'llm-error',
        message,
        code: typeof error?.code === 'string' ? error.code : null,
        stack: typeof error?.stack === 'string' ? error.stack.slice(0, 600) : null
      };
    } finally {
      clearTimeout(timer);
    }
    const text = clampSummary(collected, limit);
    last = { ...last, ok: text !== '', answerLength: collected.length, error: text === '' ? 'empty-summary' : null };
    if (text === '') return { ok: false, error: 'empty-summary', message: `the model returned ${collected.length} characters` };
    return { ok: true, text };
  }

  return { available, describe, lastAttempt, summarise };
}
