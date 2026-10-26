import test from 'node:test';
import assert from 'node:assert/strict';

import { DICTIONARIES, NS } from '../src/client/locales.js';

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
