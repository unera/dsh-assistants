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
/** One request carries at most this many characters of facts. */
export const SUMMARY_INPUT_LIMIT = 40_000;
/** Never fan out further than this; the tail is dropped and logged. */
export const SUMMARY_MAX_CHUNKS = 20;

/** A chunk or reason as JSON, cut so the diagnostics stay readable. */
function safeJson(value, limit = 2000) {
  try {
    const text = JSON.stringify(value);
    return typeof text === 'string' ? text.slice(0, limit) : String(value).slice(0, limit);
  } catch {
    return String(value).slice(0, limit);
  }
}

/** Turn a provider's reason (object or string) into an Error that carries its text. */
function toError(reason, prefix) {
  if (reason instanceof Error) return reason;
  // A reason that carries a message is used as the error text; anything else is kept
  // whole, because a provider's own words are the only clue we get.
  const message = typeof reason?.message === 'string' && reason.message !== '' ? reason.message : null;
  const text = message ?? (typeof reason === 'string' ? reason : safeJson(reason, 2000));
  const error = new Error(text === '' ? `${prefix}: no reason` : text);
  if (typeof reason?.code === 'string') error.code = reason.code;
  error.raw = safeJson(reason, 2000);
  return error;
}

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

/**
 * The routes to try, in order: the host's current selection, then an explicit
 * fallback. A subscription provider can refuse a plain request outright, and having a
 * second route turns "impossible" into "works on the other one".
 */
export function routeCandidates(primary, fallback = null) {
  const list = [];
  for (const candidate of [primary, fallback]) {
    const route = routeOf(candidate);
    if (route === null) continue;
    const key = `${route.provider}:${route.model}`;
    if (list.some((entry) => `${entry.provider}:${entry.model}` === key)) continue;
    list.push(route);
  }
  return list;
}

export function createSummariser({
  resolveService = () => null,
  resolveModel = () => null,
  resolveFallback = () => null,
  log = null
} = {}) {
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
  /**
   * One model call, returning text or a described failure.
   *
   * @param {object} options `{system, messages, signal}`
   */
  async function callModel({ system, messages, route }) {
    const llm = service();
    const method = llmMethod(llm);
    if (method === null) return { ok: false, error: 'llm-unavailable' };
    if (route === null || route === undefined) return { ok: false, error: 'model-unavailable' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('summary-timeout')), SUMMARY_TIMEOUT_MS);
    let collected = '';
    let chunkCount = 0;
    let streamError = null;
    let rawReason = null;
    const chunkTypes = [];
    try {
      // The agent loop sends everything as messages (`buildRequest` has no `system`
      // field), and a subscription provider may reject a request that carries one.
      const wire = [
        ...(typeof system === 'string' && system !== '' ? [{ role: 'system', content: system }] : []),
        ...messages
      ];
      const stream = llm[method]({ ...route, messages: wire, maxTokens: SUMMARY_MAX_TOKENS, signal: controller.signal });
      if (typeof stream === 'string') {
        collected = stream;
        chunkCount = 1;
      }
      for await (const chunk of typeof stream === 'string' ? [] : stream) {
        chunkCount += 1;
        if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') collected += chunk.text;
        chunkTypes.push(String(chunk?.type ?? 'unknown'));
        // A provider may report the failure inside the stream instead of throwing, and
        // its reason may be the only place the actual cause lives — keep all of it.
        if (chunk?.type === 'error' || chunk?.error !== undefined) {
          rawReason = { errorChunk: safeJson(chunk) };
          streamError = toError(chunk?.error ?? chunk?.message ?? chunk, 'stream error');
        }
        if (chunk?.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
          rawReason = { reason: safeJson(chunk.reason), finishChunk: safeJson(chunk) };
          streamError = toError(chunk.reason, `stream ${chunk.reason?.kind}`);
        }
      }
    } catch (error) {
      return fail(error, { chunkCount, collected });
    } finally {
      clearTimeout(timer);
    }
    if (streamError !== null) {
      return fail(streamError, { chunkCount, collected, chunkTypes, raw: rawReason });
    }
    if (collected.trim() === '') {
      return {
        ok: false,
        error: 'empty-answer',
        message: `empty answer after ${chunkCount} chunks (${chunkTypes.join(', ') || 'no chunks'})`,
        chunkCount,
        chunkTypes
      };
    }
    return { ok: true, text: collected, chunkCount };
  }

  function fail(error, { chunkCount = 0, collected = '', chunkTypes = [], raw = null } = {}) {
    const message = String(error?.message ?? error ?? 'unknown error');
    log?.warn?.(`[dsh-assistants] summary call failed: ${message}${error?.code ? ` (${error.code})` : ''}`);
    return {
      ok: false,
      error: 'llm-error',
      message,
      code: typeof error?.code === 'string' ? error.code : null,
      stack: typeof error?.stack === 'string' ? error.stack.slice(0, 600) : null,
      chunkCount,
      chunkTypes,
      raw,
      answerLength: collected.length
    };
  }

  /**
   * Summarise a pair of buckets, in batches when the input is large.
   *
   * @param {object} options `{forUser, aboutUser, previous, limit, language, inputLimit, full}`
   */
  async function summarise({
    forUser = [],
    aboutUser = [],
    rows,
    previous = null,
    full = false,
    limit = SUMMARY_LIMIT,
    language = 'ru',
    inputLimit = SUMMARY_INPUT_LIMIT
  } = {}) {
    // One caller still passes a plain list; keep that working without a second path.
    const rules = rows !== undefined && forUser.length === 0 && aboutUser.length === 0 ? rows : forUser;
    const facts = rows !== undefined && forUser.length === 0 && aboutUser.length === 0 ? [] : aboutUser;

    // Incremental by default: the previous summary plus what was added since beats
    // re-reading thousands of rows, and it keeps the request small by construction.
    const previousText = typeof previous === 'string' ? previous.trim() : String(previous?.text ?? '').trim();
    const previousCount = Number(previous?.count) || 0;
    const totalRows = rules.length + facts.length;
    const incremental = !full && previousText !== '' && previousCount > 0 && previousCount <= totalRows;
    const newRules = incremental ? rules.slice(previousCount > 0 && facts.length === 0 ? previousCount : 0) : rules;
    const newFacts = incremental && facts.length > 0 ? facts.slice(previousCount) : facts;

    const markdown = buildFactsMarkdown({ forUser: newRules, aboutUser: newFacts });
    if (markdown === '' && previousText === '') return { ok: false, error: 'empty-buckets' };

    const { chunks: batches, dropped } = chunkMarkdown(markdown, inputLimit);
    if (dropped > 0) log?.warn?.(`[dsh-assistants] summary dropped ${dropped} characters beyond ${SUMMARY_MAX_CHUNKS} batches`);

    // Service first, routes second: no llm at all is a different failure from a
    // service that has no model selected.
    if (llmMethod(service()) === null) return { ok: false, error: 'llm-unavailable' };
    // One route after another: a subscription provider may refuse, the account route
    // may not. The attempts are recorded so the card can show what was tried.
    const primary = routeOf(typeof resolveModel === 'function' ? resolveModel() : null);
    const fallback = typeof resolveFallback === 'function' ? resolveFallback() : null;
    const routes = routeCandidates(primary, fallback);
    if (routes.length === 0) return { ok: false, error: 'model-unavailable' };

    const startedAt = Date.now();
    last = {
      at: startedAt,
      ok: null,
      error: null,
      chunks: batches.length,
      inputLimit,
      incremental,
      promptLength: 0,
      answerLength: 0
    };

    // Intermediate passes, one per batch: a fragment becomes 15-20 lines.
    const partials = [];
    if (batches.length > 1) {
      for (const batch of batches) {
        const call = partialMessages({ rows: [batch], language });
        const answer = await callModel({ ...call, route: routes[0] });
        if (answer.ok !== true) {
          last = { ...last, ok: false, error: answer.message ?? answer.error };
          return answer;
        }
        partials.push(answer.text);
      }
    }
    const condensed = partials.length > 0 ? partials.join('\n') : markdown;

    const finalInput = incremental && previousText !== ''
      ? `## предыдущая сводка\n${previousText}\n\n${condensed}`
      : condensed;
    const { system, messages } = summaryMessages({
      forUser: [],
      aboutUser: [],
      limit,
      language
    });
    const finalSystem = system;
    const finalMessages = [{ role: 'user', content: finalInput }];
    last = { ...last, promptLength: finalSystem.length + finalInput.length };

    const attempts = [];
    let answer = null;
    for (const route of routes) {
      answer = await callModel({ system: finalSystem, messages: finalMessages, route });
      attempts.push({
        route: `${route.provider}:${route.model}`,
        ok: answer.ok === true,
        error: answer.ok === true ? null : answer.message ?? answer.error,
        code: answer.code ?? null
      });
      if (answer.ok === true) break;
    }
    last = { ...last, attempts, raw: answer.raw ?? null, chunkTypes: answer.chunkTypes ?? [] };
    if (answer.ok !== true) {
      const tried = attempts.map((entry) => `${entry.route}: ${entry.error}`).join(' | ');
      last = { ...last, ok: false, error: answer.message ?? answer.error, answerLength: answer.answerLength ?? 0 };
      return { ...answer, message: `${answer.message ?? answer.error} (tried ${tried})` };
    }
    const text = clampSummary(answer.text, limit);
    last = {
      ...last,
      ok: text !== '',
      error: text === '' ? 'empty answer' : null,
      answerLength: answer.text.length
    };
    if (text === '') return { ok: false, error: 'empty-answer', message: 'empty answer' };
    return { ok: true, text, chunks: batches.length };
  }

  return { available, describe, lastAttempt, summarise };
}

/**
 * Split rows into batches whose text stays under `limit` characters.
 *
 * The whole point is that one request must stay small: sending 696 000 characters
 * made the provider refuse, and no amount of prompt wording fixes that.
 *
 * @param {object[]} rows
 * @param {number} [limit]
 * @param {number} [maxChunks]
 * @returns {{chunks: object[][], dropped: number}}
 */
export function chunkRows(rows, limit = SUMMARY_INPUT_LIMIT, maxChunks = SUMMARY_MAX_CHUNKS) {
  const list = Array.isArray(rows) ? rows : [];
  const chunks = [];
  let current = [];
  let size = 0;
  for (const row of list) {
    const text = typeof row === 'string' ? row : String(row?.text ?? '');
    const cost = text.length + 3; // the "- " prefix and the newline
    if (cost > limit) {
      // A single oversized row is cut rather than dropped: it still carries meaning.
      if (current.length > 0) {
        chunks.push(current);
        current = [];
        size = 0;
      }
      chunks.push([{ ...(typeof row === 'object' ? row : {}), text: text.slice(0, Math.max(0, limit - 3)) }]);
      continue;
    }
    if (size + cost > limit && current.length > 0) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(row);
    size += cost;
  }
  if (current.length > 0) chunks.push(current);
  if (chunks.length <= maxChunks) return { chunks, dropped: 0 };
  const kept = chunks.slice(0, maxChunks);
  const dropped = chunks.slice(maxChunks).reduce((sum, chunk) => sum + chunk.length, 0);
  return { chunks: kept, dropped };
}

/**
 * Split markdown into batches of at most `limit` characters, on line boundaries.
 *
 * The section headings are kept with the lines that follow them, so a fragment still
 * says what it is about.
 */
export function chunkMarkdown(markdown, limit = SUMMARY_INPUT_LIMIT, maxChunks = SUMMARY_MAX_CHUNKS) {
  const text = typeof markdown === 'string' ? markdown : '';
  if (text.length <= limit) return { chunks: text === '' ? [] : [text], dropped: 0 };
  const chunks = [];
  let current = '';
  let dropped = 0;
  for (const line of text.split('\n')) {
    const next = current === '' ? line : `${current}\n${line}`;
    if (next.length <= limit) {
      current = next;
      continue;
    }
    if (current !== '') chunks.push(current);
    // A single line longer than the limit is cut, not dropped.
    current = line.length > limit ? line.slice(0, limit) : line;
  }
  if (current !== '') chunks.push(current);
  if (chunks.length <= maxChunks) return { chunks, dropped };
  dropped = chunks.slice(maxChunks).join('\n').length;
  return { chunks: chunks.slice(0, maxChunks), dropped };
}

/** Prompt for one batch: a compression pass, not the final answer. */
export function partialMessages({ rows, language = 'ru' }) {
  const facts = (Array.isArray(rows) ? rows : [])
    .map((row) => (typeof row === 'string' ? row : row?.text))
    .filter((line) => typeof line === 'string' && line.trim() !== '')
    .map((line) => `- ${line.trim()}`)
    .join('\n');
  const system =
    language === 'en'
      ? 'Compress this fragment of notes into 15-20 lines, keeping the meaning. Invent nothing. Answer with the lines only.'
      : language === 'zh'
        ? '把这段笔记压缩成 15-20 行，保留含义，不要编造。只回答这些行。'
        : 'Сожми этот фрагмент заметок в 15–20 строк, не теряя сути. Ничего не выдумывай. Ответь только этими строками.';
  return { system, messages: [{ role: 'user', content: facts }] };
}
