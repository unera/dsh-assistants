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
    for (const key of ['common.remove', 'common.cancel', 'rule.moveUp', 'rule.moveDown', 'rule.fillLinks', 'rule.fillLinksHelp']) {
      assert.equal(typeof dict[key], 'string', `${language}.${key}`);
      assert.notEqual(dict[key].trim(), '', `${language}.${key} empty`);
    }
  }
});

test('rule toolbar order is remove, separator, up, down, then fill', () => {
  const toolbar = page.slice(page.indexOf("{ className: 'da-card__actions' }"), page.indexOf("{ className: 'da-card__actions' }") + 1000);
  assert.ok(toolbar.indexOf("kind: 'remove'") < toolbar.indexOf('da-toolbar__separator'));
  assert.ok(toolbar.indexOf('da-toolbar__separator') < toolbar.indexOf("kind: 'up'"));
  assert.ok(toolbar.indexOf("kind: 'up'") < toolbar.indexOf("kind: 'down'"));
  assert.ok(toolbar.indexOf("kind: 'down'") < toolbar.indexOf("kind: 'fill'"));
});
