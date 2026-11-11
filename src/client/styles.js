// Styles. One <style> element, mounted by an effect so unloading the plugin takes
// it away again; every class is prefixed `da-` to stay out of the host's way.

export const CSS = `
/* One row with even gaps: fixed label width, equal select widths and heights, and a
   little air between the row and the composer itself. */
.da-composer { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; margin: 0 0 8px; position: relative; top: 2px; }
/* Hero options use compact host-style menu buttons, not native form controls. */
.da-hero-picker { position: relative; }
.da-hero-picker__button { align-items: center; background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; display: inline-flex; font: inherit; gap: 6px; height: 28px; line-height: 1; padding: 4px 7px; white-space: nowrap; }
.da-hero-picker__button:hover:not(:disabled), .da-hero-picker__button[aria-expanded="true"] { background: rgba(127,127,127,.12); }
.da-hero-picker__button:disabled { cursor: default; opacity: .5; }
.da-hero-picker__label { overflow: hidden; text-overflow: ellipsis; }
.da-hero-picker__chevron { font-size: 14px; line-height: 1; opacity: .75; }
.da-hero-picker__menu { background: var(--dsw-alias-bg-layer-2, #242424); border: 1px solid rgba(127,127,127,.35); border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.28); display: flex; flex-direction: column; gap: 2px; left: 0; min-width: 150px; padding: 4px; position: absolute; top: calc(100% + 3px); z-index: 20; }
.da-hero-picker__option { background: transparent; border: 0; border-radius: 5px; color: inherit; cursor: pointer; font: inherit; padding: 6px 8px; text-align: left; white-space: nowrap; }
.da-hero-picker__option:hover, .da-hero-picker__option[aria-checked="true"] { background: rgba(127,127,127,.16); }
@media (max-width: 560px) {
  .da-composer { align-items: stretch; flex-direction: column; }
  .da-composer__label > span { min-width: 0; }
  .da-composer__select { width: 100%; }
}
.da-composer__error { color: #e05252; }
/* Read-only mode: the same two values as plain labels, no control to click. */
.da-composer__static { font-size: 12px; opacity: .85; }
.da-page { display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; height: 100%; min-height: 0; overflow: hidden; }
.da-page--error { color: #e05252; }
.da-title { font-size: 18px; margin: 0; }
/* Real tabs, the same shape dsh-agent-profiles uses: a bottom rule with the active
   tab sitting on it, rounded at the top only. */
/* The tab bar: arrows at the ends, the strip scrolling between them with no
   visible scrollbar — the shape dsh-im's settings tabs use. */
.da-tabsbar { align-items: center; border-bottom: 1px solid rgba(127,127,127,.35); display: flex; gap: 4px; min-width: 0; }
.da-tabs__scroll { align-items: center; background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; display: inline-flex; flex: 0 0 26px; height: 28px; justify-content: center; padding: 0; width: 26px; }
.da-tabs__scroll:hover:not(:disabled) { background: rgba(127,127,127,.14); }
.da-tabs__scroll:disabled { cursor: default; opacity: .3; }
.da-tabs__list { display: flex; gap: 3px; min-width: 100%; width: max-content; }
/* One line, always: a second row of tabs eats the vertical space this page is
   fighting for. On a narrow screen the row scrolls sideways instead. */
.da-tabs { display: flex; flex: 1 1 auto; min-width: 0; overflow-x: auto; overscroll-behavior-x: contain; scroll-behavior: smooth; scrollbar-width: none; }
.da-tabs::-webkit-scrollbar { display: none; }
.da-tab { flex: 0 0 auto; white-space: nowrap; padding: 4px 11px; margin-bottom: -1px; border: 1px solid transparent; border-bottom: none; border-radius: 8px 8px 0 0; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.da-tab:hover { color: inherit; background: rgba(127,127,127,.08); }
.da-tab-on { border-color: rgba(127,127,127,.35); background: rgba(127,127,127,.12); font-weight: 600; }
.da-panel { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; }
.da-section { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; }
/* The rule list scrolls inside the panel; the add button sits under it, in flow. */
.da-rules { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; padding-right: 2px; }
.da-rules__add { align-self: flex-start; flex: 0 0 auto; }
/* Persona controls are four vertical stacks arranged as columns. */
.da-persona-toolbar { align-items: start; display: grid; gap: 8px; grid-template-columns: auto minmax(150px, 1fr) auto auto; }
.da-persona-toolbar__row { align-items: stretch; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.da-persona-toolbar__row--list { min-width: 0; }
.da-persona-toolbar__row--save { align-items: flex-start; align-self: start; }
.da-persona-toolbar__row--primary > .da-button, .da-persona-toolbar__row--files > .da-button, .da-role-preset-menu > .da-button { align-items: center; display: inline-flex; flex: 0 0 30px; height: 30px; justify-content: center; min-width: 30px; padding: 0; width: 30px; }
.da-persona-toolbar .da-button--square { align-items: center; display: inline-flex; justify-content: center; }
.da-role-preset-menu { position: relative; width: max-content; }
.da-role-preset-menu__popup { background: var(--da-surface, Canvas); border: 1px solid rgba(127,127,127,.35); border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,.2); display: flex; flex-direction: column; left: 0; min-width: 180px; padding: 4px; position: absolute; top: calc(100% + 4px); z-index: 20; }
.da-role-preset-menu__item { background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; font: inherit; padding: 6px 8px; text-align: left; }
.da-role-preset-menu__item:hover, .da-role-preset-menu__item:focus-visible { background: rgba(127,127,127,.12); }
.da-role-preset-menu .da-button--square { height: 30px; min-width: 30px; padding: 0; width: 30px; }
.da-list__title { font-size: 13px; font-weight: 600; margin: 0; padding: 4px 2px; }
.da-list { border: 1px solid rgba(127,127,127,.25); border-radius: 0 0 10px 10px; border-top: none; display: flex; flex-direction: column; min-height: 96px; max-height: 150px; overflow: auto; width: 100%; }
.da-list__empty { padding: 8px; }
.da-item { align-items: center; background: transparent; border: 1px solid transparent; border-radius: 8px; color: inherit; cursor: pointer; display: flex; gap: 6px; margin: 2px 4px; padding: 4px 8px; text-align: left; }
.da-item:hover { background: rgba(127,127,127,.1); }
.da-item--active { background: rgba(127,127,127,.16); border-color: rgba(127,127,127,.45); }
.da-item__icon { font-size: 15px; }
.da-item__name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.da-button--icon { align-items: center; display: flex; justify-content: center; min-width: 30px; padding: 6px 8px; }
.da-icon-field { align-items: center; box-sizing: border-box; display: flex; gap: 4px; max-width: 100%; min-width: 0; overflow: hidden; width: 100%; }
.da-icon-field .da-icon-input { box-sizing: border-box; flex: 1 1 0; min-width: 0; max-width: 100%; width: 0; }
.da-icon-field .da-button { box-sizing: border-box; flex: 0 0 28px; min-width: 28px; padding: 4px 0; width: 28px; }
.da-icon-input { text-align: center; }
.da-field-with-hint { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.da-button--delete { white-space: nowrap; }
.da-persona-toolbar__row--save { gap: 6px; }
/* The save column: one button, its own width, centred against the list. */
.da-col--save { align-items: center; display: flex; flex-direction: column; justify-content: center; }
/* Save button and its status: one under the other, its own width. */
.da-save { align-items: center; display: flex; flex-direction: column; gap: 4px; }
.da-save .da-button { width: auto; white-space: nowrap; }
/* The form area never collapses below half of the panel: with an open inspector the
   buttons used to slide out of reach. Inner scrolling takes over instead. */
.da-details, .da-memory, .da-preview { min-height: max(50%, 220px); }
.da-details { box-sizing: border-box; max-width: 100%; min-width: 0; overflow: hidden; }
.da-memory { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: max(50%, 220px); overflow: auto; }
.da-memcols { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); min-height: 0; overflow: auto; }
.da-memcol { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.da-memcol__title { font-size: 12px; font-weight: 600; margin: 0; opacity: .85; }
.da-memcol__empty { border: 1px dashed rgba(127,127,127,.35); border-radius: 8px; padding: 8px; }
.da-memrow { align-items: stretch; border: 1px solid rgba(127,127,127,.25); border-radius: 8px; display: flex; gap: 6px; padding: 6px; }
.da-summary { align-items: flex-start; display: flex; gap: 6px; justify-content: space-between; }
.da-summary__text { flex: 1 1 auto; font-size: 12px; opacity: .9; overflow-wrap: anywhere; white-space: pre-wrap; }
.da-summary__tools { display: flex; flex: 0 0 auto; gap: 4px; }
.da-summary__rule { border: 0; border-top: 1px solid rgba(127,127,127,.3); margin: 6px 0; width: 100%; }
.da-memrow__order, .da-memrow__tools { display: flex; flex: 0 0 auto; flex-direction: column; gap: 4px; }
.da-button--square { height: 26px; min-width: 26px; padding: 0; width: 26px; }
.da-memrow__body { flex: 1 1 auto; min-width: 0; }
.da-memrow__text { font-size: 12px; overflow-wrap: anywhere; white-space: pre-wrap; }
.da-memrow__edit { display: flex; flex-direction: column; gap: 6px; }
.da-memrow__edit .da-area { min-height: 100px; }
/* Edit-mode buttons: the block is as wide as the field, the two squares sit right. */
.da-memrow__actions { align-items: center; display: flex; gap: 6px; justify-content: flex-end; width: 100%; }
.da-memrow__actions .da-button { flex: 0 0 auto; }
.da-inner-tabs { border-bottom: 1px solid rgba(127,127,127,.35); display: flex; gap: 3px; margin-bottom: 4px; }
.da-preview { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: 0; }
/* The details panel is a column too, so its growing field cannot push past the card. */
.da-details { display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: max(50%, 220px); min-width: 0; max-width: 100%; overflow: hidden; }
.da-preview__selects { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.da-area--preview { flex: 1 1 auto; min-height: 160px; resize: none; }
.da-panel { scroll-padding-bottom: 12px; }
/* Captions are content, never an overlay: they hold their line above the field. */
.da-preview > .da-hint, .da-preview > .da-error { flex: 0 0 auto; margin: 0; }
.da-save .da-button { width: auto; white-space: nowrap; }
.da-button--primary { font-weight: 600; }
.da-button--primary:disabled { cursor: default; opacity: .45; }
.da-tab__dirty { margin-left: 5px; opacity: .8; }
.da-glyph { display: block; }
@media (max-width: 620px) {
  .da-persona-toolbar { grid-template-columns: auto minmax(0, 1fr); }
  .da-persona-toolbar__row--list { grid-column: 1 / -1; grid-row: 2; }
  .da-persona-toolbar__row--files { grid-column: 1; grid-row: 3; }
  .da-persona-toolbar__row--save { grid-column: 2; grid-row: 3; }
  .da-grid--user { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .da-grid--user > .da-field:nth-child(3) { grid-column: 1 / -1; }
  .da-persona-role-aliases { grid-template-columns: 1fr; }
  .da-footer { position: static; }
}
/* Cards are content-sized. Only the persona form grows; giving every card
   'flex: 1 1 auto' made the rule cards shrink into each other. */
.da-card { border: 1px solid rgba(127,127,127,.25); border-radius: 10px; display: flex; flex: 0 0 auto; flex-direction: column; gap: 8px; padding: 12px; }
.da-card--form { flex: 1 1 auto; min-height: 0; min-width: 0; max-width: 100%; overflow: hidden; }
.da-card__head { align-items: center; display: flex; gap: 8px; justify-content: space-between; }
.da-card__head code { opacity: .6; font-size: 11px; }
.da-card__actions { align-items: center; display: flex; gap: 4px; }
.da-icon-button { align-items: center; display: inline-flex; justify-content: center; min-height: 28px; min-width: 28px; padding: 4px; }
.da-toolbar__separator { background: rgba(127,127,127,.35); height: 18px; margin: 0 2px; width: 1px; }
.da-link-popup { border: 1px solid rgba(127,127,127,.35); border-radius: 8px; display: flex; flex-direction: column; gap: 6px; padding: 8px; }
.da-link-popup__row { align-items: center; display: flex; gap: 6px; }
.da-link-popup__row .da-input { flex: 1 1 auto; min-width: 0; }
.da-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; min-width: 0; }
.da-input, .da-area { background: rgba(127,127,127,.08); border: 1px solid rgba(127,127,127,.3); border-radius: 8px; color: inherit; font: inherit; padding: 6px 8px; width: 100%; box-sizing: border-box; }
/* The text field takes whatever height is left in the card and scrolls inside,
   so the form reaches the bottom of the window without the page scrolling. */
.da-area { box-sizing: border-box; flex: 1 1 auto; min-height: 0; max-width: 100%; resize: none; overflow: auto; }
.da-button { border: 1px solid rgba(127,127,127,.4); border-radius: 8px; background: rgba(127,127,127,.12); color: inherit; cursor: pointer; padding: 6px 12px; }
.da-button--ghost { border-color: transparent; background: transparent; padding: 2px 6px; }
.da-button:disabled { cursor: default; opacity: .4; }
/* Compact action inside the embedding card: small, never stretched to the row. */
.da-button--compact { flex: 0 0 auto; font-size: 12px; line-height: 1.2; padding: 3px 9px; width: auto; white-space: nowrap; }
/* The embedding card: a fieldset with three label|value rows. */
.da-embedding { border: 0; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; }
.da-embedding legend { font-weight: 600; margin: 0 0 2px; padding: 0; }
.da-embedding__row { align-items: center; display: grid; gap: 8px; grid-template-columns: auto 1fr auto; }
.da-embedding__label { color: rgba(127,127,127,.9); white-space: nowrap; }
/* Read-only bank list: meta line above the body, a rule between cards. */
.da-bank { display: flex; flex-direction: column; }
.da-bank-row { border-bottom: 1px solid rgba(127,127,127,.2); padding: 6px 0; }
.da-bank-row:last-of-type { border-bottom: 0; }
.da-bank-row__meta { align-items: center; color: rgba(127,127,127,.9); display: flex; gap: 8px; }
.da-bank-row__ttl { border: 1px solid rgba(127,127,127,.35); border-radius: 999px; font-size: 0.85em; line-height: 1.2; padding: 0 6px; white-space: nowrap; }
.da-bank-row__body { font-size: 0.9em; margin-top: 2px; }
/* The footer owns a row of its own: sticky at the bottom with an opaque backdrop,
   so the hint under the link field is never covered by the button. */
/* The save row is part of the page, not a raised layer: the theme's layer-1 token
   painted it darker than everything around it, which read as a black band under a grey
   form. Transparent shows the same surface as the cards, and a static position keeps
   the row from covering content it no longer has an opaque background to hide. */
.da-footer { align-items: center; background: transparent; border-top: 1px solid rgba(127,127,127,.2); display: flex; flex: 0 0 auto; justify-content: flex-end; margin-top: 4px; padding: 8px 0 2px; position: static; z-index: 2; }
/* The form's own footer: the button keeps its natural width and sits in the corner. */
.da-status--ok { color: #3fa45b; }
.da-status--warn { color: #c8963e; }
.da-status--error { color: #e05252; }
.da-error { color: #e05252; font-size: 12px; }
.da-hint { font-size: 12px; opacity: .7; margin: 0; }
/* A field that is stored but currently inert (the assistant's model under another policy). */
.da-field--muted .da-field__label { opacity: .55; }
/* The two model slots sit side by side: they are the same three selects twice. */
.da-models__slot { display: grid; gap: 8px; }
@media (min-width: 900px) {
  .da-models__slot { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .da-models__slot > legend { grid-column: 1 / -1; }
}
.da-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); min-width: 0; }
.da-grid--user { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 2fr); }
.da-persona-role-aliases { display: grid; gap: 8px; grid-template-columns: 2fr 3fr; min-width: 0; }
/* Fields that grow sit outside the grid: a grid row is content-sized and would
   pin the textarea to its minimum. */
.da-field--grow { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.da-field--grow .da-area { flex: 1 1 auto; }
.da-link { align-items: end; display: flex; gap: 8px; }
.da-table { border-collapse: collapse; font-size: 12px; width: 100%; }
.da-table th, .da-table td { border-bottom: 1px solid rgba(127,127,127,.25); padding: 6px 8px; text-align: left; }
.da-turn { display: flex; flex-direction: column; gap: 4px; }
.da-head { align-items: center; display: flex; font-size: 12px; gap: 4px; opacity: .8; }
.da-head--assistant { justify-content: flex-start; }
/* A person's own message is right-aligned, so the name follows it. */
.da-head--user { flex-direction: row; justify-content: flex-end; }
`;

// The element is kept in a closure and removed by the disposer. Looking it up with
// `querySelector('style[data-dsh-assistants:styles]')` was the bug: a colon inside
// an attribute selector is invalid CSS, and the browser threw instead of matching.
let mounted = null;

/** Mount the stylesheet; returns a disposer. */
export function mountStyle(documentRef = globalThis.document) {
  if (documentRef === undefined || documentRef === null) return () => {};
  if (mounted !== null) {
    return () => {
      // A second mount does not own the element; the first disposer removes it.
    };
  }
  const element = documentRef.createElement('style');
  element.setAttribute('data-plugin', 'dsh-assistants');
  element.textContent = CSS;
  documentRef.head.appendChild(element);
  mounted = element;
  return () => {
    try {
      element.remove();
    } catch {
      // already gone
    }
    if (mounted === element) mounted = null;
  };
}
