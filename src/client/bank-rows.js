// Read-only, keyset-paged list of one search-only bank. No edit, no delete, no save:
// the list exists for looking, and the only control is "Next" (which appends, never
// replaces). Identity is the caller's business: `memory` is filtered by `user`,
// `assistant-notes` by `assistant`, and a missing id simply shows the empty line.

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

export function BankRows({ t, bank, user = '', assistant = '' }) {
  const translate = typeof t === 'function' ? t : (key) => key;
  const [rows, setRows] = useState([]);
  const [after, setAfter] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const identity = bank === 'memory' ? String(user ?? '') : String(assistant ?? '');

  const load = (nextAfter, append) => {
    if (identity === '') {
      // No pair chosen: show the explanatory line, never an error or a request.
      setRows([]);
      setAfter(null);
      setHasMore(false);
      setLoaded(true);
      return Promise.resolve();
    }
    setBusy(true);
    setError(null);
    return getBankRows({ bank, after: nextAfter, user: bank === 'memory' ? identity : '', assistant: bank === 'assistant-notes' ? identity : '' })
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
  }, [identity]);

  const empty = bank === 'memory' ? translate('bank.memoryEmpty') : translate('bank.notesEmpty');

  return h(
    'section',
    { className: 'da-bank' },
    error === null ? null : h('p', { className: 'da-error' }, error),
    loaded && rows.length === 0 ? h('p', { className: 'da-hint' }, empty) : null,
    ...rows.map((row) =>
      h(
        'div',
        { className: 'da-bank-row', title: row.text },
        h(
          'div',
          { className: 'da-bank-row__meta' },
          h('span', { className: 'da-bank-row__time' }, localTime(row.createdAt)),
          row.ttlClass ? h('span', { className: 'da-bank-row__ttl' }, row.ttlClass) : null
        ),
        h('div', { className: 'da-bank-row__body' }, row.text)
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
