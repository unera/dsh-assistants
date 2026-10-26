import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { applyRolePreset, ROLE_PRESET_KEYS, rolePreset, rolePresets } from '../src/client/rolePresets.js';

test('role presets contain the nine localized roles', () => {
  assert.equal(ROLE_PRESET_KEYS.length, 9);
  for (const language of ['en', 'ru', 'zh']) {
    const presets = rolePresets(language);
    assert.equal(presets.length, 9);
    assert.equal(new Set(presets.map((entry) => entry.key)).size, 9);
    for (const entry of presets) {
      assert.notEqual(entry.name, '');
      assert.notEqual(entry.role, '');
      assert.notEqual(entry.prompt, '');
      assert.match(entry.name, new RegExp(`${entry.role} `));
    }
  }
});

test('role prompts are actually localized', () => {
  const ru = rolePresets('ru').find((entry) => entry.key === 'assistant');
  const en = rolePresets('en').find((entry) => entry.key === 'assistant');
  const zh = rolePresets('zh').find((entry) => entry.key === 'assistant');
  assert.notEqual(ru.name, en.name);
  assert.notEqual(ru.prompt, en.prompt);
  assert.notEqual(zh.prompt, en.prompt);
});

test('applying a preset replaces name/prompt and generates a fresh icon', () => {
  const preset = rolePreset('programmer', 'ru');
  const original = { id: 'a-1', name: 'Old', icon: 'old', prompt: 'old prompt', permission: 'workspace-write' };
  const applied = applyRolePreset(original, preset, () => 'new-icon');
  assert.equal(applied.name, 'Программист Иннокентий');
  assert.equal(applied.role, 'Программист');
  assert.equal(applied.icon, 'new-icon');
  assert.equal(applied.prompt, preset.prompt);
  assert.equal('aliases' in applied, false);
  assert.equal(applied.permission, original.permission);
});

test('final prompt UI uses plugin text, not the assembled host prompt', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(source, /value:\s*text/);
  assert.doesNotMatch(source, /value:\s*full\s*!==\s*null\s*&&\s*full\.available/);
});

test('role preset creates a new persona instead of mutating the selected one', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(source, /onChange\(\[\.\.\.list, next\]\)/);
  assert.match(source, /setSelected\(list\.length\)/);
});

test('persona toolbar has four rows and top-aligned save', () => {
  const page = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../src/client/styles.js', import.meta.url), 'utf8');
  assert.match(page, /da-persona-toolbar__row--primary/);
  assert.match(page, /da-persona-toolbar__row--list/);
  assert.match(page, /da-persona-toolbar__row--files/);
  assert.match(page, /da-persona-toolbar__row--save/);
  assert.match(styles, /\.da-persona-toolbar__row \{ align-items: stretch; display: flex; flex-direction: column;/);
  assert.match(styles, /\.da-role-preset-menu \{ position: relative;/);
  assert.match(page, /className: 'da-button da-button--icon da-button--square'/);
  assert.match(page, /aria-haspopup': 'menu'/);
  assert.doesNotMatch(page, /da-role-preset-control__icon/);
  assert.doesNotMatch(page, /<option/);
  assert.doesNotMatch(page, /iconButton\('↺', t\('common\.restore'/);
});
