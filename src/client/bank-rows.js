// Read-only, keyset-paged list of one search-only bank. No edit, no delete, no save:
// the list exists for looking, and the only control is "Next" (which appends, never
// replaces). Identity comes from the session resolved on the host, exactly like the
// model tools, so a person never sees another user's or assistant's rows here.

import { createElement as h, useEffect, useState } from 'react';
import { getBankRows } from './api.js';

function localTime(iso) {
  if (typeof iso !== 'string' || iso === '') return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return date.toLocaleString();
  } catch {
    return iso;
  }
}

export function BankRows({ t, bank, session = '' }) {
  const translate = typeof t === 'function' ? t : (key) => key;
  const [rows, setRows] = useState([]);
  const [after, setAfter] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const load = (nextAfter, append) => {
    setBusy(true);
    setError(null);
    return getBankRows({ bank, after: nextAfter, session })
      .then((answer) => {
        const next = Array.isArray(answer?.rows) ? answer.rows : [];
        setRows((previous) => (append ? [...previous, ...next] : next));
        setAfter(next.length > 0 ? next[next.length - 1].id : null);
        setHasMore(answer?.hasMore === true);
        setLoaded(true);
      })
      .catch((failure) => setError(failure?.message ?? String(failure)))
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    load(null, false);
  }, []);

  const title = bank === 'memory' ? translate('bank.memoryTitle') : translate('bank.notesTitle');
  const empty = bank === 'memory' ? translate('bank.memoryEmpty') : translate('bank.notesEmpty');

  return h(
    'section',
    { className: 'da-bank' },
    h('h3', { className: 'da-bank__title' }, title),
    error === null ? null : h('p', { className: 'da-error' }, error),
    loaded && rows.length === 0 ? h('p', { className: 'da-hint' }, empty) : null,
    ...rows.map((row) =>
      h(
        'div',
        { className: 'da-bank-row', title: row.text },
        h('span', { className: 'da-bank-row__time' }, localTime(row.createdAt)),
        row.ttlClass ? h('span', { className: 'da-bank-row__ttl' }, row.ttlClass) : null,
        h('span', { className: 'da-bank-row__text' }, row.text)
      )
    ),
    hasMore
      ? h(
          'button',
          {
            type: 'button',
            className: 'da-button da-button--compact',
            disabled: busy,
            onClick: () => load(after, true)
          },
          busy ? `${translate('bank.next')}…` : translate('bank.next')
        )
      : null
  );
}
