// The admin page: five screens over one store.
//
// Assistants and virtual users share one screen shape — a list with the six buttons
// on top, the form of the selected entry below — because they differ only in which
// fields they carry. Rules are lists.
//
// Nothing here talks to the host directly: every save goes through `submit`, which
// sends just the slice this screen owns.

import { createElement as h, useMemo, useRef, useState } from 'react';
import {
  CONDITION_FIELDS,
  PERMISSIONS,
  TELEGRAM,
  TRANSPORTS,
  buildSavePayload,
  duplicatePersona,
  exportPayload,
  moveItem,
  newPersonaId,
  parseChatLink,
  parseImport,
  removeItem,
  restoreFromTemplate,
  showsMessageLink,
  validateRuleDraft
} from './format.js';
import { save } from './api.js';
import { pickState, usePluginState } from './hooks.js';

const field = (label, control) => h('label', { className: 'da-field' }, h('span', null, label), control);
const input = (props) => h('input', { className: 'da-input', ...props });
const area = (props) => h('textarea', { className: 'da-area', rows: 4, ...props });
const iconButton = (glyph, title, onClick, extra = {}) =>
  h(
    'button',
    { type: 'button', className: 'da-button da-button--icon', title, 'aria-label': title, onClick, ...extra },
    glyph
  );

/** The import/export glyph, the same drawing dsh-agent-profiles uses. */
function PageArrow({ direction = 'in' }) {
  const out = direction === 'out';
  return h(
    'svg',
    {
      className: 'da-glyph',
      viewBox: '0 0 16 16',
      width: 14,
      height: 14,
      focusable: 'false',
      'aria-hidden': 'true'
    },
    h('path', {
      d: 'M4 2.4 H8.9 L11.6 5.1 V11.9 A1.3 1.3 0 0 1 10.3 13.2 H4 A1.3 1.3 0 0 1 2.7 11.9 V3.7 A1.3 1.3 0 0 1 4 2.4 Z',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.1',
      'stroke-linejoin': 'round'
    }),
    h('path', {
      d: out
        ? 'M7.4 7.9 L12.6 2.7 M12.6 2.7 L12.6 5.6 M12.6 2.7 L9.7 2.7'
        : 'M12.6 2.7 L7.4 7.9 M7.4 7.9 L7.4 5 M7.4 7.9 L10.3 7.9',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.3',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );
}

/** Download a JSON file from the browser; no host round trip. */
function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Read a picked file as text. */
function readAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('cannot read the file'));
    reader.readAsText(file);
  });
}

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

/**
 * List-and-form screen used by both assistants and virtual users.
 *
 * @param {object} props `{t, list, template, onChange, onExport, onImport}`
 */
function PersonaScreen(props) {
  const { t, list, template, onChange, onExport, onImport, isUserScreen = false, title = '' } = props;
  const [selected, setSelected] = useState(0);
  const fileInput = useRef(null);
  const current = list[selected] ?? null;

  const patch = (fields) => {
    onChange(list.map((entry, at) => (at === selected ? { ...entry, ...fields } : entry)));
  };

  const add = () => {
    const base = template ?? {};
    const next = {
      id: newPersonaId(base.idPrefix ?? 'p', list.map((entry) => entry.id)),
      name: base.name ?? '',
      prompt: base.prompt ?? ''
    };
    if (base.icon !== undefined) next.icon = base.icon;
    if (base.facts !== undefined) next.facts = base.facts;
    if (base.permission !== undefined) next.permission = base.permission;
    onChange([...list, next]);
    setSelected(list.length);
  };

  const duplicate = () => {
    if (current === null) return;
    onChange([...list, duplicatePersona(current, list.map((entry) => entry.id), t('common.copySuffix'))]);
    setSelected(list.length);
  };

  const remove = () => {
    if (current === null) return;
    const next = removeItem(list, selected);
    onChange(next);
    setSelected(Math.max(0, Math.min(selected, Math.max(0, next.length - 1))));
  };

  const restore = () => {
    if (current === null || template === null || template === undefined) return;
    const confirmed =
      typeof globalThis.confirm === 'function' ? globalThis.confirm(t('common.confirmRestore')) : true;
    if (!confirmed) return;
    onChange(list.map((entry, at) => (at === selected ? restoreFromTemplate(entry, template) : entry)));
  };

  const move = (delta) => {
    if (current === null) return;
    const to = selected + delta;
    if (to < 0 || to >= list.length) return;
    onChange(moveItem(list, selected, to));
    setSelected(to);
  };

  return h(
    'section',
    { className: 'da-section' },
    h(
      'div',
      { className: 'da-columns' },
      // Left: the four verbs that act on the set.
      h(
        'div',
        { className: 'da-col da-col--tools' },
        iconButton('+', t('common.add'), add),
        iconButton('⧉', t('common.duplicate'), duplicate, { disabled: current === null }),
        iconButton('✕', t('common.remove'), remove, { disabled: current === null }),
        iconButton('↺', t('common.restore'), restore, { disabled: current === null })
      ),
      // Middle: the heading glued to its list, no gap between them.
      h(
        'div',
        { className: 'da-col da-col--main' },
        h('h2', { className: 'da-list__title' }, title),
        h(
          'div',
          { className: 'da-list' },
          list.length === 0
            ? h('span', { className: 'da-hint da-list__empty' }, t('common.empty'))
            : list.map((entry, index) =>
                h(
                  'button',
                  {
                    key: entry.id,
                    type: 'button',
                    className: `da-item${index === selected ? ' da-item--active' : ''}`,
                    onClick: () => setSelected(index),
                    title: entry.id
                  },
                  h('span', { className: 'da-item__icon' }, entry.icon ?? ''),
                  h('span', { className: 'da-item__name' }, entry.name || entry.id)
                )
              )
        )
      ),
      // Right: order and the two file operations.
      h(
        'div',
        { className: 'da-col da-col--tools' },
        iconButton('↑', t('common.up'), () => move(-1), { disabled: current === null || selected === 0 }),
        iconButton('↓', t('common.down'), () => move(1), {
          disabled: current === null || selected === list.length - 1
        }),
        iconButton(h(PageArrow, { direction: 'in' }), t('common.import'), () => fileInput.current?.click()),
        iconButton(h(PageArrow, { direction: 'out' }), t('common.export'), onExport),
        h('input', {
          ref: fileInput,
          type: 'file',
          accept: 'application/json,.json',
          style: { display: 'none' },
          onChange: async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file === undefined) return;
            try {
              await onImport(await readAsText(file));
            } catch (failure) {
              await onImport(`{"broken": "${failure?.message ?? failure}"}`);
            }
          }
        })
      )
    ),
    current === null
      ? h('p', { className: 'da-hint' }, t('common.empty'))
      : h(
          'article',
          { className: 'da-card' },
          h(
            'div',
            { className: 'da-grid' },
            field(t('persona.name'), input({ value: current.name ?? '', onChange: (e) => patch({ name: e.target.value }) })),
            // Virtual users have no icon: they are not characters, only people.
            isUserScreen
              ? null
              : field(t('persona.icon'), input({ value: current.icon ?? '', onChange: (e) => patch({ icon: e.target.value }) }))
          ),
          field(
            t(isUserScreen ? 'persona.infoUser' : 'persona.infoAssistant'),
            area({ value: current.prompt ?? '', onChange: (e) => patch({ prompt: e.target.value }) })
          ),
          current.facts !== undefined
            ? field(t('persona.facts'), area({ value: current.facts ?? '', onChange: (e) => patch({ facts: e.target.value }) }))
            : null,
          current.permission !== undefined
            ? field(
                t('persona.permission'),
                h(
                  'select',
                  {
                    className: 'da-input',
                    value: current.permission ?? '',
                    onChange: (e) => patch({ permission: e.target.value || null })
                  },
                  h('option', { value: '' }, t('common.none')),
                  ...PERMISSIONS.map((mode) => h('option', { key: mode, value: mode }, mode))
                )
              )
            : null
        )
  );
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

  const conditionField = (key) =>
    field(
      t(conditionLabel(key)),
      input({ value: draft[key] ?? '', onChange: (event) => commit({ ...draft, [key]: event.target.value }) })
    );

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
          ...TRANSPORTS.map((value) => h('option', { key: value, value }, t('transport.telegram')))
        )
      ),
      conditionField('bot_id'),
      conditionField('group_id'),
      conditionField('chat_id'),
      // The topic comes from a message link, so its field only exists where a link does.
      showsMessageLink(draft.transport) ? conditionField('thread_id') : null,
      conditionField('sender_id'),
      field(
        t('rule.assign'),
        h(
          'select',
          { className: 'da-input', value: draft.assign ?? '', onChange: (event) => commit({ ...draft, assign: event.target.value }) },
          h('option', { value: '' }, t('common.none')),
          ...personas.map((entry) =>
            h('option', { key: entry.id, value: entry.id }, `${entry.icon ?? ''} ${entry.name || entry.id}`.trim())
          )
        )
      )
    ),
    showsMessageLink(draft.transport)
      ? h(
          'div',
          { className: 'da-link' },
          field(
            t('link.title'),
            input({ value: link, placeholder: 'https://t.me/c/…', onChange: (event) => setLink(event.target.value) })
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'da-button',
              onClick: () => {
                const parsed = parseChatLink(link);
                if (!parsed.ok) {
                  setDraft({ ...draft, __linkError: parsed.reason });
                  return;
                }
                commit({ ...draft, chat_id: parsed.chatId, thread_id: parsed.threadId ?? '', __linkError: null });
              }
            },
            t('link.apply')
          ),
          h('span', { className: 'da-hint' }, t('link.hint')),
          draft.__linkError ? h('span', { className: 'da-error' }, t(draft.__linkError)) : null
        )
      : null,
    validation.ok ? null : h('p', { className: 'da-error' }, validation.errors.map((key) => t(key)).join(' '))
  );
}

function conditionLabel(key) {
  if (key === 'bot_id') return 'rule.bot';
  if (key === 'group_id') return 'rule.group';
  if (key === 'chat_id') return 'rule.chat';
  if (key === 'thread_id') return 'rule.thread';
  if (key === 'sender_id') return 'rule.sender';
  return 'rule.regexp';
}

function ruleToDraft(rule) {
  const draft = { assign: rule?.assign ?? '', transport: rule?.transport ?? (rule ? TELEGRAM : '') };
  // `regexp` has no field in the form but must survive a round trip through it.
  for (const key of [...CONDITION_FIELDS, 'regexp']) {
    const value = rule?.[key];
    if (value === undefined || value === null) continue;
    draft[key] = typeof value === 'string' ? value : String(value);
  }
  return draft;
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
  const template = state?.template ?? null;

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

  const importConfiguration = async (raw) => {
    const parsed = parseImport(raw);
    if (!parsed.ok) {
      setStatus({ kind: 'error', text: translate(parsed.reason) });
      return;
    }
    if (parsed.value.assistants !== undefined) setAssistants(parsed.value.assistants);
    if (parsed.value.users !== undefined) setUsers(parsed.value.users);
    if (parsed.value.rules !== undefined) setRules(parsed.value.rules);
    await submit(parsed.value);
  };

  if (loading && state === null) return h('div', { className: 'da-page' }, translate('common.loading'));
  if (error !== null && state === null) {
    return h('div', { className: 'da-page da-page--error' }, `${translate('common.error')}: ${error}`);
  }

  const tabs = [
    { id: 'assistants', label: translate('tabs.assistants') },
    { id: 'users', label: translate('tabs.users') },
    { id: 'rulesAssistants', label: translate('tabs.rulesAssistants') },
    { id: 'rulesUsers', label: translate('tabs.rulesUsers') }
  ];

  const body = (() => {
    if (tab === 'assistants' || tab === 'users') {
      const isAssistant = tab === 'assistants';
      const list = isAssistant ? assistantsView : usersView;
      return h(
        'section',
        { className: 'da-section' },
        h(PersonaScreen, {
          t: translate,
          title: translate(isAssistant ? 'tabs.assistants' : 'tabs.users'),
          list,
          isUserScreen: !isAssistant,
          template: {
            ...(template?.[isAssistant ? 'assistant' : 'user'] ?? {}),
            idPrefix: isAssistant ? 'a' : 'u'
          },
          onChange: isAssistant ? setAssistants : setUsers,
          onExport: () =>
            downloadJson('dsh-assistants.json', exportPayload({ ...data, assistants: assistantsView, users: usersView })),
          onImport: importConfiguration
        }),
        h(Toolbar, {
          t: translate,
          status,
          onSave: () => submit(buildSavePayload(isAssistant ? { assistants: list } : { users: list }))
        })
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
        h('button', { type: 'button', className: 'da-button', onClick: () => setList([...list, { assign: personas[0]?.id ?? '' }]) },
          translate('rule.add')),
        h(Toolbar, { t: translate, status, onSave: () => submit(buildSavePayload({ rules: { [axis]: list } })) })
      );
    }

    return h('p', { className: 'da-hint' }, translate('common.empty'));
  })();

  return h(
    'div',
    { className: 'da-page' },
    h('h1', { className: 'da-title' }, translate('nav.title')),
    h(Tabs, { tabs, active: tab, onPick: setTab }),
    body
  );
}
