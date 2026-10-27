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
  assert.match(rendered.text, /доступные ассистенты и пользователи/);
  assert.match(rendered.text, /Kesha \(ассистент; идентификатор: a-1; роль: assistant; дополнительные имена: helper\)/);
  assert.match(rendered.text, /Marish \(пользователь; идентификатор: u-1; роль: Marish; дополнительные имена: Marish\)/);
  assert.match(rendered.text, /Веди себя как личность из нижележащего описания/);
  assert.match(rendered.text, /# Запуск сабагентов/);
  assert.match(rendered.text, /Для запуска сабагента используй идентификатор/);
  assert.match(rendered.text, /\[Вставь сюда результат вызова persona_prompt\]/);
  assert.match(rendered.text, /# Действуй, как персона, описанная в этом разделе/);
  assert.match(rendered.text, /# Задание и правила/);
  assert.doesNotMatch(rendered.text, /only assistants|name, id, role, aliases|Insert/);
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
  assert.match(rendered.text, /# доступные ассистенты и пользователи/);
  assert.doesNotMatch(rendered.text, /# с кем ты общаешься|# о том, с кем ты общаешься|# дополнительные сведения/);
});

test('user without assistant keeps only user data and no persona directory', () => {
  const rendered = renderPrompt({
    user: { id: 'u-1', name: 'Marish', prompt: 'user prompt' },
    availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
    aboutUser: ['about'],
    forUser: ['for']
  });
  assert.doesNotMatch(rendered.text, /# Действуй как выбранная персона|# Запуск сабагентов|# доступные ассистенты|# кто ты/);
  assert.match(rendered.text, /# с кем ты общаешься/);
  assert.match(rendered.text, /user prompt|about|for/);
});

test('available assistants do not enable persona rules without assistant', () => {
  const rendered = renderPrompt({ availableAssistants: [{ id: 'a-1', name: 'Kesha' }] });
  assert.equal(rendered.text, '');
});

test('launch directory rules are localized in all supported languages', () => {
  const expected = {
    ru: ['# правила запуска сабагентов', '# Запуск сабагентов', '# Действуй, как персона, описанная в этом разделе', '# Задание и правила'],
    en: ['# Subagent launch rules', '# Launching subagents', '# Act as the persona described in this section', '# Task and rules'],
    zh: ['# 子代理启动规则', '# 启动子代理', '# 按本节描述的人格行事', '# 任务和规则']
  };
  for (const [language, headings] of Object.entries(expected)) {
    const rendered = renderPrompt({
      assistant: { id: 'a-1', name: 'Kesha' },
      availableAssistants: [{ id: 'a-1', name: 'Kesha' }],
      language,
      includeMemoryRules: false
    });
    for (const heading of headings) assert.ok(rendered.text.includes(heading), `${language}: ${heading}`);
    assert.doesNotMatch(rendered.text, /\{\{|\}\}|persona_prompt\(id\)/, `${language}: template syntax`);
    if (language === 'ru') {
      assert.match(rendered.text, /только ассистенты: имя, идентификатор, роль, дополнительные имена/);
      assert.doesNotMatch(rendered.text, /only assistants|name, id, role, aliases|Insert/);
    }
  }
});
