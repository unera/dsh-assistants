// Talking to the plugin's own host routes. No state, no caching: the components
// ask, the host answers, and a failure surfaces as a message instead of a silent
// empty screen.

const BASE = '/__as';

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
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

export const getState = () => request('/state');
export const getBots = () => request('/bots');
export const getDiag = (sessionId) =>
  request(sessionId ? `/diag?session=${encodeURIComponent(sessionId)}` : '/diag');
export const save = (payload) => request('/save', { method: 'POST', body: JSON.stringify(payload) });
export const setSession = (sessionId, override) =>
  request('/session', { method: 'POST', body: JSON.stringify({ session: sessionId, ...override }) });
export const addMemory = (sessionId, text, target) =>
  request('/memory', { method: 'POST', body: JSON.stringify({ session: sessionId, text, target }) });
export const deleteMemory = (sessionId, id, target) =>
  request('/memory', {
    method: 'POST',
    body: JSON.stringify({ session: sessionId, action: 'delete', id, target })
  });

/** Beacon: tells the host what the client managed to mount, so it shows up in the journal. */
export const reportClient = (report) =>
  request('/client-report', { method: 'POST', body: JSON.stringify(report) }).catch(() => null);

/** What the model would actually see for this pair; read-only, no state change. */
export const getPreview = ({ assistant = '', user = '' }) => {
  const params = new URLSearchParams();
  if (assistant !== '') params.set('assistant', assistant);
  if (user !== '') params.set('user', user);
  return request(`/preview?${params.toString()}`);
};

/** Recompute one bucket; `full` ignores the previous summary and re-reads everything. */
export const refreshSummaryFull = ({ assistant, user, kind }) =>
  request('/summary', { method: 'POST', body: JSON.stringify({ assistant, user, kind, full: true }) });

/** Recompute one bucket's summary through the model; 503 means no model access. */
export const refreshSummary = ({ assistant, user, kind }) =>
  request('/summary', { method: 'POST', body: JSON.stringify({ assistant, user, kind }) });

/** Has this conversation started? Decides whether the composer pickers are editable. */
export const getSessionInfo = (session) => request(`/session-info?session=${encodeURIComponent(session)}`);

/** Which persona pair the rules give this (not yet existing) session. */
export const getResolve = ({ session = '', transport = 'web' } = {}) => {
  const params = new URLSearchParams();
  if (session !== '') params.set('session', session);
  else params.set('transport', transport);
  return request(`/resolve?${params.toString()}`);
};

/** Read-only embedding state: model, cache dir, indexed/total, last run. */
export const getEmbeddingStatus = () => request('/memory/embedding');

/** Download the ONNX model into the cache (returns a run id immediately). */
export const downloadEmbeddingModel = () => request('/memory/embedding/download', { method: 'POST' });

/** Rebuild the vector index for pre-existing rows (returns a run id immediately). */
export const reindexEmbedding = () => request('/memory/embedding/reindex', { method: 'POST' });

/** Read-only keyset page of one search-only bank, filtered by an explicit id. */
export const getBankRows = ({ bank, after = null, user = '', assistant = '', limit = 25 } = {}) => {
  const params = new URLSearchParams();
  params.set('bank', bank);
  params.set('limit', String(limit));
  if (after !== null && after !== undefined && after !== '') params.set('after', String(after));
  if (user !== '') params.set('user', user);
  if (assistant !== '') params.set('assistant', assistant);
  return request(`/memory/rows?${params.toString()}`);
};
