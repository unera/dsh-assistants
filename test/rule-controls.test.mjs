import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DICTIONARIES } from '../src/client/locales.js';

const page = await readFile(new URL('../src/client/page.js', import.meta.url), 'utf8');

test('both rule axes use the shared icon toolbar and link popup', () => {
  assert.match(page, /function RuleRow\(\{ t, rule/);
  assert.match(page, /kind: 'remove'/);
  assert.match(page, /kind: 'up'/);
  assert.match(page, /kind: 'down'/);
  assert.match(page, /kind: 'fill'/);
   assert.match(page, /kind: 'check'/);
   assert.match(page, /da-link-popup__row/);
  assert.match(page, /da-toolbar__separator/);
  assert.match(page, /role: 'dialog'/);
  assert.match(page, /autoFocus: true/);
  assert.match(page, /setLinkPopup\(false\)/);
  assert.match(page, /parseChatLink\(link\)/);
  assert.match(page, /group_id: parsed\.groupId/);
  assert.match(page, /chat_id: parsed\.chatId/);
  assert.match(page, /thread_id: parsed\.threadId/);
});

test('rule toolbar controls have localized accessible labels in every language', () => {
  for (const [language, dict] of Object.entries(DICTIONARIES)) {
    for (const key of ['common.remove', 'common.cancel', 'common.ok', 'rule.moveUp', 'rule.moveDown', 'rule.fillLinks', 'rule.fillLinksHelp']) {
      assert.equal(typeof dict[key], 'string', `${language}.${key}`);
      assert.notEqual(dict[key].trim(), '', `${language}.${key} empty`);
    }
  }
});

test('rule toolbar order is fill, separator, remove, separator, up, down', () => {
  const toolbar = page.slice(page.indexOf("{ className: 'da-card__actions' }"), page.indexOf("{ className: 'da-card__actions' }") + 1000);
  const fill = toolbar.indexOf("kind: 'fill'");
  const separators = [...toolbar.matchAll(/da-toolbar__separator/g)].map((match) => match.index);
  const remove = toolbar.indexOf("kind: 'remove'");
  const up = toolbar.indexOf("kind: 'up'");
  const down = toolbar.indexOf("kind: 'down'");
  assert.ok(fill >= 0 && separators[0] > fill && remove > separators[0]);
  assert.ok(separators[1] > remove && up > separators[1] && down > up);
});

test('link popup puts help above one input/action row', () => {
  const popup = page.slice(page.indexOf("className: 'da-link-popup'"), page.indexOf("className: 'da-link-popup'" ) + 1600);
  assert.ok(popup.indexOf("className: 'da-hint'") < popup.indexOf("da-link-popup__row"));
  assert.match(popup, /kind: 'check'/);
  assert.match(popup, /common\.ok/);
  assert.match(popup, /common\.cancel/);
});
