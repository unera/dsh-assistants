// The admin page: five screens over one store.
//
// Nothing here is clever. Each screen edits a local copy, Save posts only the slice
// that screen owns, and validation errors come back from the pure helpers in
// `format.js` so what the form refuses and what the host refuses cannot drift.

import { createElement as h, useMemo, useState } from 'react';
import {
  CONDITION_FIELDS,
  PERMISSIONS,
  TRANSPORTS,
  buildSavePayload,
  moveItem,
  newPersonaId,
  parseChatLink,
  removeItem,
  validateRuleDraft
} from './format.js';
import { save } from './api.js';
import { pickState, usePluginState } from './hooks.js';

const field = (label, control) => h('label', { className: 'da-field' }, h('span', null, label), control);

const input = (props) => h('input', { className: 'da-input', ...props });
const area = (props) => h('textarea', { className: 'da-area', rows: 4, ...props });

function Tabs({ tabs, active, onPick }) {
  return h(
    'div',
    { className: 'da-tabs' },
    ...tabs.map((tab) =>
      h(
        'button',
        {
          key: tab.id,
          type: 'button',
          className: `da-tab${tab.id === active ? ' da-tab--active' : ''}`,
          onClick: () => onPick(tab.id)
        },
        tab.label
      )
    )
  );
}

function Toolbar({ t, onSave, status }) {
  return h(
    'div',
    { className: 'da-toolbar' },
    h('button', { type: 'button', className: 'da-button', onClick: onSave }, t('common.save')),
    status === null ? null : h('span', { className: `da-status da-status--${status.kind}` }, status.text)
  );
}

export function AssistantsPage(props) {
  const { t } = props ?? {};
  const translate = typeof t === 'function' ? t : (key) => key;
  const { state, error, loading, reload } = usePluginState(0);
  const data = pickState(state);
  const [tab, setTab] = useState('assistants');
  const [assistants, setAssistants] = useState(null);
  const [users, setUsers] = useState(null);
  const [rules, setRules] = useState(null);
  const [status, setStatus] = useState(null);

  const assistantsView = assistants ?? data.assistants;
  const usersView = users ?? data.users;
  const rulesView = rules ?? data.rules;

  const personaById = useMemo(() => {
    const map = new Map();
    for (const entry of [...data.assistants, ...data.users]) map.set(entry.id, entry);
    return map;
  }, [data.assistants, data.users]);

  const submit = async (payload) => {
    setStatus({ kind: 'busy', text: translate('common.saving') });
    try {
      const answer = await save(payload);
      const problems = Array.isArray(answer?.problems) ? answer.problems : [];
      setStatus(
        problems.length === 0
          ? { kind: 'ok', text: translate('common.saved') }
          : { kind: 'warn', text: problems.slice(0, 3).join('; ') }
      );
      await reload();
    } catch (failure) {
      setStatus({ kind: 'error', text: failure?.message ?? String(failure) });
    }
  };

  if (loading && state === null) return h('div', { className: 'da-page' }, translate('common.loading'));
  if (error !== null && state === null) {
    return h('div', { className: 'da-page da-page--error' }, `${translate('common.error')}: ${error}`);
  }

  const tabs = [
    { id: 'assistants', label: translate('tabs.assistants') },
    { id: 'users', label: translate('tabs.users') },
    { id: 'rulesAssistants', label: translate('tabs.rulesAssistants') },
    { id: 'rulesUsers', label: translate('tabs.rulesUsers') },
    { id: 'sessions', label: translate('tabs.sessions') }
  ];

  const body = (() => {
    if (tab === 'assistants') {
      return h(
        'section',
        { className: 'da-section' },
        ...assistantsView.map((entry, index) =>
          h(
            'article',
            { key: entry.id, className: 'da-card' },
            h(
              'header',
              { className: 'da-card__head' },
              h('strong', null, entry.name || entry.id),
              h('code', null, entry.id),
              h(
                'button',
                {
                  type: 'button',
                  className: 'da-button da-button--ghost',
                  onClick: () => setAssistants(removeItem(assistantsView, index))
                },
                translate('common.remove')
              )
            ),
            field(translate('assistant.name'), input({
              value: entry.name ?? '',
              onChange: (event) =>
                setAssistants(assistantsView.map((item, at) => (at === index ? { ...item, name: event.target.value } : item)))
            })),
            field(translate('assistant.icon'), input({
              value: entry.icon ?? '',
              onChange: (event) =>
                setAssistants(assistantsView.map((item, at) => (at === index ? { ...item, icon: event.target.value } : item)))
            })),
            field(translate('assistant.prompt'), area({
              value: entry.prompt ?? '',
              onChange: (event) =>
                setAssistants(assistantsView.map((item, at) => (at === index ? { ...item, prompt: event.target.value } : item)))
            })),
            field(translate('assistant.notes'), area({
              value: entry.notes ?? '',
              onChange: (event) =>
                setAssistants(assistantsView.map((item, at) => (at === index ? { ...item, notes: event.target.value } : item)))
            }))
          )
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'da-button',
            onClick: () =>
              setAssistants([
                ...assistantsView,
                {
                  id: newPersonaId('a', assistantsView.map((item) => item.id)),
                  name: translate('assistant.new'),
                  icon: '',
                  prompt: '',
                  notes: ''
                }
              ])
          },
          translate('common.add')
        ),
        h(Toolbar, {
          t: translate,
          status,
          onSave: () => submit(buildSavePayload({ assistants: assistantsView }))
        })
      );
    }

    if (tab === 'users') {
      return h(
        'section',
        { className: 'da-section' },
        ...usersView.map((entry, index) =>
          h(
            'article',
            { key: entry.id, className: 'da-card' },
            h(
              'header',
              { className: 'da-card__head' },
              h('strong', null, entry.name || entry.id),
              h('code', null, entry.id),
              h(
                'button',
                {
                  type: 'button',
                  className: 'da-button da-button--ghost',
                  onClick: () => setUsers(removeItem(usersView, index))
                },
                translate('common.remove')
              )
            ),
            field(translate('user.name'), input({
              value: entry.name ?? '',
              onChange: (event) =>
                setUsers(usersView.map((item, at) => (at === index ? { ...item, name: event.target.value } : item)))
            })),
            field(translate('user.prompt'), area({
              value: entry.prompt ?? '',
              onChange: (event) =>
                setUsers(usersView.map((item, at) => (at === index ? { ...item, prompt: event.target.value } : item)))
            })),
            field(translate('user.facts'), area({
              value: entry.facts ?? '',
              onChange: (event) =>
                setUsers(usersView.map((item, at) => (at === index ? { ...item, facts: event.target.value } : item)))
            })),
            field(
              translate('user.permission'),
              h(
                'select',
                {
                  className: 'da-input',
                  value: entry.permission ?? '',
                  onChange: (event) =>
                    setUsers(
                      usersView.map((item, at) =>
                        at === index ? { ...item, permission: event.target.value || null } : item
                      )
                    )
                },
                h('option', { value: '' }, translate('common.none')),
                ...PERMISSIONS.map((mode) => h('option', { key: mode, value: mode }, mode))
              )
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'da-button',
            onClick: () =>
              setUsers([
                ...usersView,
                {
                  id: newPersonaId('u', usersView.map((item) => item.id)),
                  name: translate('user.new'),
                  prompt: '',
                  facts: '',
                  permission: null
                }
              ])
          },
          translate('common.add')
        ),
        h(Toolbar, { t: translate, status, onSave: () => submit(buildSavePayload({ users: usersView })) })
      );
    }

    if (tab === 'rulesAssistants' || tab === 'rulesUsers') {
      const axis = tab === 'rulesAssistants' ? 'assistants' : 'users';
      const list = rulesView[axis];
      const personas = axis === 'assistants' ? assistantsView : usersView;
      const setList = (next) => setRules({ ...rulesView, [axis]: next });
      return h(
        'section',
        { className: 'da-section' },
        h('p', { className: 'da-hint' }, translate('rule.defaultHint')),
        ...list.map((rule, index) =>
          h(RuleRow, {
            key: `${axis}-${index}`,
            t: translate,
            rule,
            personas,
            index,
            count: list.length,
            onChange: (next) => setList(list.map((item, at) => (at === index ? next : item))),
            onMove: (to) => setList(moveItem(list, index, to)),
            onRemove: () => setList(removeItem(list, index))
          })
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'da-button',
            onClick: () => setList([...list, { assign: personas[0]?.id ?? '' }])
          },
          translate('rule.add')
        ),
        h(Toolbar, {
          t: translate,
          status,
          onSave: () => submit(buildSavePayload({ rules: { [axis]: list } }))
        })
      );
    }

    const sessions = Object.entries(data.sessions);
    return h(
      'section',
      { className: 'da-section' },
      sessions.length === 0
        ? h('p', { className: 'da-hint' }, translate('common.empty'))
        : h(
            'table',
            { className: 'da-table' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', null, translate('session.id')),
                h('th', null, translate('session.assistant')),
                h('th', null, translate('session.user'))
              )
            ),
            h(
              'tbody',
              null,
              ...sessions.map(([sessionId, value]) =>
                h(
                  'tr',
                  { key: sessionId },
                  h('td', null, h('code', null, sessionId)),
                  h('td', null, personaLabelOf(personaById, value.assistant)),
                  h('td', null, personaLabelOf(personaById, value.user))
                )
              )
            )
          )
    );
  })();

  return h(
    'div',
    { className: 'da-page' },
    h('h1', { className: 'da-title' }, translate('nav.title')),
    h(Tabs, { tabs, active: tab, onPick: setTab }),
    body
  );
}

function personaLabelOf(map, id) {
  if (typeof id !== 'string' || id === '') return '—';
  const entry = map.get(id);
  if (entry === undefined) return id;
  return entry.icon ? `${entry.icon} ${entry.name || entry.id}` : entry.name || entry.id;
}

function RuleRow({ t, rule, personas, index, count, onChange, onMove, onRemove }) {
  const [draft, setDraft] = useState(() => ruleToDraft(rule));
  const [link, setLink] = useState('');
  const validation = validateRuleDraft(draft);

  const commit = (nextDraft) => {
    setDraft(nextDraft);
    const result = validateRuleDraft(nextDraft);
    if (result.ok) onChange(result.rule);
  };

  return h(
    'article',
    { className: 'da-card da-card--rule' },
    h(
      'header',
      { className: 'da-card__head' },
      h('strong', null, `#${index + 1}`),
      h(
        'span',
        { className: 'da-card__actions' },
        h('button', { type: 'button', className: 'da-button da-button--ghost', disabled: index === 0, onClick: () => onMove(index - 1) }, '↑'),
        h(
          'button',
          { type: 'button', className: 'da-button da-button--ghost', disabled: index === count - 1, onClick: () => onMove(index + 1) },
          '↓'
        ),
        h('button', { type: 'button', className: 'da-button da-button--ghost', onClick: onRemove }, t('common.remove'))
      )
    ),
    h(
      'div',
      { className: 'da-grid' },
      field(
        t('rule.transport'),
        h(
          'select',
          {
            className: 'da-input',
            value: draft.transport ?? '',
            onChange: (event) => commit({ ...draft, transport: event.target.value })
          },
          h('option', { value: '' }, t('common.none')),
          ...TRANSPORTS.map((value) => h('option', { key: value, value }, value))
        )
      ),
      ...CONDITION_FIELDS.filter((key) => key !== 'transport').map((key) =>
        field(
          t(conditionLabel(key)),
          input({
            value: draft[key] ?? '',
            onChange: (event) => commit({ ...draft, [key]: event.target.value })
          })
        )
      ),
      field(
        t('rule.assign'),
        h(
          'select',
          {
            className: 'da-input',
            value: draft.assign ?? '',
            onChange: (event) => commit({ ...draft, assign: event.target.value })
          },
          h('option', { value: '' }, t('common.none')),
          ...personas.map((entry) => h('option', { key: entry.id, value: entry.id }, `${entry.icon ?? ''} ${entry.name || entry.id}`.trim()))
        )
      )
    ),
    h(
      'div',
      { className: 'da-link' },
      field(t('link.title'), input({ value: link, placeholder: 'https://t.me/c/…', onChange: (event) => setLink(event.target.value) })),
      h(
        'button',
        {
          type: 'button',
          className: 'da-button da-button--ghost',
          onClick: () => {
            const parsed = parseChatLink(link);
            if (!parsed.ok) {
              setDraft({ ...draft, __linkError: parsed.reason });
              return;
            }
            commit({ ...draft, chat_id: parsed.chatId, __linkError: null });
          }
        },
        t('link.apply')
      ),
      draft.__linkError ? h('span', { className: 'da-error' }, t(draft.__linkError)) : null
    ),
    validation.ok ? null : h('p', { className: 'da-error' }, ...validation.errors.map((key) => t(key)).join(' '))
  );
}

function conditionLabel(key) {
  if (key === 'bot_id') return 'rule.bot';
  if (key === 'group_id') return 'rule.group';
  if (key === 'chat_id') return 'rule.chat';
  if (key === 'sender_id') return 'rule.sender';
  return 'rule.regexp';
}

function ruleToDraft(rule) {
  const draft = { assign: rule?.assign ?? '' };
  for (const key of CONDITION_FIELDS) {
    const value = rule?.[key];
    if (value === undefined || value === null) continue;
    draft[key] = typeof value === 'string' ? value : value.source ?? String(value);
  }
  return draft;
}
