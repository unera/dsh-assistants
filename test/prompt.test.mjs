import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_LIMIT,
  MEMORY_LIMIT,
  PERSONA_LIMIT,
  SECTION_TITLES,
  renderPrompt
} from '../lib/prompt.mjs';
import { aboutUserKey, forUserKey, kindOfTarget, memoriesFor, pairKeys } from '../lib/memory.mjs';
import { storeWith, stateWith } from './helpers.mjs';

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
  assert.match(text, /# Задание и правила\n\[Вставь сюда задание пользователя\]\n```/);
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
    '# доступные ассистенты и пользователи',
    '# Запуск сабагентов',
    '# о том, с кем ты общаешься, у тебя накоплена следующая инфа',
    '# дополнительные сведения о тебе в контексте этого пользователя',
    '# как вести память'
  ];
  const positions = titles.map((title) => text.indexOf(title));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  const directoryEnd = text.indexOf('# Запуск сабагентов');
  assert.equal(text.slice(text.indexOf('# доступные ассистенты и пользователи'), directoryEnd).includes('Для запуска сабагента'), false);
  assert.ok(text.indexOf('# Действуй как выбранная персона') < text.indexOf('assistant prompt'));
  const directoryStart = text.indexOf('# доступные ассистенты и пользователи');
  assert.match(text.slice(directoryStart), /# доступные ассистенты и пользователи\n\n- A/);
  assert.match(text, /# Запуск сабагентов\n\nДля запуска сабагента/);
  assert.ok(text.includes('```markdown\n# Действуй, как персона, описанная в этом разделе'));
  assert.ok(text.includes('# Задание и правила\n[Вставь сюда задание пользователя]\n```'));
});

test('localized launch rules keep their H1 outside the fenced template', () => {
  for (const [language, title, templateHeading] of [
    ['ru', '# Запуск сабагентов', '# Действуй, как персона, описанная в этом разделе'],
    ['en', '# Launching subagents', '# Act as the persona described in this section'],
    ['zh', '# 启动子代理', '# 按本节描述的人格行事']
  ]) {
    const { text } = renderPrompt({
      assistant: { id: 'a-1', name: 'A', prompt: 'prompt' },
      availableAssistants: [{ id: 'a-1', name: 'A' }],
      language
    });
    assert.ok(text.includes(`${title}\n\n`), `${language} launch title is a standalone H1`);
    assert.ok(text.includes(`\`\`\`markdown\n${templateHeading}`), `${language} template is fenced`);
    const missingPersonaRule = {
      ru: 'исчезновению во всех сессиях, включая родительскую',
      en: 'caused it to disappear from all sessions, including the parent session',
      zh: '导致 persona_prompt 从所有会话，包括父会话中消失'
    }[language];
    assert.ok(text.includes(missingPersonaRule), `${language} explains missing persona_prompt`);
    assert.match(text, /persona_prompt/);
    const gateRules = {
      ru: [
        'До любого вызова subagent_fork обязательно сначала успешно вызови persona_prompt',
        'Наличие host-сервиса subagentPersona, assistant ID или любого маркера не заменяет результат persona_prompt',
        'в этом ходе subagent_fork запрещён',
        'только в следующем ходе после явного согласия пользователя'
      ],
      en: [
        'Before any subagent_fork call, you MUST first successfully call persona_prompt',
        'The host subagentPersona service, an assistant ID, or any marker is not a persona_prompt result',
        'subagent_fork is forbidden in this turn',
        'only in the next turn after explicit user consent'
      ],
      zh: [
        '在任何 subagent_fork 调用之前，必须先使用选定的标识符成功调用 persona_prompt',
        'host 的 subagentPersona 服务、助手标识符或任何标记都不是 persona_prompt 的结果',
        '本轮禁止调用 subagent_fork',
        '只有在下一轮得到用户明确同意后'
      ]
    }[language];
    for (const rule of gateRules) assert.ok(text.includes(rule), `${language} strict gate: ${rule}`);
    assert.match(text, /persona_prompt[\s\S]*subagent_fork/);
  }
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

test('memoriesFor reads both buckets of the pair from the store', () => {
  const { store } = storeWith(stateWith());
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'про меня');
  store.addMemory(forUserKey('a-kesha', 'u-unera'), 'как отвечать');
  const memories = memoriesFor({
    store,
    resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(memories.aboutUser.map((row) => row.text), ['про меня']);
  assert.deepEqual(memories.forUser.map((row) => row.text), ['как отвечать']);
  store.stop();
});

test('a subagent with its own assistant reads the parent pair too, but not twice', () => {
  const { store } = storeWith(stateWith());
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'родительское знание');
  store.addMemory(aboutUserKey('a-ada', 'u-unera'), 'своё знание');

  const asSubagent = memoriesFor({
    store,
    resolved: { assistant: { id: 'a-ada' }, user: { id: 'u-unera' } },
    parent: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(asSubagent.parentAboutUser.map((row) => row.text), ['родительское знание']);
  assert.deepEqual(asSubagent.aboutUser.map((row) => row.text), ['своё знание']);

  const samePair = memoriesFor({
    store,
    resolved: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } },
    parent: { assistant: { id: 'a-kesha' }, user: { id: 'u-unera' } }
  });
  assert.deepEqual(samePair.parentAboutUser, [], 'the same pair is not repeated');
  store.stop();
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

test('a summary replaces the raw list in its section', () => {
  const rows = [{ text: 'факт 1' }, { text: 'факт 2' }];
  const raw = renderPrompt({ assistant: { name: 'Кеша', prompt: '' }, user: unera, aboutUser: rows });
  assert.match(raw.text, /- факт 1/);
  const summarised = renderPrompt({
    assistant: { name: 'Кеша', prompt: '' },
    user: unera,
    aboutUser: rows,
    aboutSummary: { text: 'Кеша знает, что фактов два.', count: 2 }
  });
  assert.match(summarised.text, /Кеша знает, что фактов два\./);
  assert.doesNotMatch(summarised.text, /- факт 1/, 'the raw rows are gone');
});

test('without a summary the raw list is still printed', () => {
  const rendered = renderPrompt({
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


test('the prompt carries a short guidance block about writing memory', () => {
  const rendered = renderPrompt({ assistant: { name: 'Кеша' } });
  assert.match(rendered.text, /# как вести память/);
  assert.match(rendered.text, /about-user/);
  assert.match(rendered.text, /for-this-user/);
  const memoryRules = rendered.text.slice(rendered.text.indexOf('# как вести память'));
  const lines = memoryRules.split('\n').filter((line) => line.startsWith('- '));
  assert.equal(lines.length, 0, 'the memory guidance is prose, not a bullet pile');
  const off = renderPrompt({ assistant: { name: 'Кеша' }, includeMemoryRules: false });
  assert.doesNotMatch(off.text, /как вести память/);
});
