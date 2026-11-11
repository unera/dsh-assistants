import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeAssistant, normalizeUser, normalizeState, effectiveRole, effectiveAliases } from '../lib/model.mjs';
import { renderPrompt } from '../lib/prompt.mjs';


test('both PersonaScreen forms expose role and aliases, with four vertical toolbar columns', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../src/client/styles.js', import.meta.url), 'utf8');
  assert.match(source, /persona\.role/);
  assert.match(source, /persona\.aliases/);
  assert.match(source, /isUserScreen/);
  assert.match(styles, /grid-template-columns: auto minmax\(150px, 1fr\) auto auto/);
  assert.match(styles, /\.da-persona-toolbar__row \{[^}]*flex-direction: column/);
  assert.match(styles, /\.da-persona-role-aliases \{[^}]*grid-template-columns: 2fr 3fr/);
  assert.match(styles, /\.da-persona-toolbar__row--primary > \.da-button[^}]*height: 30px/);
  assert.match(styles, /\.da-persona-toolbar__row--files > \.da-button[^}]*width: 30px/);
});

test('role and aliases keep explicit non-empty fields only', () => {
  const assistant = normalizeAssistant({ id: 'a-1', name: 'Kesha', role: '  Programmer ', aliases: ' coder, , developer, coder ' }).value;
  assert.equal(assistant.role, 'Programmer');
  assert.equal(assistant.aliases, 'coder, developer');
  const empty = normalizeAssistant({ id: 'a-2', name: 'Ada', role: ' ', aliases: ' , ' }).value;
  assert.equal('role' in empty, false);
  assert.equal('aliases' in empty, false);
});

test('effective role and aliases fall back to name without persistence', () => {
  const old = normalizeUser({ id: 'u-1', name: 'Marish' }).value;
  assert.equal(effectiveRole(old), 'Marish');
  assert.equal(effectiveAliases(old), 'Marish');
  assert.equal('role' in old, false);
  assert.equal('aliases' in old, false);
});

test('aliases accept a literal comma through the text input path', () => {
  const source = fs.readFileSync(new URL('../src/client/page.js', import.meta.url), 'utf8');
  const value = normalizeAssistant({ id: 'a-comma', name: 'Comma', aliases: 'foo, bar' }).value;
  assert.equal(value.aliases, 'foo, bar');
  assert.match(source, /inputMode: 'text'/);
  assert.match(source, /patchOptional\('aliases', e\.target\.value\)/);
  assert.doesNotMatch(source, /preventDefault\(\)/);
  assert.doesNotMatch(source, /onKeyDown/);
});

test('old personas without role fields remain valid', () => {
  const state = normalizeState({ version: 1, assistants: [{ id: 'a-1', name: 'Old', prompt: 'p' }], users: [], rules: { assistants: [], users: [] } });
  assert.equal(state.problems.length, 0);
  assert.deepEqual(state.value.assistants[0], { id: 'a-1', name: 'Old', icon: '', prompt: 'p' });
});

test('prompt includes directory and launch instruction', () => {
  const rendered = renderPrompt({
    assistant: { id: 'a-1', name: 'Kesha', role: 'assistant', aliases: 'helper' },
    user: { id: 'u-1', name: 'Marish' },
    availableAssistants: [{ id: 'a-1', name: 'Kesha', role: 'assistant', aliases: 'helper' }],
    availableUsers: [{ id: 'u-1', name: 'Marish' }],
    includeMemoryRules: false
  });
  assert.match(rendered.text, /# Список ассистентов и пользователей/);
  assert.match(rendered.text, /Kesha \(ассистент; id: a-1; роль: assistant; дополнительные имена: helper\)/);
  assert.match(rendered.text, /Marish \(пользователь; id: u-1; роль: Marish; дополнительные имена: Marish\)/);
  assert.match(rendered.text, /# Как запустить дочернего ассистента \(сабагент\)/);
  assert.match(rendered.text, /явно попросил запустить без ассистента/);
  assert.match(rendered.text, /запускаешь себя/);
  assert.doesNotMatch(rendered.text, /persona_prompt|# Действуй/);
});

test('empty session omits persona, directory, users, and memory', () => {
  const rendered = renderPrompt({
    availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
    availableUsers: [{ id: 'u-1', name: 'Marish' }],
    aboutUser: ['about'],
    forUser: ['for']
  });
  assert.equal(rendered.text, '');
  assert.equal(rendered.parts, undefined);
});

test('assistant without user keeps persona and directory but no user data', () => {
  const rendered = renderPrompt({
    assistant: { id: 'a-1', name: 'Kesha', prompt: 'assistant prompt' },
    availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
    availableUsers: [{ id: 'u-1', name: 'Marish' }],
    aboutUser: ['about'],
    forUser: ['for']
  });
  assert.match(rendered.text, /# кто ты/);
  assert.match(rendered.text, /# Список ассистентов и пользователей/);
  assert.doesNotMatch(rendered.text, /# с кем ты общаешься|# о том, с кем ты общаешься|# дополнительные сведения/);
});

test('user without assistant keeps only user data and no persona directory', () => {
  const rendered = renderPrompt({
    user: { id: 'u-1', name: 'Marish', prompt: 'user prompt' },
    availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
    aboutUser: ['about'],
    forUser: ['for']
  });
  assert.doesNotMatch(rendered.text, /# Как запустить дочернего ассистента|# кто ты/);
  assert.match(rendered.text, /# с кем ты общаешься/);
  assert.match(rendered.text, /user prompt|about|for/);
});

test('available assistants do not enable persona rules without assistant', () => {
  const rendered = renderPrompt({ availableAssistants: [{ id: 'a-1', name: 'Kesha' }] });
  assert.equal(rendered.text, '');
});

test('launch directory rules are localized in all supported languages', () => {
  const expected = {
    ru: ['# Список ассистентов и пользователей', '# Как запустить дочернего ассистента (сабагент)', 'Твой id — a-1'],
    en: ['# Assistants and users', '# How to launch a child assistant (subagent)', 'Your id is a-1'],
    zh: ['# 助手和用户列表', '# 如何启动子助手（子代理）', '你的 id 是 a-1']
  };
  for (const [language, lines] of Object.entries(expected)) {
    const rendered = renderPrompt({
      assistant: { id: 'a-1', name: 'Kesha' },
      availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
      language,
      includeMemoryRules: false
    });
    for (const line of lines) assert.ok(rendered.text.includes(line), `${language}: ${line}`);
    assert.doesNotMatch(rendered.text, /\{\{|\}\}|persona_prompt/, `${language}: template syntax or old gate`);
  }
});
