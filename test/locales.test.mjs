import test from 'node:test';
import assert from 'node:assert/strict';

import { DICTIONARIES, NS } from '../src/client/locales.js';
import { ALIASES_LINES, ID_LINES, NAME_LINES, ROLE_LINES, aliasesLines, idLines, nameLines, roleLines, renderPrompt } from '../lib/prompt.mjs';

const languages = Object.keys(DICTIONARIES);
const keysOf = (dict) => Object.keys(dict).sort();

test('the namespace is a plain id', () => {
  assert.match(NS, /^[a-z][a-z0-9-]*$/);
  assert.deepEqual(languages.sort(), ['en', 'ru', 'zh']);
});

test('every language has exactly the same keys', () => {
  const reference = keysOf(DICTIONARIES.en);
  for (const language of languages) {
    assert.deepEqual(keysOf(DICTIONARIES[language]), reference, `${language} keys differ from en`);
  }
});

test('no entry is empty and every entry is a string', () => {
  for (const language of languages) {
    for (const [key, value] of Object.entries(DICTIONARIES[language])) {
      assert.equal(typeof value, 'string', `${language}.${key} is not a string`);
      assert.notEqual(value.trim(), '', `${language}.${key} is empty`);
    }
  }
});

test('russian is actually translated where english is, not copied', () => {
  const latin = (value) => /^[\x00-\x7F]+$/.test(value);
  const copied = Object.keys(DICTIONARIES.en).filter(
    (key) =>
      // Channel names are proper nouns: Telegram stays Telegram in every language.
      !key.startsWith('transport.') &&
      latin(DICTIONARIES.en[key]) &&
      DICTIONARIES.en[key] === DICTIONARIES.ru[key]
  );
  // A handful of ids and symbols are legitimately the same in both languages.
  assert.ok(copied.length <= 3, `too many identical en/ru entries: ${copied.join(', ')}`);
});

test('composer refusal is localized as a plain no', () => {
  assert.equal(DICTIONARIES.en['composer.none'], 'none');
  assert.equal(DICTIONARIES.ru['composer.none'], 'нет');
  assert.equal(DICTIONARIES.zh['composer.none'], '无');
});

test('message keys referenced by the composer exist in all languages', () => {
  for (const key of ['composer.assistant', 'composer.user', 'composer.hint', 'common.none']) {
    for (const language of languages) {
      assert.ok(DICTIONARIES[language][key], `${language} misses ${key}`);
    }
  }
});

test('prompt identity and aliases locale tables have the same required shape', () => {
  const tables = { name: NAME_LINES, role: ROLE_LINES, aliases: ALIASES_LINES };
  for (const [kind, table] of Object.entries(tables)) {
    assert.deepEqual(Object.keys(table).sort(), ['en', 'ru', 'zh'], `${kind} locale set differs`);
    for (const language of ['en', 'ru', 'zh']) {
      assert.deepEqual(Object.keys(table[language]).sort(), ['assistant', 'user'], `${kind}.${language} identity keys differ`);
      assert.equal(typeof table[language].assistant, 'function');
      assert.equal(typeof table[language].user, 'function');
    }
  }
  assert.equal(typeof nameLines('ru').assistant, 'function');
  assert.equal(typeof roleLines('en').user, 'function');
  assert.equal(typeof aliasesLines('zh').assistant, 'function');
});

test('assistant id line exists in every language and is rendered after the role', () => {
  assert.deepEqual(Object.keys(ID_LINES).sort(), ['en', 'ru', 'zh']);
  for (const language of ['en', 'ru', 'zh']) {
    assert.equal(typeof ID_LINES[language].assistant, 'function');
    assert.match(ID_LINES[language].assistant('a-x1'), /a-x1/);
  }
  assert.equal(idLines('xx'), ID_LINES.ru);
  const text = renderPrompt({ assistant: { id: 'a-x1', name: 'Кеша', role: 'бро', prompt: '' } }).text;
  assert.match(text, /Твоя роль — бро\n\nТвой id — a-x1/);
});

test('an unknown locale can retain extra dictionary keys through the locale copy and fallback', () => {
  const extra = 'xx.extra.only';
  const extended = {
    ...DICTIONARIES,
    xx: { ...DICTIONARIES.en, [extra]: 'kept' }
  };
  assert.equal(extended.xx[extra], 'kept');
  assert.equal(extended.xx['persona.aliasesHint'], DICTIONARIES.en['persona.aliasesHint']);
  // Prompt wording follows the existing unknown-language fallback without mutating xx.
  assert.equal(nameLines('xx').assistant('Ada'), nameLines('ru').assistant('Ada'));
  assert.equal(roleLines('xx').user('helper'), roleLines('ru').user('helper'));
  assert.equal(aliasesLines('xx').assistant('Ada, Aда'), aliasesLines('ru').assistant('Ada, Aда'));
  assert.equal(extended.xx[extra], 'kept');
});
