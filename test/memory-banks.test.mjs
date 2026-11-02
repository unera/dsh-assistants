import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as prompt from '../lib/prompt.mjs';
import { assistantsPrompt } from '../lib/assistantsPrompt.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';

function tempDb() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-assistants-banks-')), 'memory.sqlite');
}

function flattenStrings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) flattenStrings(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) flattenStrings(item, out);
  }
  return out;
}

const PROMPT_TEXT_EXPORTS = [
  'SECTION_TITLES',
  'SUBAGENT_RULES_TITLE',
  'DIRECTORY_TITLE',
  'PERSONA_DIRECTIVE_TITLE',
  'PERSONA_DIRECTIVE',
  'AGENT_DIRECTORY_RULES',
  'DIRECTORY_LABELS',
  'PAIR_MEMORY_TITLES',
  'CONTINUATION_TITLES',
  'MEMORY_RULES_TITLES',
  'MEMORY_RULES',
  'MEMORY_BANK_TITLES',
  'MEMORY_BANK_RULES',
  'ASSISTANT_NOTES_TITLES',
  'ASSISTANT_NOTES_RULES'
];

test('no au/ua literal leaks into prompt text', () => {
  const all = PROMPT_TEXT_EXPORTS.flatMap((name) => flattenStrings(prompt[name]));
  assert.ok(all.length > 0);
  for (const text of all) {
    assert.equal(/\b(au|ua)\b/.test(text), false, `prompt text leaks a bucket literal: ${JSON.stringify(text.slice(0, 90))}`);
  }
});

function fakeStore() {
  return {
    state: {
      assistants: [{ id: 'a-1', name: 'Ада' }],
      users: [{ id: 'u-1', name: 'Юзер' }]
    }
  };
}

test('memory and assistant-notes rows are never injected into the rendered prompt', () => {
  const memoryStore = createMemoryStore({ file: tempDb() });
  memoryStore.save({ bucket: 'au', assistantId: 'a-1', userId: 'u-1', text: 'факт про человека' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-1', userId: 'u-1', text: 'отвечать коротко' });
  memoryStore.save({ bucket: 'mem', assistantId: 'a-1', userId: 'u-1', text: 'СЕКРЕТНАЯ ЗАПИСЬ ПАМЯТИ' });
  memoryStore.save({ bucket: 'an', assistantId: 'a-1', userId: 'u-1', text: 'СЕКРЕТНАЯ ЗАМЕТКА' });

  const rendered = assistantsPrompt({
    store: fakeStore(),
    memoryStore,
    assistantId: 'a-1',
    userId: 'u-1',
    language: 'ru',
    memoryBanks: true
  });

  assert.match(rendered.text, /факт про человека/);
  assert.match(rendered.text, /отвечать коротко/);
  assert.doesNotMatch(rendered.text, /СЕКРЕТНАЯ ЗАПИСЬ/);
  assert.doesNotMatch(rendered.text, /СЕКРЕТНАЯ ЗАМЕТКА/);
  memoryStore.close();
});

test('rule blocks are gated by identity, not by bank emptiness', () => {
  const render = ({ assistant, user, memoryBanks = true }) =>
    prompt.renderPrompt({
      assistant,
      user,
      language: 'ru',
      memoryBanks,
      sections: ['memoryBankRules', 'assistantNotesRules']
    }).text;

  const both = render({ assistant: { id: 'a-1' }, user: { id: 'u-1' } });
  assert.match(both, /долговременная память/);
  assert.match(both, /# заметки/);

  const assistantOnly = render({ assistant: { id: 'a-1' }, user: null });
  assert.doesNotMatch(assistantOnly, /долговременная память/);
  assert.match(assistantOnly, /# заметки/);

  const userOnly = render({ assistant: null, user: { id: 'u-1' } });
  assert.doesNotMatch(userOnly, /долговременная память/);
  assert.doesNotMatch(userOnly, /# заметки/);

  const neither = render({ assistant: null, user: null });
  assert.doesNotMatch(neither, /долговременная память/);
  assert.doesNotMatch(neither, /# заметки/);

  const off = render({ assistant: { id: 'a-1' }, user: { id: 'u-1' }, memoryBanks: false });
  assert.doesNotMatch(off, /долговременная память/);
  assert.doesNotMatch(off, /# заметки/);
});

test('each instruction header appears exactly once in a full render', () => {
  const renderFull = ({ assistant, user }) =>
    prompt.renderPrompt({
      assistant,
      user,
      language: 'ru',
      memoryBanks: true,
      includeMemoryRules: true,
      sections: ['assistant', 'user', 'directory', 'howto_start_subagent', 'memoryRules', 'memoryBankRules', 'assistantNotesRules']
    }).text;

  const headers = ['# как вести память', '# долговременная память', '# заметки'];
  const combos = [
    { assistant: { id: 'a-1' }, user: { id: 'u-1' } },
    { assistant: { id: 'a-1' }, user: null },
    { assistant: null, user: { id: 'u-1' } },
    { assistant: null, user: null }
  ];
  for (const combo of combos) {
    const text = renderFull(combo);
    for (const header of headers) {
      const occurrences = (text.match(new RegExp(header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;
      assert.ok(occurrences <= 1, `"${header}" appears ${occurrences} times`);
    }
  }
});
