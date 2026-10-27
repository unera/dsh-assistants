// The admin page: five screens over one store.
//
// Assistants and virtual users share one screen shape — a list with the six buttons
// on top, the form of the selected entry below — because they differ only in which
// fields they carry. Rules are lists.
//
// One save button for the whole page: it sends every collection at once (see
// `dirty.js`), so edits made on one tab are never lost by saving another.

import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aboutUserKey, forUserKey } from './memoryKeys.js';
import {
  CONDITION_FIELDS,
  PERMISSIONS,
  copyPromptText,

  buildSavePayload,
  duplicatePersona,
  exportPayload,
  moveItem,
  newPersonaId,
  parseChatLink,
  parseImport,
  editMemoryRow,
  innerPanel,
  memoryRows,
  removeMemoryRow,
  removeItem,
  restoreFromTemplate,
   randomIcon,
  withRuleKeys,
  showsMessageLink,
  botOptions,
  botsForState,
  transportOptions,
  validateRuleDraft,
  visibleConditions
} from './format.js';
import { getBots, getPreview, refreshSummary as refreshSummaryRequest, save } from './api.js';
import { EMPTY_DRAFT, changedTabs, effective, fullPayload } from './dirty.js';
import { revealOffset, scrollState, scrollStep } from './scroll.js';
import { pickState, usePluginState } from './hooks.js';
import { applyRolePreset, rolePresets } from './rolePresets.js';

const field = (label, control, extra = '') =>
  h('label', { className: `da-field${extra === '' ? '' : ` ${extra}`}` }, h('span', null, label), control);
const input = (props) => h('input', { className: 'da-input', ...props });
const area = (props) => h('textarea', { className: 'da-area', rows: 4, ...props });
const cleanAliases = (value) => [...new Set(String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean))].join(', ');
const uiLanguage = (t) => {
  const marker = t('tabs.assistants');
  if (marker === 'Ассистенты') return 'ru';
  if (marker === '助手') return 'zh';
  return 'en';
};
const iconButton = (glyph, title, onClick, extra = {}) =>
  h(
    'button',
    { type: 'button', className: 'da-button da-button--icon', title, 'aria-label': title, onClick, ...extra },
    glyph
  );

function RolePresetMenu({ t, presets, disabled, onSelect }) {
  const [open, setOpen] = useState(false);
  const choose = (key) => {
    setOpen(false);
    onSelect(key);
  };
  const title = t('persona.rolePreset');
  return h(
    'div',
    { className: 'da-role-preset-menu' },
    h(
      'button',
      {
        type: 'button',
        className: 'da-button da-button--icon da-button--square',
        title,
        'aria-label': title,
        'aria-haspopup': 'menu',
        'aria-expanded': open ? 'true' : 'false',
        disabled,
        onClick: () => setOpen((value) => !value)
      },
      '☷'
    ),
    open
      ? h(
          'div',
          { className: 'da-role-preset-menu__popup', role: 'menu' },
          presets.map((preset) =>
            h(
              'button',
              {
                key: preset.key,
                type: 'button',
                className: 'da-role-preset-menu__item',
                role: 'menuitem',
                onClick: () => choose(preset.key)
              },
              preset.role
            )
          )
        )
      : null
  );
}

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

/**
 * The tab strip, with scrolling arrows.
 *
 * Behaviour copied from `@xmanrui/dsh-im` (its `BotSettingsTabs`): the arrows exist
 * only while the content is wider than the bar, each is disabled at its own end, a
 * click scrolls three quarters of the strip, the selected tab is scrolled into view
 * and the state is re-measured on resize, on scroll and when the tab set changes.
 */
function Tabs({ tabs, active, onPick, label, leftLabel, rightLabel }) {
  const barRef = useRef(null);
  const stripRef = useRef(null);
  const listRef = useRef(null);
  const [scroll, setScroll] = useState({ overflow: false, left: false, right: false });

  const measure = useCallback(() => {
    const bar = barRef.current;
    const strip = stripRef.current;
    const list = listRef.current;
    if (bar === null || strip === null || list === null) return;
    const next = scrollState({
      scrollLeft: strip.scrollLeft,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      contentWidth: list.scrollWidth
    });
    setScroll((previous) =>
      previous.overflow === next.overflow && previous.left === next.left && previous.right === next.right ? previous : next
    );
  }, []);

  const reveal = useCallback((element) => {
    const strip = stripRef.current;
    if (strip === null || element === null || element === undefined) return;
    const stripBounds = strip.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    strip.scrollLeft = revealOffset(
      { left: stripBounds.left, right: stripBounds.right, scrollLeft: strip.scrollLeft },
      { left: bounds.left, right: bounds.right }
    );
  }, []);

  useEffect(() => {
    const strip = stripRef.current;
    if (strip === null) return undefined;
    const refresh = () => {
      reveal(strip.querySelector('[aria-selected="true"]'));
      measure();
    };
    refresh();
    const view = strip.ownerDocument?.defaultView ?? null;
    const observer = typeof view?.ResizeObserver === 'function' ? new view.ResizeObserver(refresh) : null;
    for (const node of [barRef.current, strip, listRef.current]) observer?.observe(node);
    view?.addEventListener('resize', refresh);
    return () => {
      observer?.disconnect();
      view?.removeEventListener('resize', refresh);
    };
  }, [tabs, active, scroll.overflow, measure, reveal]);

  const scrollTabs = (direction) => {
    const strip = stripRef.current;
    if (strip === null) return;
    strip.scrollLeft += direction * scrollStep(strip.clientWidth);
    measure();
  };

  const arrow = (direction, title, enabled) =>
    scroll.overflow
      ? h(
          'button',
          {
            type: 'button',
            className: 'da-tabs__scroll',
            'aria-label': title,
            title,
            disabled: !enabled,
            onClick: () => scrollTabs(direction)
          },
          h(
            'svg',
            { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
            h('path', {
              d: direction < 0 ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.5,
              strokeLinecap: 'round',
              strokeLinejoin: 'round'
            })
          )
        )
      : null;

  return h(
    'div',
    { ref: barRef, className: 'da-tabsbar' },
    arrow(-1, leftLabel, scroll.left),
    h(
      'div',
      { ref: stripRef, className: 'da-tabs', role: 'tablist', 'aria-label': label, onScroll: measure },
      h(
        'div',
        { ref: listRef, className: 'da-tabs__list', role: 'presentation' },
        ...tabs.map((tab) => {
          const on = tab.id === active;
          return h(
            'button',
            {
              key: tab.id,
              type: 'button',
              role: 'tab',
              id: `da-tab-${tab.id}`,
              'aria-selected': on ? 'true' : 'false',
              'aria-controls': on ? `da-panel-${tab.id}` : undefined,
              tabIndex: on ? 0 : -1,
              className: on ? 'da-tab da-tab-on' : 'da-tab',
              onClick: (event) => {
                onPick(tab.id);
                reveal(event?.currentTarget);
              }
            },
            tab.label,
            tab.marker === true ? h('span', { className: 'da-tab__dirty', 'aria-label': 'unsaved' }, '•') : null
          );
        })
      )
    ),
    arrow(1, rightLabel, scroll.right)
  );
}

/** One memory row: the text, four square buttons, and in-place editing. */
function MemoryRow({ t, row, index, count, editing, onStartEdit, onCancelEdit, onSaveText, onMove, onRemove }) {
  const [draft, setDraft] = useState(row?.text ?? '');
  return h(
    'div',
    { className: 'da-memrow' },
    h(
      'div',
      { className: 'da-memrow__order' },
      h('button', {
        type: 'button',
        className: 'da-button da-button--icon da-button--square',
        title: t('common.up'),
        'aria-label': t('common.up'),
        disabled: index === 0,
        onClick: () => onMove(index - 1)
      }, '↑'),
      h('button', {
        type: 'button',
        className: 'da-button da-button--icon da-button--square',
        title: t('common.down'),
        'aria-label': t('common.down'),
        disabled: index === count - 1,
        onClick: () => onMove(index + 1)
      }, '↓')
    ),
    h(
      'div',
      { className: 'da-memrow__body' },
      editing
        ? h(
            'div',
            { className: 'da-memrow__edit' },
            h('textarea', {
              className: 'da-area',
              rows: 5,
              value: draft,
              onChange: (event) => setDraft(event.target.value)
            }),
            h(
              'div',
              { className: 'da-memrow__actions' },
              h('button', { type: 'button', className: 'da-button', onClick: () => onSaveText(draft) }, t('common.save')),
              h('button', { type: 'button', className: 'da-button', onClick: onCancelEdit }, t('common.cancel'))
            )
          )
        : h('span', { className: 'da-memrow__text' }, row?.text ?? '')
    ),
    h(
      'div',
      { className: 'da-memrow__tools' },
      h('button', {
        type: 'button',
        className: 'da-button da-button--icon da-button--square',
        title: t('memory.edit'),
        'aria-label': t('memory.edit'),
        disabled: editing,
        // Editing another row cancels this one first: only one editor at a time.
        onClick: () => onStartEdit(index)
      }, '✎'),
      h('button', {
        type: 'button',
        className: 'da-button da-button--icon da-button--square',
        title: t('common.remove'),
        'aria-label': t('common.remove'),
        onClick: () => onRemove(index)
      }, '✕')
    )
  );
}

/** The memory tab: two columns of pair memory for the chosen user. */
function MemoryPanel({
  t,
  assistant,
  assistants = [],
  users,
  userId,
  onUserChange,
  assistantId = '',
  onAssistantChange = () => {},
  isUserScreen = false,
  memory,
  summaries = {},
  onChange,
  onSummaryChange,
  onRefreshSummary
}) {
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [activeKind, setActiveKind] = useState('forUser');
  // The textarea is uncontrolled on purpose: a controlled one over a draft that lives
  // in the page would re-render every keystroke of a 1200-character field.
  const summaryDraft = useRef('');

  const user = isUserScreen ? (users.find((entry) => entry.id === userId) ?? null) : null;
  const selectedAssistant = isUserScreen ? (assistants.find((entry) => entry.id === assistantId) ?? null) : assistant;
  const selectedUser = isUserScreen ? user : (users.find((entry) => entry.id === userId) ?? null);
  const aboutKey = selectedUser === null ? null : aboutUserKey(selectedAssistant?.id ?? '', selectedUser.id);
  const forKey = selectedUser === null ? null : forUserKey(selectedAssistant?.id ?? '', selectedUser.id);

  const rowsOf = (key) => (key === null ? [] : memoryRows(memory, key));

  const setRows = (key, rows) => {
    if (key === null) return;
    const next = { ...memory };
    if (rows.length === 0) delete next[key];
    else next[key] = rows;
    onChange(next);
  };

  const summaryOf = (kind) => {
    if (selectedUser === null) return null;
    const summaryKey = kind === 'au' ? `rau:${selectedAssistant?.id ?? ''}:${selectedUser.id}` : `rua:${selectedUser.id}:${selectedAssistant?.id ?? ''}`;
    return { key: summaryKey, entry: summaries?.[summaryKey] ?? null };
  };

  const refresh = async (kind) => {
    if (selectedUser === null) return;
    setBusy(kind);
    setNote(null);
    try {
      const answer = await onRefreshSummary({ kind, assistantId: selectedAssistant?.id ?? '', userId: selectedUser.id });
      if (answer?.ok === false) setNote(answer.error ?? 'llm-unavailable');
    } catch (failure) {
      setNote(failure?.message ?? String(failure));
    } finally {
      setBusy(null);
    }
  };

  const column = (kind, title, key, titleHint = null) => {
    const rows = rowsOf(key);
    const summary = summaryOf(kind);
    const summaryEditing = editing !== null && editing.kind === `${kind}-summary`;
    return h(
      'section',
      { className: 'da-memcol' },
      h('h3', { className: 'da-memcol__title', title: titleHint ?? undefined }, title),
      // The summary sits above the rule, with its own refresh glyph.
      h(
        'div',
        { className: 'da-summary' },
        summaryEditing
          ? h(
              'div',
              { className: 'da-memrow__edit' },
              h('textarea', {
                className: 'da-area',
                rows: 5,
                defaultValue: summary?.entry?.text ?? '',
                onChange: (event) => {
                  summaryDraft.current = event.target.value;
                }
              }),
              h(
                'div',
                { className: 'da-memrow__actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'da-button da-button--icon da-button--square',
                    title: t('common.save'),
                    'aria-label': t('common.save'),
                    onClick: () => {
                      onSummaryChange(summary.key, summaryDraft.current, rows.length);
                      setEditing(null);
                    }
                  },
                  '✓'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'da-button da-button--icon da-button--square',
                    title: t('common.cancel'),
                    'aria-label': t('common.cancel'),
                    onClick: () => setEditing(null)
                  },
                  '✕'
                )
              )
            )
          : h('span', { className: 'da-summary__text' }, summary?.entry?.text ?? t('memory.noSummary')),
        h(
          'div',
          { className: 'da-summary__tools' },
          h('button', {
            type: 'button',
            className: 'da-button da-button--icon da-button--square',
            title: t('memory.refresh'),
            'aria-label': t('memory.refresh'),
            disabled: busy !== null || selectedUser === null || selectedAssistant === null,
            onClick: () => refresh(kind)
          }, '🗘'),
          h('button', {
            type: 'button',
            className: 'da-button da-button--icon da-button--square',
            title: t('memory.edit'),
            'aria-label': t('memory.edit'),
            disabled: selectedUser === null,
            onClick: () => {
              summaryDraft.current = summary?.entry?.text ?? '';
              setEditing({ kind: `${kind}-summary`, index: 0 });
            }
          }, '✎')
        )
      ),
      note !== null && note !== '' ? h('p', { className: 'da-hint' }, note) : null,
      h('hr', { className: 'da-summary__rule' }),
      rows.length === 0
        ? h(
            'div',
            { className: 'da-memcol__empty' },
            h('p', { className: 'da-hint' }, t('memory.empty')),
            h('p', { className: 'da-hint' }, t('memory.emptyHint'))
          )
        : rows.map((row, index) =>
            h(MemoryRow, {
              key: row.id ?? `${kind}-${index}`,
              t,
              row,
              index,
              count: rows.length,
              editing: editing !== null && editing.kind === kind && editing.index === index,
              onStartEdit: (at) => setEditing({ kind, index: at }),
              onCancelEdit: () => setEditing(null),
              onSaveText: (text) => {
                setRows(key, editMemoryRow(rows, index, text));
                setEditing(null);
              },
              onMove: (to) => {
                setEditing(null);
                setRows(key, moveItem(rows, index, to));
              },
              onRemove: (at) => {
                setEditing(null);
                setRows(key, removeMemoryRow(rows, at));
              }
            })
          )
    );
  };

  return h(
    'div',
    { className: 'da-memory' },
    h(
      'div',
      { className: 'da-preview__selects' },
      field(
        t(isUserScreen ? 'preview.forAssistant' : 'preview.forUser'),
        h(
          'select',
          {
            className: 'da-input',
            value: isUserScreen ? assistantId : userId,
            onChange: (event) => (isUserScreen ? onAssistantChange(event.target.value) : onUserChange(event.target.value))
          },
          h('option', { key: '__none', value: '' }, t(isUserScreen ? 'preview.noAssistant' : 'preview.noUser')),
          ...(isUserScreen ? assistants : users).map((entry) => h('option', { key: entry.id, value: entry.id }, entry.name || entry.id))
        )
      )
    ),
    h(Tabs, {
      tabs: [
        { id: 'forUser', label: t('memory.forUser') },
        { id: 'aboutUser', label: t('memory.aboutUser') }
      ],
      active: activeKind,
      onPick: setActiveKind,
      label: t('tabs.memory'),
      leftLabel: t('tabs.scrollLeft'),
      rightLabel: t('tabs.scrollRight')
    }),
    h(
      'div',
      { className: 'da-memcols', role: 'tabpanel', id: `da-panel-${activeKind}` },
      activeKind === 'forUser'
        ? column('forUser', t('memory.forUser'), forKey, t('memory.forUserHint'))
        : column('aboutUser', t('memory.aboutUser'), aboutKey)
    )
  );
}

/** `всего 12345 · наша секция 5230 · персоны 1900 · память 3330 · инструкции 400`. */
function numbersLine(t, parts, full) {
  const pick = (kind) => (parts.find((part) => part.kind === kind)?.length ?? 0);
  const persona = pick('assistant') + pick('user');
  const memory = pick('aboutUser') + pick('forUser');
  const instructions = pick('memoryRules');
  const gathered = parts.reduce((sum, part) => sum + part.length, 0);
  const numbers = [
    `${t('preview.total')} ${full?.available === true ? full.total : gathered}`,
    `${t('preview.ours')} ${full?.ours?.length ?? gathered}`,
    `${t('preview.persona')} ${persona}`,
    `${t('preview.memory')} ${memory}`,
    `${t('preview.instructions')} ${instructions}`
  ];
  if (full?.available === true && typeof full.total === 'number') {
    numbers[0] = `${t('preview.total')} ${full.total}`;
  }
  return numbers.join(' · ');
}

/** The second inner tab of an assistant: what the model would actually see. */
function PromptPreview({ t, assistant, assistants = [], users, userId = '', onUserChange = () => {}, assistantId = '', onAssistantChange = () => {}, isUserScreen = false }) {
  const [text, setText] = useState('');
  const [full, setFull] = useState(null);
  const [parts, setParts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if ((assistant?.id === undefined && !isUserScreen) || (assistant?.id === undefined && userId === '')) return undefined;
    let alive = true;
    setBusy(true);
    getPreview({ assistant: assistant?.id ?? '', user: userId })
      .then((answer) => {
        if (!alive) return;
        setText(copyPromptText(answer?.text));
        setParts(Array.isArray(answer?.parts) ? answer.parts : []);
        // `full` is the host's whole system prompt; `null` means it could not be built.
        setFull(answer?.full ?? null);
        setError(null);
      })
      .catch((failure) => {
        if (alive) setError(failure?.message ?? String(failure));
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [assistant?.id, userId, isUserScreen]);

  const optionsFor = (list, noneLabel) => [
    h('option', { key: '__none', value: '' }, noneLabel),
    ...list.map((entry) => h('option', { key: entry.id, value: entry.id }, entry.name || entry.id))
  ];

  return h(
    'div',
    { className: 'da-preview' },
    h(
      'div',
      { className: 'da-preview__selects' },
      field(
        t(isUserScreen ? 'preview.forAssistant' : 'preview.forUser'),
        h(
          'select',
          {
            className: 'da-input',
            value: isUserScreen ? assistantId : userId,
            onChange: (event) => (isUserScreen ? onAssistantChange(event.target.value) : onUserChange(event.target.value))
          },
          optionsFor(isUserScreen ? assistants : users, t(isUserScreen ? 'preview.noAssistant' : 'preview.noUser'))
        )
      )
    ),
    // The UI intentionally shows only the plugin section. `full` remains available
    // in the response for internal callers, but host/system boilerplate never enters
    // this screen.
    h('p', { className: 'da-hint' }, busy ? t('preview.loading') : t('preview.hint')),
    error === null ? null : h('p', { className: 'da-error' }, error),
    h('textarea', {
      className: 'da-area da-area--preview',
      readOnly: true,
      value: text,
      'aria-label': t('tabs.preview')
    })
  );
}

/**
 * List-and-form screen used by both assistants and virtual users.
 *
 * @param {object} props `{t, list, template, onChange, onExport, onImport}`
 */
export function PersonaScreen(props) {
  const {
    t,
    list,
    template,
    onChange,
    onExport,
    onImport,
    isUserScreen = false,
    title = '',
    saveSlot = null,
    assistants = [],
    users = [],
    memory = {},
    summaries = {},
    onMemoryChange = () => {},
    onSummaryChange = () => {},
    onRefreshSummary = async () => ({ ok: false, error: 'llm-unavailable' })
  } = props;
  const [selected, setSelected] = useState(0);
  // Assistants have a second inner tab: the prompt the pair would actually get.
  const [inner, setInner] = useState('details');
  // Kept here, not inside the preview: switching tabs unmounts it, and the chosen
  // user must still be chosen when the person comes back.
  const [previewUser, setPreviewUser] = useState(isUserScreen ? list[0]?.id ?? '' : '');
  const [previewAssistant, setPreviewAssistant] = useState('');
  const fileInput = useRef(null);
  const current = list[selected] ?? null;

  const patch = (fields) => {
    onChange(list.map((entry, at) => (at === selected ? { ...entry, ...fields } : entry)));
  };
  const patchOptional = (key, value) => {
    const normalized = key === 'aliases' ? cleanAliases(value) : String(value ?? '').trim();
    onChange(list.map((entry, at) => {
      if (at !== selected) return entry;
      if (normalized !== '') return { ...entry, [key]: normalized };
      const next = { ...entry };
      delete next[key];
      return next;
    }));
  };

  const add = () => {
    const base = template ?? {};
    const next = {
      id: newPersonaId(base.idPrefix ?? 'p', list.map((entry) => entry.id)),
      name: base.name ?? '',
      icon: base.icon ?? randomIcon(isUserScreen ? 'user' : 'assistant'),
       prompt: base.prompt ?? ''
    };
    if (base.icon !== undefined) next.icon = base.icon;
    if (base.role !== undefined) next.role = base.role;
    if (base.aliases !== undefined) next.aliases = base.aliases;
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

  const applyRolePreset = (key) => {
    const preset = rolePresets(uiLanguage(t)).find((entry) => entry.key === key);
    if (preset === undefined) return;
    const base = template ?? {};
    const next = {
      id: newPersonaId(base.idPrefix ?? (isUserScreen ? 'u' : 'p'), list.map((entry) => entry.id)),
      name: preset.name,
      role: preset.role,
      icon: randomIcon(isUserScreen ? 'user' : 'assistant'),
      prompt: preset.prompt
    };
    if (base.permission !== undefined) next.permission = base.permission;
    onChange([...list, next]);
    setSelected(list.length);
  };

  const fileOperations = h(
    'div',
    { className: 'da-persona-toolbar__row da-persona-toolbar__row--files' },
    iconButton('⧉', t('common.duplicate'), duplicate, { disabled: current === null }),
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
  );

  return h(
    'section',
    { className: 'da-section' },
    h(
      'div',
      { className: 'da-persona-toolbar' },
      h(
        'div',
        { className: 'da-persona-toolbar__row da-persona-toolbar__row--primary' },
        iconButton('+', t('common.add'), add),
        h(RolePresetMenu, {
          t,
          presets: rolePresets(uiLanguage(t)),
          disabled: false,
          onSelect: applyRolePreset
        }),
      ),
      h(
        'div',
        { className: 'da-persona-toolbar__row da-persona-toolbar__row--list' },
        h('h2', { className: 'da-list__title' }, title),
        h(
          'div',
          { className: 'da-list' },
          list.length === 0
            ? h('span', { className: 'da-hint da-list__empty' }, t('common.empty'))
            : list.map((entry, index) =>
                h('button', {
                  key: entry.id,
                  type: 'button',
                  className: `da-item${index === selected ? ' da-item--active' : ''}`,
                  onClick: () => setSelected(index),
                  title: entry.id
                },
                h('span', { className: 'da-item__icon' }, entry.icon ?? ''),
                h('span', { className: 'da-item__name' }, (() => {
                  const name = entry.name || entry.id;
                  const role = String(entry.role ?? '').trim();
                  return role !== '' && role !== name ? `${name} — ${role}` : name;
                })()))
              )
        )
      ),
      fileOperations,
      h(
        'div',
        { className: 'da-persona-toolbar__row da-persona-toolbar__row--save' },
        saveSlot,
        h('button', { type: 'button', className: 'da-button da-button--delete', disabled: current === null, onClick: remove }, t('common.remove'))
      )
    ),
    current === null
      ? h('p', { className: 'da-hint' }, t('common.empty'))
      : h(
          'article',
          { className: 'da-card da-card--form' },
          h(
                'div',
                { className: 'da-inner-tabs', role: 'tablist', 'aria-label': title },
                ...[
                  { id: 'details', label: t('tabs.details') },
                  { id: 'memory', label: t('tabs.memory') },
                  { id: 'preview', label: t('tabs.preview') }
                ].map((entry) =>
                  h(
                    'button',
                    {
                      key: entry.id,
                      type: 'button',
                      role: 'tab',
                      'aria-selected': inner === entry.id ? 'true' : 'false',
                      className: inner === entry.id ? 'da-tab da-tab-on' : 'da-tab',
                      onClick: () => setInner(entry.id)
                    },
                    entry.label
                  )
                )
              ),
          // Exactly one panel is rendered: the other is not hidden, it is absent.
          innerPanel(inner, isUserScreen) === 'memory'
            ? h(MemoryPanel, {
                t,
                assistants,
                assistant: isUserScreen ? assistants.find((entry) => entry.id === previewAssistant) ?? null : current,
                users,
                userId: isUserScreen ? current.id : previewUser,
                onUserChange: setPreviewUser,
                assistantId: previewAssistant,
                onAssistantChange: setPreviewAssistant,
                isUserScreen,
                memory,
                summaries,
                onChange: onMemoryChange,
                onSummaryChange,
                onRefreshSummary
              })
            : innerPanel(inner, isUserScreen) === 'preview'
            ? h(PromptPreview, {
                t,
                assistants,
                assistant: isUserScreen ? assistants.find((entry) => entry.id === previewAssistant) ?? null : current,
                users,
                userId: isUserScreen ? current.id : previewUser,
                onUserChange: setPreviewUser,
                assistantId: previewAssistant,
                onAssistantChange: setPreviewAssistant,
                isUserScreen
              })
            : h(
                'div',
                { className: 'da-details da-tabpanel' },
                h(
                  'div',
                  { className: isUserScreen ? 'da-grid da-grid--user' : 'da-grid' },
                  field(t('persona.name'), input({ value: current.name ?? '', onChange: (e) => patch({ name: e.target.value }) })),
                  // Both assistants and users have a category-specific icon.
                  field(
                    t('persona.icon'),
                    h(
                      'div',
                      { className: 'da-icon-field' },
                      input({ className: 'da-icon-input', value: current.icon ?? '', onChange: (e) => patch({ icon: e.target.value }) }),
                      iconButton('↻', t('persona.randomIcon'), () => patch({ icon: randomIcon(isUserScreen ? 'user' : 'assistant') }))
                    )
                  ),
                isUserScreen && current.permission !== undefined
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
                ),
                h(
                  'div',
                  { className: 'da-persona-role-aliases' },
                  field(t('persona.role'), input({ value: current.role ?? '', onChange: (e) => patchOptional('role', e.target.value) })),
                  field(t('persona.aliases'), input({ value: current.aliases ?? '', inputMode: 'text', title: t('persona.aliasesHint'), onChange: (e) => patchOptional('aliases', e.target.value) }))
                ),
                // Outside the grid so it grows to the bottom of the card.
                field(
                  t(isUserScreen ? 'persona.infoUser' : 'persona.infoAssistant'),
                  area({ value: current.prompt ?? '', onChange: (e) => patch({ prompt: e.target.value }) }),
                  'da-field--grow'
                ),
                !isUserScreen && current.permission !== undefined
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
        )
  );
}

function RuleIcon({ kind }) {
  const paths = {
    remove: 'M6 6l12 12M18 6L6 18',
    up: 'M12 19V5m0 0l-5 5m5-5l5 5',
    down: 'M12 5v14m0 0l-5-5m5 5l5-5',
    fill: 'M4 19l3.5-1 9.8-9.8a2.1 2.1 0 0 0-3-3L4.5 15.9 4 19zM13.5 6.5l3 3',
    check: 'M5 12l4 4L19 6'
  };
  return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, h('path', { d: paths[kind] }));
}

function RuleIconButton({ kind, label, disabled, onClick }) {
  return h('button', { type: 'button', className: 'da-button da-button--ghost da-icon-button', disabled, title: label, 'aria-label': label, onClick }, h(RuleIcon, { kind }));
}

function RuleRow({ t, rule, personas, bots, botsAvailable, index, count, onChange, onMove, onRemove }) {
  const [linkPopup, setLinkPopup] = useState(false);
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

  // `bot_id` is an internal dsh-im id, not something a person can type: offer the
  // bots the host actually has. Without them the select keeps only "none" and says
  // why, instead of presenting a free field that would silently never match.
  const botField = () => {
    const options = botOptions(bots, draft.transport);
    const known = options.some((option) => option.value === (draft.bot_id ?? ''));
    return field(
      t('rule.bot'),
      h(
        'select',
        {
          className: 'da-input',
          value: draft.bot_id ?? '',
          onChange: (event) => commit({ ...draft, bot_id: event.target.value })
        },
        h('option', { value: '' }, t('rule.anyBot')),
        ...options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
        // A rule saved earlier may point at a bot that is gone; keep it visible
        // rather than silently turning the rule into something else.
        !known && (draft.bot_id ?? '') !== '' ? h('option', { value: draft.bot_id }, draft.bot_id) : null
      ),
      botsAvailable ? null : h('span', { className: 'da-hint' }, t('rule.botsUnavailable'))
    );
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
        showsMessageLink(draft.transport) ? RuleIconButton({ kind: 'fill', label: t('rule.fillLinks'), onClick: () => setLinkPopup(true) }) : null,
        h('span', { className: 'da-toolbar__separator', role: 'separator', 'aria-orientation': 'vertical' }),
        RuleIconButton({ kind: 'remove', label: t('common.remove'), onClick: onRemove }),
        h('span', { className: 'da-toolbar__separator', role: 'separator', 'aria-orientation': 'vertical' }),
        RuleIconButton({ kind: 'up', label: t('rule.moveUp'), disabled: index === 0, onClick: () => onMove(index - 1) }),
        RuleIconButton({ kind: 'down', label: t('rule.moveDown'), disabled: index === count - 1, onClick: () => onMove(index + 1) })
      )
    ),
    linkPopup && showsMessageLink(draft.transport)
      ? h(
          'div',
          { className: 'da-link-popup', role: 'dialog', 'aria-label': t('rule.fillLinks') },
          h('p', { className: 'da-hint' }, t('rule.fillLinksHelp')),
          h(
            'div',
            { className: 'da-link-popup__row' },
            input({ autoFocus: true, value: link, placeholder: 'https://t.me/c/…', onChange: (event) => setLink(event.target.value) }),
            h('button', { type: 'button', className: 'da-button da-button--ghost da-icon-button', title: t('common.ok'), 'aria-label': t('common.ok'), onClick: () => {
              const parsed = parseChatLink(link);
              if (!parsed.ok) {
                setDraft({ ...draft, __linkError: parsed.reason });
                return;
              }
              commit({ ...draft, group_id: parsed.groupId ?? '', chat_id: parsed.chatId ?? '', thread_id: parsed.threadId ?? '', __linkError: null });
              setLinkPopup(false);
            } }, h(RuleIcon, { kind: 'check' })),
            h('button', { type: 'button', className: 'da-button da-button--ghost da-icon-button', title: t('common.cancel'), 'aria-label': t('common.cancel'), onClick: () => setLinkPopup(false) }, h(RuleIcon, { kind: 'remove' }))
          ),
          draft.__linkError ? h('span', { className: 'da-error' }, t(draft.__linkError)) : null
        )
      : null,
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
            onChange: (event) => {
              // Clearing is not cosmetic: a hidden field kept its value and travelled
              // into the saved rule, where it silently stopped matching.
              const next = { ...draft, transport: event.target.value };
              const keep = new Set(visibleConditions(event.target.value));
              for (const key of CONDITION_FIELDS) {
                if (key === 'transport') continue;
                if (!keep.has(key)) next[key] = '';
              }
              commit(next);
            }
          },
          // One option per real transport, each with its own label. The old code
          // labelled every entry "Telegram", which is where three identical rows came
          // from — the values were right, the captions were not.
          ...transportOptions(bots).map((row) =>
            h('option', { key: row.value || '__none', value: row.value }, t(row.labelKey))
          )
        )
      ),
      ...visibleConditions(draft.transport).map((key) => (key === 'bot_id' ? botField() : conditionField(key))),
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
  const draft = { assign: rule?.assign ?? '', transport: rule?.transport ?? (rule ? 'im:telegram' : '') };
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
  const [extraBots, setExtraBots] = useState([]);
  const [memory, setMemory] = useState(null);
  const [summaries, setSummaries] = useState(null);
  const [extraBotsAvailable, setExtraBotsAvailable] = useState(false);

  const assistantsView = assistants ?? data.assistants;
  const usersView = users ?? data.users;
  const rulesView = rules ?? data.rules;
  const template = state?.template ?? null;
  // The bot list makes the transport list real and `bot_id` pickable. It normally
  // arrives with the state; if it does not, ask the dedicated route rather than
  // silently showing only web and cron.
  const botSource = botsForState(state?.bots, { bots: extraBots, available: extraBotsAvailable });
  const bots = botSource.bots;
  const botsAvailable = botSource.available;
  const stateBots = Array.isArray(state?.bots?.bots) ? state.bots.bots : [];
  const stateBotsAvailable = state?.bots?.available === true;

  const personaById = useMemo(() => {
    const map = new Map();
    for (const entry of [...data.assistants, ...data.users]) map.set(entry.id, entry);
    return map;
  }, [data.assistants, data.users]);

  // One save for the whole page: every collection, one POST. After a successful
  // save the draft is dropped, so the markers fall off and the button goes quiet.
  const saveEverything = async () => {
    setStatus({ kind: 'busy', text: translate('common.saving') });
    try {
      const answer = await save(fullPayload(data, { assistants, users, rules, memory, summaries }));
      const problems = Array.isArray(answer?.problems) ? answer.problems : [];
      if (problems.length === 0) {
        setStatus({ kind: 'ok', text: translate('common.saved') });
        setAssistants(null);
        setUsers(null);
        setRules(null);
        setMemory(null);
        setSummaries(null);
      } else {
        setStatus({ kind: 'warn', text: problems.slice(0, 3).join('; ') });
      }
      await reload();
    } catch (failure) {
      // The draft stays, so the button stays enabled and nothing typed is lost.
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
    setStatus({ kind: 'busy', text: translate('common.saving') });
    try {
      const answer = await save(parsed.value);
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

  const tabs = [
    { id: 'assistants', label: translate('tabs.assistants') },
    { id: 'users', label: translate('tabs.users') },
    { id: 'rulesAssistants', label: translate('tabs.rulesAssistants') },
    { id: 'rulesUsers', label: translate('tabs.rulesUsers') }
  ];

  // The moment the person changes anything again the button wakes up, and a stale
  // "Сохранено" or an old error must not sit above it. `ok` also fades by itself.
  useEffect(() => {
    if (status === null || status.kind === 'busy') return undefined;
    if (status.kind !== 'ok') return undefined;
    const timer = setTimeout(() => setStatus(null), 5000);
    return () => clearTimeout(timer);
  }, [status]);

  const clearStatus = () => {
    setStatus((current) => (current === null || current.kind === 'busy' ? current : null));
  };
  const changeAssistants = (next) => {
    clearStatus();
    setAssistants(next);
  };
  const changeUsers = (next) => {
    clearStatus();
    setUsers(next);
  };
  const changeRules = (next) => {
    clearStatus();
    setRules(next);
  };
  const changeMemory = (next) => {
    clearStatus();
    setMemory(next);
  };
  const changeSummaries = (next) => {
    clearStatus();
    setSummaries(next);
  };
  const summariesView = summaries ?? data.summaries ?? {};
  const refreshSummary = async ({ kind, assistantId, userId }) => {
    try {
      const answer = await refreshSummaryRequest({ assistant: assistantId, user: userId, kind });
      if (answer?.ok === false) return answer;
      await reload();
      return answer;
    } catch (failure) {
      return { ok: false, error: failure?.message ?? String(failure) };
    }
  };
  const memoryView = memory ?? data.memory;

  // The transport and bot lists are derived from whatever `/__as/state` last said, so
  // a page opened before a bot was configured would keep showing the old set. Refetch
  // on every tab switch and when the window comes back into focus.
  // Only when the state came without a usable list: one extra request, not two.
  useEffect(() => {
    if (stateBotsAvailable && stateBots.length > 0) return undefined;
    let alive = true;
    getBots()
      .then((answer) => {
        if (!alive || answer === null) return;
        setExtraBots(Array.isArray(answer.bots) ? answer.bots : []);
        setExtraBotsAvailable(answer.available === true);
      })
      .catch(() => {
        // The hint in the rule form already explains an empty list.
      });
    return () => {
      alive = false;
    };
  }, [stateBotsAvailable, stateBots.length, state]);

  useEffect(() => {
    reload();
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [tab, reload]);

  // After every hook on purpose. Returning before the `useEffect` above meant the
  // first render (no data yet) ran fewer hooks than the second — React throws on that,
  // the error boundary swallows it, and the panel is simply blank.
  if (loading && state === null) return h('div', { className: 'da-page' }, translate('common.loading'));
  if (error !== null && state === null) {
    return h('div', { className: 'da-page da-page--error' }, `${translate('common.error')}: ${error}`);
  }

  const changed = changedTabs(data, { assistants, users, rules, memory, summaries });
  const dirty = changed.length > 0;
  const saveSlot = h(
    'div',
    { className: 'da-save' },
    status === null ? null : h('span', { className: `da-status da-status--${status.kind}` }, status.text),
    h(
      'button',
      {
        type: 'button',
        className: 'da-button da-button--primary',
        disabled: !dirty || status?.kind === 'busy',
        onClick: saveEverything
      },
      translate('common.save')
    )
  );

  const tabsWithMarkers = tabs.map((entry) => (changed.includes(entry.id) ? { ...entry, marker: true } : entry));

  const body = (() => {
    if (tab === 'assistants' || tab === 'users') {
      const isAssistant = tab === 'assistants';
      const list = isAssistant ? assistantsView : usersView;
      return h(
        'section',
        { className: 'da-section' },
        h(PersonaScreen, {
          t: translate,
          saveSlot,
          assistants: assistantsView,
          users: usersView,
          memory: memoryView,
          summaries: summariesView,
          onMemoryChange: changeMemory,
          onSummaryChange: (key, text, count) => {
            const next = { ...summariesView };
            if (text.trim() === '') delete next[key];
            else next[key] = { text, at: Date.now(), count };
            changeSummaries(next);
          },
          onRefreshSummary: refreshSummary,
          title: translate(isAssistant ? 'tabs.assistants' : 'tabs.users'),
          list,
          isUserScreen: !isAssistant,
          template: {
            ...(template?.[isAssistant ? 'assistant' : 'user'] ?? {}),
            idPrefix: isAssistant ? 'a' : 'u'
          },
          onChange: isAssistant ? changeAssistants : changeUsers,
          onExport: () =>
            downloadJson('dsh-assistants.json', exportPayload({ ...data, assistants: assistantsView, users: usersView })),
          onImport: importConfiguration
        })
      );
    }

    if (tab === 'rulesAssistants' || tab === 'rulesUsers') {
      const axis = tab === 'rulesAssistants' ? 'assistants' : 'users';
      const list = withRuleKeys(rulesView[axis]);
      const personas = axis === 'assistants' ? assistantsView : usersView;
      const setList = (next) => changeRules({ ...rulesView, [axis]: next });
      return h(
        'section',
        { className: 'da-section' },
        h('p', { className: 'da-hint' }, translate('rule.defaultHint')),
        h(
          'div',
          { className: 'da-rules' },
          ...list.map((rule, index) =>
          h(RuleRow, {
            // Keyed by the rule itself: with an index key React kept each card's
              // local draft and a reorder looked like nothing happened.
            key: rule?.__key ?? `${axis}-${index}`,
            t: translate,
            rule,
            personas,
            bots,
            botsAvailable,
            index,
            count: list.length,
            onChange: (next) => setList(list.map((item, at) => (at === index ? next : item))),
            onMove: (to) => setList(moveItem(list, index, to)),
              onRemove: () => setList(removeItem(list, index))
            })
          )
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'da-button da-rules__add',
            onClick: () => setList([...list, { assign: personas[0]?.id ?? '' }])
          },
          translate('rule.add')
        ),
        h('div', { className: 'da-footer' }, saveSlot)
      );
    }

    return h('p', { className: 'da-hint' }, translate('common.empty'));
  })();

  return h(
    'div',
    { className: 'da-page' },
    h(Tabs, {
      tabs: tabsWithMarkers,
      active: tab,
      onPick: setTab,
      label: translate('nav.title'),
      leftLabel: translate('tabs.scrollLeft'),
      rightLabel: translate('tabs.scrollRight')
    }),
    h('div', { className: 'da-panel', role: 'tabpanel', id: `da-panel-${tab}`, 'aria-labelledby': `da-tab-${tab}` }, body)
  );
}
