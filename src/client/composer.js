// The two pickers in the composer row.
//
// The slot is session-scoped: the host passes `sessionId` in as a prop, so the
// choices written here belong to this conversation and nothing else. On a session
// the host has not registered yet the control renders disabled instead of
// pretending to work — a picker that saves nowhere is worse than no picker.

import { createElement as h, useEffect, useState } from 'react';
import { personaLabel } from './format.js';
import { setSession } from './api.js';
import { pickState, usePluginState } from './hooks.js';

export function AssistantsPicker(props) {
  const { t } = props ?? {};
  const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : '';
  const { state, reload } = usePluginState(0);
  const data = pickState(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // The session's own choice wins; until one is made we show what the rules
  // resolved to, which is what the first message will actually use.
  const manual = sessionId === '' ? null : data.sessions[sessionId] ?? null;
  const assistantId = manual?.assistant ?? data.defaults.assistant ?? '';
  const userId = manual?.user ?? data.defaults.user ?? '';

  useEffect(() => {
    if (state === null) reload();
  }, [state, reload]);

  const apply = async (patch) => {
    if (sessionId === '') return;
    setBusy(true);
    setError(null);
    try {
      await setSession(sessionId, patch);
      await reload();
    } catch (failure) {
      setError(failure?.message ?? String(failure));
    } finally {
      setBusy(false);
    }
  };

  const optionsFor = (list) => [
    h('option', { key: '__none', value: '' }, t ? t('common.none') : '—'),
    ...list.map((entry) => h('option', { key: entry.id, value: entry.id }, personaLabel(entry) || entry.id))
  ];

  return h(
    'div',
    { className: 'da-composer', title: t ? t('composer.hint') : '' },
    h(
      'label',
      { className: 'da-composer__label' },
      h('span', null, t ? t('composer.assistant') : 'Assistant'),
      h(
        'select',
        {
          className: 'da-composer__select',
          value: assistantId,
          disabled: busy || sessionId === '',
          onChange: (event) => apply({ assistant: event.target.value })
        },
        optionsFor(data.assistants)
      )
    ),
    h(
      'label',
      { className: 'da-composer__label' },
      h('span', null, t ? t('composer.user') : 'User'),
      h(
        'select',
        {
          className: 'da-composer__select',
          value: userId,
          disabled: busy || sessionId === '',
          onChange: (event) => apply({ user: event.target.value })
        },
        optionsFor(data.users)
      )
    ),
    error === null ? null : h('span', { className: 'da-composer__error' }, error)
  );
}
