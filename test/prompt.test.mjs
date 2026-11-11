import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  AGENT_DIRECTORY_RULES,
  DEFAULT_LIMIT,
  MEMORY_LIMIT,
  PERSONA_LIMIT,
  SECTION_TITLES,
  continuationTitle,
  memoryRulesTitle,
  pairMemoryTitles,
  renderPrompt
} from '../lib/prompt.mjs';
import { aboutUserKey, forUserKey, kindOfTarget, memoriesFor, pairKeys } from '../lib/memory.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';

const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-mem-')), 'memory.sqlite');

const kesha = { id: 'a-kesha', name: 'Кеша', prompt: 'Ты Кеша. Любишь точность.' };
const unera = { id: 'u-unera', name: 'UNera', prompt: 'Имя: UNera.', facts: 'Программист.' };

test('four sections, in order, exactly as the spec says', () => {
  const { text } = renderPrompt({
    assistant: { ...kesha, prompt: 'Ты Кеша. Любишь точность.\n# Assistant-specific heading\nAssistant-specific text' },
    user: unera,
    aboutUser: [{ text: 'любит короткие ответы' }],
    forUser: [{ text: 'без списков' }]
  });
  const order = [
    SECTION_TITLES.assistant,
    SECTION_TITLES.user,
    SECTION_TITLES.aboutUser,
    SECTION_TITLES.forUser
  ].map((title) => text.indexOf(title));
  assert.ok(order.every((index) => index >= 0), 'every title is present');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'titles are in order');
  assert.match(text, /Ты Кеша\./);
  assert.match(text, /Любишь точность\./);
  assert.match(text, /# Assistant-specific heading/);
  assert.match(text, /Assistant-specific text/);
  assert.match(text, /- любит короткие ответы/);
  assert.match(text, /- без списков/);
});

test('assistant, user, directory, launch rules, and pair memory are separate ordered sections', () => {
  const { text } = renderPrompt({
    assistant: { id: 'a-1', name: 'A', prompt: 'assistant prompt' },
    user: { id: 'u-1', name: 'U', prompt: 'user prompt' },
    availableAssistants: [{ id: 'a-1', name: 'A' }],
    availableUsers: [{ id: 'u-1', name: 'U' }],
    aboutUser: [{ text: 'about marker' }],
    forUser: [{ text: 'for marker' }]
  });
  const titles = [
    '# кто ты',
    '# с кем ты общаешься',
    '# Список ассистентов и пользователей',
    '# Как запустить дочернего ассистента (сабагент)',
    '# Дополнительная информация о твоём собеседнике',
    '# Дополнительные правила',
    '# как вести память'
  ];
  const positions = titles.map((title) => text.indexOf(title));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(text, /# Список ассистентов и пользователей\n\n- A \(ассистент; id: a-1;/);
  assert.match(text, /# Как запустить дочернего ассистента \(сабагент\)\n\n1\. Определи, кого запускать:/);
  assert.doesNotMatch(text, /persona_prompt|```/);
});

test('launch rules are localized: fork takes no assistant, spawn takes an id or null', () => {
  for (const [language, directory, title, forkRefusal] of [
    ['ru', '# Список ассистентов и пользователей', '# Как запустить дочернего ассистента (сабагент)', /`assistant` у него не принимается/],
    ['en', '# Assistants and users', '# How to launch a child assistant (subagent)', /takes no `assistant`/],
    ['zh', '# 助手和用户列表', '# 如何启动子助手（子代理）', /不接受 `assistant`/]
  ]) {
    const { text } = renderPrompt({
      assistant: { id: 'a-1', name: 'A', prompt: 'prompt' },
      availableAssistants: [{ id: 'a-1', name: 'A' }],
      language
    });
    assert.ok(text.includes(`${directory}\n\n`), `${language} directory title`);
    assert.ok(text.includes(`${title}\n\n`), `${language} launch title`);
    // The fork carries no `assistant` any more, and the text must say so rather than
    // implying a choice the tool does not offer.
    assert.match(text, forkRefusal, `${language}: fork refuses an assistant`);
    assert.match(text, /`assistant: null`/, `${language}: null means no persona`);
    assert.doesNotMatch(text, /persona_prompt|\{\{|\}\}/, `${language}: no old gate, no template syntax`);
  }
});

test('pair-memory headings are localized with the prompt', () => {
  for (const language of ['ru', 'en', 'zh']) {
    const titles = pairMemoryTitles(language);
    const { text } = renderPrompt({
      assistant: kesha,
      user: unera,
      aboutUser: [{ text: 'about marker' }],
      forUser: [{ text: 'rule marker' }],
      includeMemoryRules: false,
      language
    });
    assert.ok(text.includes(titles.aboutUser), `${language} about-user title`);
    assert.ok(text.includes(titles.forUser), `${language} for-this-user title`);
    assert.match(text, /about marker/);
    assert.match(text, /rule marker/);
  }
});

test('the prompt ends with a localized continuation heading', () => {
  for (const language of ['ru', 'en', 'zh']) {
    const { text } = renderPrompt({ assistant: kesha, user: unera, language });
    assert.ok(text.trimEnd().endsWith(continuationTitle(language)), `${language} continuation is last`);
  }
  assert.equal(renderPrompt({ includeMemoryRules: false }).text, '');
});

test('pair-memory headings are present whenever both personas exist', () => {
  const { text } = renderPrompt({ assistant: kesha, user: unera, includeMemoryRules: false });
  assert.match(text, new RegExp(SECTION_TITLES.aboutUser));
  assert.match(text, new RegExp(SECTION_TITLES.forUser));
  assert.doesNotMatch(text, /накоплена следующая инфа|дополнительные сведения о тебе в контексте этого пользователя/);
});

test('empty sections disappear instead of leaving bare headings', () => {
  const { text } = renderPrompt({ assistant: kesha, user: null, aboutUser: [], forUser: [] });
  assert.match(text, /# кто ты/);
  assert.doesNotMatch(text, /# с кем ты общаешься/);
  assert.doesNotMatch(text, /накоплена следующая инфа/);
});

test('nothing at all renders the empty string', () => {
  // The guidance block is part of every real prompt; without it (and without any
  // persona) there is nothing to render at all.
  const { text } = renderPrompt({ includeMemoryRules: false });
  assert.equal(text, '');
  assert.equal(renderPrompt({}).text, '');
});

test('a 1900-character persona plus 5000 of memory keeps the persona whole', () => {
  const persona = 'п'.repeat(1800);
  const rendered = renderPrompt({ assistant: { name: 'Кеша', prompt: persona }, user: unera, aboutUser: [{ text: 'м'.repeat(5000) }] });
  assert.equal(rendered.text.includes(persona), true, 'the persona is untouched');
  assert.deepEqual(rendered.droppedSections, [], 'memory is measured, not "dropped"');
  assert.equal(rendered.budget.memoryTruncated, true);
  assert.equal(rendered.budget.personaTruncated, false);
  assert.ok(rendered.length <= DEFAULT_LIMIT);
});

test('a 2500-character persona is cut, and the memory stays', () => {
  const rendered = renderPrompt({ assistant: { name: 'Кеша', prompt: 'п'.repeat(2500) }, user: unera, aboutUser: [{ text: 'маркер-памяти' }] });
  assert.deepEqual(rendered.droppedSections, ['persona:truncated']);
  assert.equal(rendered.budget.personaTruncated, true);
  assert.equal(rendered.budget.memoryTruncated, false);
  assert.equal(rendered.text.includes('маркер-памяти'), true);
  assert.ok(rendered.text.length <= DEFAULT_LIMIT);
});

test('over the total limit, memory gives way and the personas stay', () => {
  const big = 'x'.repeat(PERSONA_LIMIT);
  const { text, droppedSections, truncated } = renderPrompt({
    assistant: { ...kesha, prompt: big },
    user: unera,
    aboutUser: [{ text: 'a'.repeat(2000) }],
    forUser: [{ text: 'b'.repeat(2000) }],
    limit: 2500
  });
  assert.equal(truncated, true);
  assert.equal(droppedSections.includes('memory'), false, 'memory loss is reported by numbers');
  assert.ok(text.length <= 2500, `rendered ${text.length} chars`);
  assert.match(text, /# кто ты/, 'the persona survives, memory is what gets cut');
});

test('personas are capped at 2000 and the memory is not touched', () => {
  const long = Array.from({ length: 600 }, (_, i) => `слово${i}.`).join(' ');
  const rendered = renderPrompt({
    assistant: { name: 'Кеша', prompt: long },
    user: unera,
    aboutUser: [{ text: 'факт-маркер' }]
  });
  assert.equal(rendered.truncated, true);
  assert.ok(rendered.droppedSections.includes('persona:truncated'));
  assert.match(rendered.text, /факт-маркер/, 'memory stays');
  // The persona itself stays inside its own 2000 budget; guidance is separate.
  assert.ok(rendered.budget.personaChars <= PERSONA_LIMIT, `persona ${rendered.budget.personaChars}`);
});

test('memory is capped at 4000 even when the personas are short', () => {
  const rows = Array.from({ length: 600 }, (_, i) => ({ text: `факт номер ${i}` }));
  const rendered = renderPrompt({ assistant: { name: 'Кеша' }, user: unera, aboutUser: rows });
  assert.equal(rendered.truncated, true);
  assert.ok(rendered.budget.memoryChars <= MEMORY_LIMIT, `memory ${rendered.budget.memoryChars}`);
  assert.ok(rendered.length <= DEFAULT_LIMIT, `rendered ${rendered.length}`);
  assert.doesNotMatch(rendered.text, /факт номер 599/);
});

test('the whole section never exceeds the configured cap', () => {
  const rows = Array.from({ length: 800 }, (_, i) => ({ text: `факт ${i}` }));
  const rendered = renderPrompt({ assistant: { name: 'Кеша', prompt: 'x'.repeat(1900) }, user: unera, aboutUser: rows });
  assert.ok(rendered.length <= DEFAULT_LIMIT, `rendered ${rendered.length}`);
});

test('own pair memory comes after the parent pair, so it reads as weightier', () => {
  const { text } = renderPrompt({
    assistant: kesha,
    user: unera,
    parentAboutUser: [{ text: 'из родителя' }],
    aboutUser: [{ text: 'из субагента' }]
  });
  assert.ok(text.indexOf('из родителя') < text.indexOf('из субагента'));
});

test('memory keys are the pair, both directions, with the documented spelling', () => {
  assert.equal(aboutUserKey('a-kesha', 'u-unera'), 'au:a-kesha:u-unera');
  assert.equal(forUserKey('a-kesha', 'u-unera'), 'ua:u-unera:a-kesha');
  assert.deepEqual(pairKeys(null, 'u-unera'), { about: null, forUser: null });
});

test('the tool target maps to a bucket, and an unknown target does not', () => {
  assert.equal(kindOfTarget(undefined), 'au');
  assert.equal(kindOfTarget('about-user'), 'au');
  assert.equal(kindOfTarget('for-this-user'), 'ua');
  assert.equal(kindOfTarget('something-else'), null);
});

test('memoriesFor reads both buckets of the pair from the SQLite store', () => {
  const memoryStore = createMemoryStore({ file: tempDb() });
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'про меня' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-kesha', userId: 'u-unera', text: 'как отвечать' });
  const memories = memoriesFor({
    memoryStore,
    resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(memories.aboutUser.map((row) => row.text), ['про меня']);
  assert.deepEqual(memories.forUser.map((row) => row.text), ['как отвечать']);
  memoryStore.close();
});

test('au is shared by user; a subagent adds the parent ua rules without duplicating facts', () => {
  const memoryStore = createMemoryStore({ file: tempDb() });
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'знание Кеши' });
  memoryStore.save({ bucket: 'au', assistantId: 'a-ada', userId: 'u-unera', text: 'знание Ады' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-kesha', userId: 'u-unera', text: 'правило Кеши' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-ada', userId: 'u-unera', text: 'правило Ады' });

  const asSubagent = memoriesFor({
    memoryStore,
    resolved: { assistant: { id: 'a-ada' }, user: { id: 'u-unera' } },
    parent: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(asSubagent.aboutUser.map((row) => row.text).sort(), ['знание Ады', 'знание Кеши']);
  assert.deepEqual(asSubagent.parentAboutUser, [], 'facts are shared, not repeated');
  assert.deepEqual(asSubagent.forUser.map((row) => row.text), ['правило Ады']);
  assert.deepEqual(asSubagent.parentForUser.map((row) => row.text), ['правило Кеши']);

  const samePair = memoriesFor({
    memoryStore,
    resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } },
    parent: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(samePair.parentForUser, [], 'the same pair is not repeated');
  memoryStore.close();
});

test('the name is a field of its own, printed once before the text', () => {
  const rendered = renderPrompt({ assistant: { name: 'Кеша', prompt: 'Ты помощник.' } });
  assert.equal(rendered.text.match(/Твоё имя — Кеша/g).length, 1);
  assert.match(rendered.text, /Твоё имя — Кеша\n\nТвоя роль — Кеша\n\nТы помощник\./);

  const user = renderPrompt({ user: { name: 'UNera', prompt: 'Программист.' } });
  assert.equal(user.text.match(/Имя — UNera/g).length, 1);
  assert.match(user.text, /Имя — UNera\n\nРоль — UNera\n\nПрограммист\./);
});

test('name and effective role lines are localized and precede each persona prompt', () => {
  const ru = renderPrompt({
    assistant: { name: 'Сергей Дебагов', role: 'программист', aliases: 'Серёга, дебаггер', prompt: 'Пиши код.' },
    user: { name: 'UNera', role: 'читатель', aliases: 'читатель, автор', prompt: 'Задавай вопросы.' }
  });
  assert.match(ru.text, /Твоё имя — Сергей Дебагов\n\nТвоя роль — программист\n\nДополнительные имена — Серёга, дебаггер\n\nПиши код\./);
  assert.match(ru.text, /Имя — UNera\n\nРоль — читатель\n\nДополнительные имена — читатель, автор\n\nЗадавай вопросы\./);

  const en = renderPrompt({ assistant: { name: 'Linus Blue-Screen', role: 'programmer', prompt: 'Code.' }, language: 'en' });
  assert.match(en.text, /Your name is Linus Blue-Screen\n\nYour role is programmer\n\nCode\./);
  const zh = renderPrompt({ assistant: { name: '扣丁', role: '程序员', prompt: '编码。' }, language: 'zh' });
  assert.match(zh.text, /你的名字是 扣丁\n\n你的角色是 程序员\n\n编码。/);
});

test('an empty name prints no line at all', () => {
  const assistant = renderPrompt({ assistant: { name: '  ', prompt: 'Ты помощник.' } });
  assert.doesNotMatch(assistant.text, /Твоё имя/);
  assert.match(assistant.text, /Ты помощник\./);

  const user = renderPrompt({ user: { name: '', prompt: '' }, includeMemoryRules: false });
  assert.equal(user.text, '', 'nothing left to render');
});

test('two assistants with the same prompt differ by name — Кеша and Ада', () => {
  const prompt = 'Ты помощник.';
  const kesha = renderPrompt({ assistant: { name: 'Кеша', prompt } });
  const ada = renderPrompt({ assistant: { name: 'Ада', prompt } });
  assert.notEqual(kesha.text, ada.text, 'the prompt alone must not be the only difference');
  assert.match(kesha.text, /Кеша/);
  assert.match(ada.text, /Ада/);
  assert.doesNotMatch(kesha.text, /Ада/);
  assert.doesNotMatch(ada.text, /Кеша/);
});

test('the name line is translated, ru by default', () => {
  assert.match(renderPrompt({ assistant: { name: 'X', prompt: '' } }).text, /Твоё имя — X/);
  assert.match(renderPrompt({ assistant: { name: 'X', prompt: '' }, language: 'en' }).text, /Your name is X/);
  assert.match(renderPrompt({ assistant: { name: 'X', prompt: '' }, language: 'zh' }).text, /你的名字是 X/);
  assert.match(renderPrompt({ assistant: { name: 'X', prompt: '' }, language: 'xx' }).text, /Твоё имя — X/);
});


test('the renderer no longer has a subagent note', () => {
  const withOption = renderPrompt({ assistant: { name: 'Кеша', prompt: 'x' }, subagentOf: 'Ада' });
  assert.doesNotMatch(withOption.text, /субагент/);
});

test('raw rows stay in the prompt when a stored summary exists', () => {
  const rows = [{ text: 'факт 1' }, { text: 'факт 2' }];
  const rendered = renderPrompt({
    assistant: { name: 'Кеша', prompt: '' },
    user: unera,
    aboutUser: rows,
    aboutSummary: { text: 'Кеша знает, что фактов два.', count: 2 }
  });
  assert.match(rendered.text, /- факт 1/);
  assert.match(rendered.text, /- факт 2/);
  assert.doesNotMatch(rendered.text, /Кеша знает, что фактов два\./);
});

test('without a summary the raw list is still printed', () => {
  const rendered = renderPrompt({
    assistant: { name: 'Кеша' },
    user: { name: 'UNera' },
    forUser: [{ text: 'без воды' }],
    forSummary: { text: '   ', count: 0 }
  });
  assert.match(rendered.text, /- без воды/);
});

test('an empty bucket renders no memory section at all', () => {
  const rendered = renderPrompt({
    assistant: { name: 'Кеша' },
    aboutSummary: { text: '', count: 0 },
    aboutUser: []
  });
  assert.doesNotMatch(rendered.text, /накоплена следующая инфа/);
});


test('memory guidance is localized and names both pair-memory targets', () => {
  for (const language of ['ru', 'en', 'zh']) {
    const rendered = renderPrompt({ assistant: { name: 'Кеша' }, language });
    assert.match(rendered.text, new RegExp(memoryRulesTitle(language)));
    assert.match(rendered.text, /about-user/);
    assert.match(rendered.text, /for-this-user/);
  }
  const russian = renderPrompt({ assistant: { name: 'Кеша' } }).text;
  assert.match(russian, /Записи делай максимально коротко\. Одна запись — одна мысль\./);
  assert.match(russian, /Только то, что пригодится позже\./);
  const off = renderPrompt({ assistant: { name: 'Кеша' }, includeMemoryRules: false });
  assert.doesNotMatch(off.text, /как вести память/);
});

test('the launch rules keep their lists readable: blank line, then bullets', () => {
  // A nested list glued to the line above renders as one long paragraph in the prompt.
  for (const language of ['ru', 'en', 'zh']) {
    const rules = AGENT_DIRECTORY_RULES[language];
    // Chinese ends the line with a full-width colon, so accept both.
    assert.match(rules, /^1\.[^\n]*[:：]\n\n {3}- /m, `${language}: blank line before the first nested list`);
    assert.match(rules, /^2\.[^\n]*[:：]\n\n {3}- /m, `${language}: blank line before the second nested list`);
    assert.doesNotMatch(rules, /^2\.[0-9]/m, `${language}: no 2.1/2.2 numbering`);
  }
});
