// The embedding admin card. It answers the one question the operator actually has —
// "is the model downloaded and is the index built?" — as plain facts, never a single
// green word. It polls the status route on its own (a run keeps going on the server
// after the tab closes; the card only observes it), and every button visibly reacts:
// it disables itself, shows a suffix while its request is in flight, and prints the
// server's answer or the full error in the card.

import { createElement as h, useEffect, useState } from 'react';
import { downloadEmbeddingModel, getEmbeddingStatus, reindexEmbedding } from './api.js';

/** Bytes → a short megabyte string, or null when the number is unusable. */
export function formatMegabytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n)) return null;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/** Milliseconds → a short seconds string, or null when the number is unusable. */
export function formatSeconds(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return null;
  return `${(n / 1000).toFixed(1)} s`;
}

/**
 * The one-line summary at the top of the card. When the state cannot be determined,
 * the answer is the honest "unknown" — never a false "ready".
 */
export function embeddingSummary(t, status) {
  if (status === null || status === undefined) return t('embedding.unknown');
  if (status.enabled !== true) return t('embedding.disabled');
  const run = status.lastRun;
  const progress = Math.max(0, Math.min(100, Math.round(Number(run?.progress ?? 0))));
  const soFar = formatMegabytes(run?.progressBytes);
  switch (status.state) {
    case 'not-downloaded':
      return t('embedding.notDownloadedHint');
    case 'downloading':
      return `${t('embedding.downloading')} ${progress}%${soFar === null ? '' : ` (${soFar})`}`;
    case 'indexing':
      return `${t('embedding.indexing')} ${progress}%`;
    case 'ready':
      return `${t('embedding.ready')} · ${status.indexed ?? 0} ${t('embedding.vectors')}`;
    default:
      return t('embedding.unknown');
  }
}

/**
 * Poll `getStatus` on an interval and push the result through `onStatus`/`onError`.
 * Always reschedules — the poll does not stop when a run is not in flight, so a run
 * started elsewhere (or before a tab close) shows up without a manual refresh.
 * Returns a stop function. Timers are injectable for tests.
 */
export function createEmbeddingPoller({
  getStatus,
  onStatus,
  onError,
  intervalMs = 2500,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout
}) {
  let alive = true;
  let timer = null;
  const refresh = async () => {
    try {
      const answer = await getStatus();
      if (alive) onStatus(answer);
    } catch (failure) {
      if (alive) onError(failure?.message ?? String(failure));
    } finally {
      if (alive) timer = setTimeoutFn(refresh, intervalMs);
    }
  };
  refresh();
  return () => {
    alive = false;
    if (timer !== null) clearTimeoutFn(timer);
  };
}

function fact(label, value) {
  return h(
    'p',
    { className: 'da-embedding__fact' },
    h('span', { className: 'da-embedding__fact-label' }, `${label}: `),
    value
  );
}

export function EmbeddingCard({ t }) {
  const translate = typeof t === 'function' ? t : (key) => key;
  const [status, setStatus] = useState(null);
  const [action, setAction] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(
    () =>
      createEmbeddingPoller({
        getStatus: getEmbeddingStatus,
        onStatus: setStatus,
        onError: setError
      }),
    []
  );

  const start = (kind, request) => {
    setError(null);
    setNotice(null);
    setAction(kind);
    return request()
      .then((answer) => {
        if (answer?.ok !== true) {
          setError(answer?.error ?? translate('embedding.actionFailed'));
          return;
        }
        if (answer?.alreadyRunning === true) setNotice(translate('embedding.alreadyRunning'));
        else if (answer?.alreadyDone === true) setNotice(translate('embedding.alreadyDone'));
        else setNotice(kind === 'download' ? translate('embedding.downloadStarted') : translate('embedding.reindexStarted'));
        // Reflect the new run immediately, then the poller keeps it fresh.
        return getEmbeddingStatus().then(setStatus).catch(() => {});
      })
      .catch((failure) => setError(failure?.message ?? String(failure)))
      .finally(() => setAction(null));
  };

  const lastRun = status?.lastRun ?? null;
  const running =
    status?.state === 'downloading' ||
    status?.state === 'indexing' ||
    lastRun?.status === 'running';
  const busy = action !== null;
  const unknown = translate('embedding.unknownValue');
  const lastRunLine =
    lastRun === null
      ? unknown
      : [
          lastRun.kind ?? unknown,
          lastRun.status ?? unknown,
          `${lastRun.rows ?? 0} ${translate('embedding.rows')}`,
          formatSeconds(lastRun.ms),
          lastRun.finishedAt ?? unknown
        ]
          .filter((part) => part !== null && part !== '')
          .join(' · ');

  return h(
    'section',
    { className: 'da-section da-embedding' },
    h('h2', { className: 'da-list__title' }, translate('tabs.embedding')),
    h('p', { className: 'da-embedding__summary' }, embeddingSummary(translate, status)),
    running ? h('p', { className: 'da-hint' }, translate('embedding.runningNote')) : null,
    fact(translate('embedding.model'), status?.model ?? unknown),
    fact(
      translate('embedding.downloaded'),
      status?.downloaded === true ? translate('embedding.yes') : status?.downloaded === false ? translate('embedding.no') : unknown
    ),
    fact(translate('embedding.size'), status?.downloaded === true ? formatMegabytes(status.sizeBytes) ?? unknown : '—'),
    fact(translate('embedding.dimension'), status?.dimension ?? unknown),
    fact(translate('embedding.vectors'), status?.enabled === true ? `${status.indexed ?? 0} / ${status.total ?? 0}` : '—'),
    fact(translate('embedding.lastRun'), lastRunLine),
    notice === null ? null : h('p', { className: 'da-status da-status--ok' }, notice),
    error === null ? null : h('p', { className: 'da-error' }, error),
    h(
      'div',
      { className: 'da-toolbar' },
      h(
        'button',
        {
          type: 'button',
          className: 'da-button',
          title: translate('embedding.download'),
          disabled: busy || running || status?.enabled !== true,
          onClick: () => start('download', downloadEmbeddingModel)
        },
        action === 'download' ? `${translate('embedding.download')}…` : translate('embedding.download')
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'da-button',
          title: translate('embedding.reindex'),
          disabled: busy || running || status?.downloaded !== true,
          onClick: () => start('reindex', reindexEmbedding)
        },
        action === 'reindex' ? `${translate('embedding.reindex')}…` : translate('embedding.reindex')
      )
    ),
    status?.enabled !== true ? h('p', { className: 'da-hint' }, translate('embedding.disabledHint')) : null
  );
}
