// The embedding admin card: "is the model downloaded?", how many vectors exist,
// and the two actions (download, reindex). Honest by construction — an unreadable
// cache dir or a missing model id answers "unknown"/"not downloaded", never a green
// check. While a run is in flight the card polls the status route on its own.

import { createElement as h, useEffect, useState } from 'react';
import { downloadEmbeddingModel, getEmbeddingStatus, reindexEmbedding } from './api.js';

/** Map the route's state into the single line the card shows. */
export function embeddingLabel(t, status) {
  if (status === null || status === undefined) return t('embedding.unknown');
  if (status.enabled !== true) return t('embedding.disabled');
  const progress = Math.max(0, Math.min(100, Math.round(Number(status.lastRun?.progress ?? 0))));
  switch (status.state) {
    case 'not-downloaded':
      return t('embedding.notDownloaded');
    case 'downloading':
      return `${t('embedding.downloading')} ${progress}%`;
    case 'indexing':
      return `${t('embedding.indexing')} ${progress}%`;
    case 'ready':
      return `${t('embedding.ready')} · ${status.indexed ?? 0} ${t('embedding.vectors')}`;
    default:
      return t('embedding.unknown');
  }
}

export function EmbeddingCard({ t }) {
  const translate = typeof t === 'function' ? t : (key) => key;
  const [status, setStatus] = useState(null);
  const [action, setAction] = useState(null);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    let timer = null;
    const refresh = async () => {
      try {
        const answer = await getEmbeddingStatus();
        if (!alive) return;
        setStatus(answer);
        // Keep refreshing on its own while a download/reindex is in flight.
        if (answer?.state === 'downloading' || answer?.state === 'indexing') {
          timer = setTimeout(() => setTick((value) => value + 1), 1000);
        }
      } catch (failure) {
        if (alive) setError(failure?.message ?? String(failure));
      }
    };
    refresh();
    return () => {
      alive = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [tick]);

  const running = status?.state === 'downloading' || status?.state === 'indexing';
  const busy = action !== null;
  const run = (request) => {
    setError(null);
    setAction(request);
    request()
      .then((answer) => {
        if (answer?.ok !== true) setError(answer?.error ?? 'embedding.actionFailed');
        setTick((value) => value + 1); // refetch right away, then poll if running
      })
      .catch((failure) => setError(failure?.message ?? String(failure)))
      .finally(() => setAction(null));
  };

  return h(
    'section',
    { className: 'da-section da-embedding' },
    h('h2', { className: 'da-list__title' }, translate('tabs.embedding')),
    h('p', { className: 'da-embedding__state' }, embeddingLabel(translate, status)),
    h('p', { className: 'da-hint' }, `${translate('embedding.model')}: ${status?.model ?? '—'}`),
    h('p', { className: 'da-hint' }, `${translate('embedding.cacheDir')}: ${status?.cacheDir ?? '—'}`),
    status?.enabled !== true ? h('p', { className: 'da-hint' }, translate('embedding.disabledHint')) : null,
    error === null ? null : h('p', { className: 'da-error' }, error),
    h(
      'div',
      { className: 'da-toolbar' },
      h(
        'button',
        {
          type: 'button',
          className: 'da-button',
          disabled: running || busy || status?.enabled !== true,
          onClick: () => run(downloadEmbeddingModel)
        },
        translate('embedding.download')
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'da-button',
          disabled: running || busy || status?.downloaded !== true,
          onClick: () => run(reindexEmbedding)
        },
        translate('embedding.reindex')
      )
    )
  );
}
