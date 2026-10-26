// Styles. One <style> element, mounted by an effect so unloading the plugin takes
// it away again; every class is prefixed `da-` to stay out of the host's way.

export const CSS = `
.da-composer { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.da-composer__label { display: flex; align-items: center; gap: 4px; opacity: .85; }
.da-composer__select { background: transparent; border: 1px solid rgba(127,127,127,.35); border-radius: 6px; color: inherit; font: inherit; padding: 2px 4px; }
.da-composer__error { color: #e05252; }
.da-page { display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; height: 100%; min-height: 0; overflow: hidden; }
.da-page--error { color: #e05252; }
.da-title { font-size: 18px; margin: 0; }
/* Real tabs, the same shape dsh-agent-profiles uses: a bottom rule with the active
   tab sitting on it, rounded at the top only. */
/* One line, always: a second row of tabs eats the vertical space this page is
   fighting for. On a narrow screen the row scrolls sideways instead. */
.da-tabs { display: flex; gap: 3px; flex-wrap: nowrap; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: thin; border-bottom: 1px solid rgba(127,127,127,.35); }
.da-tabs::-webkit-scrollbar { height: 4px; }
.da-tabs::-webkit-scrollbar-thumb { background: rgba(127,127,127,.4); border-radius: 999px; }
.da-tab { flex: 0 0 auto; white-space: nowrap; padding: 4px 11px; margin-bottom: -1px; border: 1px solid transparent; border-bottom: none; border-radius: 8px 8px 0 0; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.da-tab:hover { color: inherit; background: rgba(127,127,127,.08); }
.da-tab-on { border-color: rgba(127,127,127,.35); background: rgba(127,127,127,.12); font-weight: 600; }
.da-panel { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; overflow: auto; }
.da-section { display: flex; flex: 1 1 auto; flex-direction: column; gap: 10px; min-height: 0; }
/* Three columns: verbs on the left, the list in the middle, order and files on
   the right. The middle column is the one that stretches; the side columns only
   ever hold icon buttons and stay as tall as the list. */
.da-columns { align-items: stretch; display: grid; gap: 8px; grid-template-columns: auto minmax(0, 1fr) auto auto; }
.da-col--tools { align-items: stretch; display: flex; flex-direction: column; gap: 4px; }
.da-col--main { display: flex; flex-direction: column; min-width: 0; }
.da-list__title { font-size: 13px; font-weight: 600; margin: 0; padding: 4px 2px; }
/* The list is capped, not stretched: the block is as tall as the list, and the two
   button columns stretch to that height. With restore moved to the right column the
   left column no longer sets the height, so the cap (150px) is what you see. */
.da-list { border: 1px solid rgba(127,127,127,.25); border-radius: 0 0 10px 10px; border-top: none; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 96px; max-height: 150px; overflow: auto; }
.da-list__empty { padding: 8px; }
.da-item { align-items: center; background: transparent; border: 1px solid transparent; border-radius: 8px; color: inherit; cursor: pointer; display: flex; gap: 6px; margin: 2px 4px; padding: 4px 8px; text-align: left; }
.da-item:hover { background: rgba(127,127,127,.1); }
.da-item--active { background: rgba(127,127,127,.16); border-color: rgba(127,127,127,.45); }
.da-item__icon { font-size: 15px; }
.da-item__name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.da-button--icon { align-items: center; display: flex; justify-content: center; min-width: 30px; padding: 6px 8px; }
/* The save column: one button, its own width, centred against the list. */
.da-col--save { align-items: center; display: flex; flex-direction: column; justify-content: center; gap: 6px; }
.da-save { align-items: center; display: flex; flex-direction: column; gap: 4px; }
.da-save .da-button { width: auto; white-space: nowrap; }
.da-button--primary { font-weight: 600; }
.da-button--primary:disabled { cursor: default; opacity: .45; }
.da-tab__dirty { margin-left: 5px; opacity: .8; }
.da-glyph { display: block; }
@media (max-width: 620px) {
  /* One column on a phone; the save button stays last, below the buttons. */
  .da-columns { grid-template-columns: 1fr; }
  .da-col--main { order: 1; }
  .da-col--tools { flex-direction: row; flex-wrap: wrap; }
  .da-col--tools:nth-child(3) { order: 2; }
  .da-col--save { order: 3; align-items: flex-start; }
}
.da-card { border: 1px solid rgba(127,127,127,.25); border-radius: 10px; display: flex; flex: 1 1 auto; flex-direction: column; gap: 8px; min-height: 0; padding: 12px; }
.da-card > .da-form__actions { margin-top: auto; }
.da-card__head { align-items: center; display: flex; gap: 8px; justify-content: space-between; }
.da-card__head code { opacity: .6; font-size: 11px; }
.da-card__actions { display: flex; gap: 4px; }
.da-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.da-input, .da-area { background: rgba(127,127,127,.08); border: 1px solid rgba(127,127,127,.3); border-radius: 8px; color: inherit; font: inherit; padding: 6px 8px; width: 100%; box-sizing: border-box; }
/* The text field takes whatever height is left in the card and scrolls inside,
   so the form reaches the bottom of the window without the page scrolling. */
.da-area { box-sizing: border-box; flex: 1 1 auto; min-height: 110px; resize: none; overflow: auto; }
.da-button { border: 1px solid rgba(127,127,127,.4); border-radius: 8px; background: rgba(127,127,127,.12); color: inherit; cursor: pointer; padding: 6px 12px; }
.da-button--ghost { border-color: transparent; background: transparent; padding: 2px 6px; }
.da-button:disabled { cursor: default; opacity: .4; }
.da-toolbar { align-items: center; display: flex; gap: 10px; justify-content: flex-end; position: sticky; bottom: 0; padding-top: 8px; background: inherit; }
.da-toolbar .da-button { width: auto; }
/* The form's own footer: the button keeps its natural width and sits in the corner. */
.da-form__actions { align-items: center; display: flex; gap: 10px; justify-content: flex-end; margin-top: 2px; }
.da-form__actions .da-button { width: auto; flex: 0 0 auto; }
.da-status--ok { color: #3fa45b; }
.da-status--warn { color: #c8963e; }
.da-status--error { color: #e05252; }
.da-error { color: #e05252; font-size: 12px; }
.da-hint { font-size: 12px; opacity: .7; margin: 0; }
.da-grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
/* Fields that grow sit outside the grid: a grid row is content-sized and would
   pin the textarea to its minimum. */
.da-field--grow { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.da-field--grow .da-area { flex: 1 1 auto; }
.da-link { align-items: end; display: flex; gap: 8px; }
.da-table { border-collapse: collapse; font-size: 12px; width: 100%; }
.da-table th, .da-table td { border-bottom: 1px solid rgba(127,127,127,.25); padding: 6px 8px; text-align: left; }
.da-turn { display: flex; flex-direction: column; gap: 4px; }
.da-head { align-items: center; display: flex; gap: 6px; font-size: 12px; opacity: .8; }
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
