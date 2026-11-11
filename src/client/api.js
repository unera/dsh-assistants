// Talking to the plugin's own host routes. No state, no caching: the components
// ask, the host answers, and a failure surfaces as a message instead of a silent
// empty screen.
//
// The routes live under `/api/assistants`, which the host admits only for an
// authenticated owner. Identifiers travel in the JSON body, never in the path.

const BASE = '/api/assistants';

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    cache: 'no-store',
    ...options
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text === '' ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const reason = parsed?.error ?? parsed?.problems?.join('; ') ?? `${response.status} ${response.statusText}`;
    throw new Error(reason);
  }
  return parsed;
}

const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });

export const getState = () => request('/state');
export const getBots = () => request('/bots');

/** The host's model catalogue: providers, models and their reasoning efforts. */
export const getModels = () => request('/models');
export const getDiag = (sessionId) =>
  post('/diag', sessionId ? { session: sessionId } : {});
export const save = (payload) => post('/save', payload);
export const setSession = (sessionId, override) =>
  post('/session', { session: sessionId, ...override });
export const addMemory = (sessionId, text, target) =>
  post('/memory', { session: sessionId, text, target });
export const deleteMemory = (sessionId, id, target) =>
  post('/memory', { session: sessionId, action: 'delete', id, target });

/** Beacon: tells the host what the client managed to mount, so it shows up in the journal. */
export const reportClient = (report) =>
  post('/client-report', report).catch(() => null);

/** What the model would actually see for this pair; read-only, no state change. */
export const getPreview = ({ assistant = '', user = '' }) =>
  post('/preview', { assistant, user });

/** Recompute one bucket; `full` ignores the previous summary and re-reads everything. */
export const refreshSummaryFull = ({ assistant, user, kind }) =>
  post('/summary', { assistant, user, kind, full: true });

/** Recompute one bucket's summary through the model; 503 means no model access. */
export const refreshSummary = ({ assistant, user, kind }) =>
  post('/summary', { assistant, user, kind });

/** Has this conversation started? Decides whether the composer pickers are editable. */
export const getSessionInfo = (session) => post('/session-info', { session });

/**
 * Which persona pair the rules give this (not yet existing) session.
 *
 * The transport travels ALWAYS, session or not: once a session id exists the host used
 * to answer from the identity store alone, and a session it had not registered yet
 * resolved as `unknown` — the assistant rule matched, no user rule did, and the pickers
 * opened with the default assistant and "нет".
 */
export const getResolve = ({ session = '', transport = 'web' } = {}) =>
  post('/resolve', { ...(session === '' ? {} : { session }), ...(transport === '' ? {} : { transport }) });

/** Read-only embedding state: model, cache dir, indexed/total, last run. */
export const getEmbeddingStatus = () => request('/memory/embedding');

/** Download the ONNX model into the cache (returns a run id immediately). */
export const downloadEmbeddingModel = () => post('/memory/embedding/download');

/** Rebuild the vector index for pre-existing rows (returns a run id immediately). */
export const reindexEmbedding = () => post('/memory/embedding/reindex');

/** Read-only keyset page of one search-only bank, filtered by an explicit id. */
export const getBankRows = ({ bank, after = null, user = '', assistant = '', limit = 25 } = {}) => {
  const body = { bank, limit };
  if (after !== null && after !== undefined && after !== '') body.after = String(after);
  if (user !== '') body.user = user;
  if (assistant !== '') body.assistant = assistant;
  return post('/memory/rows', body);
};
