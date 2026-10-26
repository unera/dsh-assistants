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
      assert.notEqual(entry.name, entry.role);
    }
  }
});

test('role presets use the exact requested localized names', () => {
  const expected = {
    ru: {
      programmer: 'Сергей Дебагов', reviewer: 'Душман Переделычев', critic: 'Эраст Помидоров',
      assistant: 'Мотя Принеси-Подай', architect: 'Святослав Облачный', teacher: 'Марья Валидоловна',
      analyst: 'Иннокентий Трендов', editor: 'Лев Сократов', proofreader: 'Запятослав Очепяткин'
    },
    zh: {
      programmer: '扣丁 (Kòu Dīng)', reviewer: '查错 (Chá Cuò)', critic: '不信 (Bù Xìn)', assistant: '没办法 (Méi Bànfǎ)', architect: '大版 (Dà Bǎn)',
      teacher: '听话 (Tīng Huà)', analyst: '算钱 (Suàn Qián)', editor: '改改 (Gǎi Gǎi)', proofreader: '点差 (Diǎn Chā)'
    },
    en: {
      programmer: 'Linus Blue-Screen', reviewer: 'Luke Warm-Approval', critic: 'Gordon Hate-All',
      assistant: 'Daisy Task-Overload', architect: 'Archie Texture', teacher: 'Grace Silence-Please',
      analyst: 'Anna Lysis', editor: 'Red Act', proofreader: 'Typo Killer'
    }
  };
  for (const [language, names] of Object.entries(expected)) {
    for (const [key, name] of Object.entries(names)) assert.equal(rolePreset(key, language).name, name);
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

test('all localized role presets expose the same fields and all nine keys', () => {
  const expectedFields = ['key', 'name', 'prompt', 'role'].sort();
  const expectedKeys = new Set(ROLE_PRESET_KEYS);
  for (const language of ['en', 'ru', 'zh']) {
    const presets = rolePresets(language);
    assert.deepEqual(presets.map((entry) => entry.key), ROLE_PRESET_KEYS, `${language} role order differs`);
    assert.equal(new Set(presets.map((entry) => entry.key)).size, 9, `${language} role keys are not unique`);
    assert.deepEqual(new Set(presets.map((entry) => entry.key)), expectedKeys, `${language} role set differs`);
    for (const entry of presets) {
      assert.deepEqual(Object.keys(entry).sort(), expectedFields, `${language}.${entry.key} fields differ`);
      for (const field of expectedFields) assert.equal(typeof entry[field], 'string', `${language}.${entry.key}.${field} is not a string`);
    }
  }
});

test('applying a preset replaces name/prompt and generates a fresh icon', () => {
  const preset = rolePreset('programmer', 'ru');
  const original = { id: 'a-1', name: 'Old', icon: 'old', prompt: 'old prompt', permission: 'workspace-write' };
  const applied = applyRolePreset(original, preset, () => 'new-icon');
  assert.equal(applied.name, 'Сергей Дебагов');
  assert.equal(applied.role, 'программист');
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

test('persona screen persists the preset role on both persona axes', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(source, /name: preset\.name,[\s\S]*role: preset\.role,[\s\S]*prompt: preset\.prompt/);
});

test('role preset creates a new persona instead of mutating the selected one', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(source, /onChange\(\[\.\.\.list, next\]\)/);
  assert.match(source, /setSelected\(list\.length\)/);
});

test('role menu shows only localized role labels', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(source, /presets\.map\(\(preset\)/);
  assert.match(source, /preset\.role/);
  assert.doesNotMatch(source, /preset\.name\)\)/);
});

test('persona details use an aliases hint and centered icon input', () => {
  const page = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../src/client/styles.js', import.meta.url), 'utf8');
  assert.match(page, /persona\.aliasesHint/);
  assert.doesNotMatch(page, /persona\.aliasesPlaceholder/);
  assert.match(page, /da-icon-input/);
  assert.match(styles, /\.da-icon-input \{ text-align: center; \}/);
});

test('persona list includes an explicitly different role', () => {
  const page = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(page, /role !== '' && role !== name/);
  assert.match(page, /\$\{name\} — \$\{role\}/);
});

test('delete is a localized text button in the save column', () => {
  const page = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  assert.match(page, /da-persona-toolbar__row--save[\s\S]*common\.remove/);
  assert.match(page, /da-button--delete/);
  assert.doesNotMatch(page, /primary'[\\s\\S]*common\.remove/);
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
