// The memory-bank admin card: one compact fieldset with three label|value rows
// (model, status, vectors). No long explanations — the facts live in hover hints,
// and the consequence of a missing model is folded into the status line itself.
//
// Behaviour that must survive the compaction: the card polls while mounted and
// refetches right after any action; a failed request surfaces its error inside the
// fieldset as one short line; the download button exists only while the model is
// not downloaded.

import { createElement as h, useEffect, useState } from 'react';
import { downloadEmbeddingModel, getEmbeddingStatus, reindexEmbedding } from './api.js';
import { BankRows } from './bank-rows.js';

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

/** The status cell: downloaded / not downloaded / downloading NN% (X MB). */
export function embeddingStatusText(t, status) {
  if (status === null || status === undefined) return t('embedding.unknownValue');
  if (status.enabled !== true) return t('embedding.disabled');
  const run = status.lastRun;
  const downloading = status.state === 'downloading' || (run?.status === 'running' && run?.kind === 'download');
  if (downloading) {
    const progress = Math.max(0, Math.min(100, Math.round(Number(run?.progress ?? 0))));
    const soFar = formatMegabytes(run?.progressBytes);
    return `${t('embedding.downloading')} ${progress}%${soFar === null ? '' : ` (${soFar})`}`;
  }
  if (status.downloaded === true) return t('embedding.statusDownloaded');
  return t('embedding.statusNotDownloaded');
}

/**
 * Poll `getStatus` on an interval and push the result through `onStatus`/`onError`.
 * Always reschedules — a run keeps going on the server after the tab closes; the
 * card only observes it. Returns a stop function. Timers are injectable for tests.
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

function row(label, value, extra = null, title = null) {
  return h(
    'div',
    { className: 'da-embedding__row', title: title ?? undefined },
    h('span', { className: 'da-embedding__label' }, `${label}: `),
    h('span', { className: 'da-embedding__value' }, value),
    extra
  );
}

const BANKS = ['about-user', 'for-this-user', 'memory', 'assistant-notes'];

/** The four compact totals lines shown under the state fieldset. */
function memorySummaryRows(t, memory) {
  const unknown = t('embedding.unknownValue');
  const rows = memory?.rows ?? {};
  const lastWrite = memory?.lastWrite ?? {};
  return [
    [t('embedding.bankRows'), BANKS.map((bank) => `${bank} ${rows[bank] ?? 0}`).join(' · ')],
    [t('embedding.people'), `${t('embedding.users')} ${memory?.distinctUsers ?? 0} · ${t('embedding.assistants')} ${memory?.distinctAssistants ?? 0}`],
    [t('embedding.totals'), `${memory?.total ?? 0} (${t('embedding.archived')} ${memory?.archived ?? 0} · ${t('embedding.vectorized')} ${memory?.withVector ?? 0} · ${t('embedding.db')} ${formatMegabytes(memory?.dbSize) ?? unknown})`],
    [t('embedding.updated'), BANKS.map((bank) => `${bank} ${lastWrite[bank] ?? unknown}`).join(' · ')]
  ];
}

export function EmbeddingCard({ t, session = '' }) {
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
  const downloaded = status?.downloaded === true;
  const unknown = translate('embedding.unknownValue');

  const modelHint = [
    status?.cacheDir,
    downloaded ? formatMegabytes(status.sizeBytes) : null,
    status?.dimension != null ? `${translate('embedding.dimension')}: ${status.dimension}` : null
  ]
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');

  const lastRunHint =
    lastRun === null
      ? translate('embedding.lastRun')
      : [
          translate('embedding.lastRun'),
          `${lastRun.kind ?? unknown}, ${lastRun.status ?? unknown}, ${lastRun.rows ?? 0} ${translate('embedding.rows')}, ${formatSeconds(lastRun.ms) ?? unknown}, ${lastRun.finishedAt ?? unknown}`
        ].join(': ');

  const summary = memorySummaryRows(translate, status?.memory ?? null);

  return [
    h(
      'fieldset',
      { className: 'da-embedding' },
      h('legend', null, translate('embedding.legend')),
      row(translate('embedding.model'), status?.model ?? unknown, null, modelHint),
      row(
        translate('embedding.status'),
        embeddingStatusText(translate, status),
        status?.enabled === true && !downloaded && !running && !busy
          ? h(
              'button',
              {
                type: 'button',
                className: 'da-button da-button--compact',
                title: translate('embedding.download'),
                'aria-label': translate('embedding.download'),
                disabled: busy || running,
                onClick: () => start('download', downloadEmbeddingModel)
              },
              action === 'download' ? `${translate('embedding.download')}…` : translate('embedding.download')
            )
          : null
      ),
      row(
        translate('embedding.vectorsLabel'),
        status?.enabled === true ? `${status.indexed ?? 0} / ${status.total ?? 0}` : '—',
        downloaded
          ? h(
              'button',
              {
                type: 'button',
                className: 'da-button da-button--compact',
                title: lastRunHint,
                'aria-label': translate('embedding.reindex'),
                disabled: busy || running,
                onClick: () => start('reindex', reindexEmbedding)
              },
              action === 'reindex' ? `${translate('embedding.reindex')}…` : translate('embedding.reindex')
            )
          : null
      ),
      notice === null ? null : h('p', { className: 'da-status da-status--ok' }, notice),
      error === null ? null : h('p', { className: 'da-error' }, error)
    ),
    h(
      'fieldset',
      { className: 'da-embedding da-embedding__summary' },
      h('legend', null, translate('embedding.summaryTitle')),
      ...summary.map(([label, value]) =>
        h(
          'div',
          { className: 'da-embedding__summary-row' },
          h('span', { className: 'da-embedding__label' }, `${label}: `),
          h('span', { className: 'da-embedding__value' }, value)
        )
      )
    ),
    h(BankRows, { t: translate, bank: 'memory', session }),
    h(BankRows, { t: translate, bank: 'assistant-notes', session })
  ];
}
