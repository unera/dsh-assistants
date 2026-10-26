// The two pickers in the composer row.
//
// The slot is session-scoped: the host passes `sessionId` in as a prop, so the
// choices written here belong to this conversation and nothing else. On a session
// the host has not registered yet the control renders disabled instead of
// pretending to work — a picker that saves nowhere is worse than no picker.

import { createElement as h, useEffect, useState } from 'react';
import { personaLabel, pickerMode, pickerValue, PICKER_NONE, sessionChoice } from './format.js';
import { getResolve, getSessionInfo, setSession } from './api.js';
import { pickState, usePluginState } from './hooks.js';

function HeroPicker({ t, kind, current, options, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const currentLabel = options.find((option) => option.value === current)?.label ?? (t ? t('composer.none') : 'нет');
  const choose = (value) => {
    setOpen(false);
    onChange(value);
  };
  return h(
    'div',
    { className: 'da-hero-picker', 'data-picker-kind': kind },
    h(
      'button',
      {
        type: 'button',
        className: 'da-hero-picker__button',
        disabled,
        'aria-haspopup': 'menu',
        'aria-expanded': open ? 'true' : 'false',
        onClick: () => setOpen((value) => !value)
      },
      h('span', { className: 'da-hero-picker__label' }, currentLabel),
      h('span', { className: 'da-hero-picker__chevron', 'aria-hidden': 'true' }, '⌄')
    ),
    open
      ? h(
          'div',
          { className: 'da-hero-picker__menu', role: 'menu' },
          options.map((option) =>
            h(
              'button',
              {
                key: option.value || '__none',
                type: 'button',
                className: 'da-hero-picker__option',
                role: 'menuitemradio',
                'aria-checked': option.value === current ? 'true' : 'false',
                onClick: () => choose(option.value)
              },
              option.label
            )
          )
        )
      : null
  );
}

export function AssistantsPicker(props) {
  const { t } = props ?? {};
  const hostSession = props?.session ?? null;
  const hostInput = props?.input ?? null;
  const sessionId =
    typeof props?.sessionId === 'string'
      ? props.sessionId
      : typeof hostSession?.sessionId === 'string'
        ? hostSession.sessionId
        : '';
  const { state, reload } = usePluginState(0);
  const data = pickState(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Before the first message the pair can still be chosen; afterwards it is a label.
  const [started, setStarted] = useState({ hasMessages: false, unknown: true });
  // What the rules would pick for this session: the pickers open pre-filled instead of
  // asking a person to choose again what the host already decided.
  const [preset, setPreset] = useState({ assistant: null, user: null, source: null });

  // The session's own choice wins; until one is made we show what the rules
  // resolved to, which is what the first message will actually use.
  const manual = sessionId === '' ? null : data.sessions[sessionId] ?? null;
  const assistantId = sessionChoice(manual, 'assistant', preset.assistant ?? data.defaults.assistant);
  const userId = sessionChoice(manual, 'user', preset.user ?? data.defaults.user);

  useEffect(() => {
    if (state === null) reload();
  }, [state, reload]);

  useEffect(() => {
    let alive = true;
    getResolve({ session: sessionId, transport: 'web' })
      .then(async (answer) => {
        if (!alive || answer === null) return;
        setPreset({ assistant: answer.assistant ?? null, user: answer.user ?? null, source: answer.source ?? null });
        // An unbound session takes its pair from the rules, once: never from "the first
        // entry in the list", which is how a session ended up as Ада × Мариш.
        if (answer.bound === false && answer.assistant !== null && answer.user !== null) {
          await setSession(sessionId, { assistant: answer.assistant, user: answer.user, source: 'rules' });
          await reload();
        }
      })
      .catch(() => {
        // No preview of the choice: the pickers stay empty, as they were.
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  useEffect(() => {
    if (sessionId === '') return undefined;
    let alive = true;
    getSessionInfo(sessionId)
      .then((answer) => {
        if (alive && answer !== null) setStarted({ hasMessages: answer.hasMessages === true, unknown: answer.unknown === true });
      })
      .catch(() => {
        // Unknown is fine: an empty session keeps its pickers editable.
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const promptAttempted = hostSession?.promptAttempted === true || hostSession?.awaitingFirstTurn === true;
  const inputLocked = hostInput?.phase === 'claimed' || hostInput?.phase === 'submitting';
  const mode = pickerMode({ ...started, promptAttempted, unknown: started.unknown && !inputLocked });
  const chosenAssistant = data.assistants.find((entry) => entry.id === assistantId) ?? null;
  const chosenUser = data.users.find((entry) => entry.id === userId) ?? null;

  const apply = async (patch) => {
    if (sessionId === '') return;
    setBusy(true);
    setError(null);
    try {
      // Choosing "<нет>" records the decision explicitly; the host then keeps the
      // section empty instead of letting a rule fill the gap.
      const none = patch.assistant === null && patch.user === null;
      await setSession(sessionId, { ...patch, source: 'picker', ...(none ? { none: true } : {}) });
      await reload();
    } catch (failure) {
      setError(failure?.message ?? String(failure));
    } finally {
      setBusy(false);
    }
  };

  // Current choice first, the rest alphabetically: "Кеша, Ада" reads better than the
  // order the personas happen to have in the store.
  const ordered = (list, current) =>
    [...list].sort((left, right) => {
      if (left.id === current) return -1;
      if (right.id === current) return 1;
      return String(left.name ?? left.id).localeCompare(String(right.name ?? right.id), 'ru');
    });

  const optionsFor = (kind, list, current) => [
    h('option', { key: PICKER_NONE[kind], value: PICKER_NONE[kind] }, t ? t('composer.none') : 'нет'),
    ...ordered(list, current).map((entry) =>
      h('option', { key: entry.id, value: entry.id }, personaLabel(entry) || entry.id)
    )
  ];

  const assistantOptions = optionsFor('assistant', data.assistants, assistantId).map((option) => ({
    value: option.props.value,
    label: option.props.children
  }));
  const userOptions = optionsFor('user', data.users, userId).map((option) => ({
    value: option.props.value,
    label: option.props.children
  }));

  return h(
    'div',
    { className: 'da-composer', title: t ? t('composer.hint') : '' },
    mode === 'read'
      ? h('span', { className: 'da-composer__static' }, personaLabel(chosenAssistant) || (t ? t('composer.none') : 'нет'))
      : h(HeroPicker, {
          t,
          kind: 'assistant',
          current: assistantId,
          options: assistantOptions,
          disabled: busy || sessionId === '',
          onChange: (value) => apply({ assistant: pickerValue(value, 'assistant') })
        }),
    mode === 'read'
      ? h('span', { className: 'da-composer__static' }, personaLabel(chosenUser) || (t ? t('composer.none') : 'нет'))
      : h(HeroPicker, {
          t,
          kind: 'user',
          current: userId,
          options: userOptions,
          disabled: busy || sessionId === '',
          onChange: (value) => apply({ user: pickerValue(value, 'user') })
        }),
    error === null ? null : h('span', { className: 'da-composer__error' }, error)
  );
}
