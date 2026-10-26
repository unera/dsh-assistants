import test from 'node:test';
import assert from 'node:assert/strict';

import { OWN_SECTION, createFullPromptPreview } from '../lib/fullPrompt.mjs';

function serviceWith(sections) {
  return {
    assemble: async () => ({ sections, contexts: [], tools: [] })
  };
}

test('the preview joins every assembled section, in order', async () => {
  const preview = createFullPromptPreview({
    resolveService: () => serviceWith([
      { name: 'harness:identity', text: 'ты модель' },
      { name: 'profiles:persona', text: 'персона профиля' },
      { name: OWN_SECTION, text: 'наша секция' }
    ])
  });
  const answer = await preview.build();
  assert.equal(answer.available, true);
  assert.equal(answer.text, 'ты модель\n\nперсона профиля\n\nнаша секция');
  assert.deepEqual(answer.sections.map((section) => section.name), [
    'harness:identity',
    'profiles:persona',
    OWN_SECTION
  ]);
  assert.equal(answer.ours.length, 'наша секция'.length);
});

test('empty sections are skipped and reported by name', async () => {
  const preview = createFullPromptPreview({
    resolveService: () => serviceWith([
      { name: 'a', text: 'первое' },
      { name: 'b', text: '' },
      { name: OWN_SECTION, text: 'наше' }
    ])
  });
  const answer = await preview.build();
  assert.deepEqual(answer.sections.map((section) => section.name), ['a', OWN_SECTION]);
});

test('without the service the preview says so', async () => {
  const preview = createFullPromptPreview({ resolveService: () => null });
  assert.deepEqual(await preview.build(), { available: false, error: 'system-prompt-unavailable' });
});

test('a throwing assemble is reported with its message', async () => {
  const preview = createFullPromptPreview({
    resolveService: () => ({
      assemble: async () => {
        throw new Error('providers need an agent');
      }
    })
  });
  const answer = await preview.build({});
  assert.equal(answer.available, false);
  assert.equal(answer.error, 'assemble-failed');
  assert.equal(answer.message, 'providers need an agent');
});

test('an assembly with no text is not a preview', async () => {
  const preview = createFullPromptPreview({ resolveService: () => serviceWith([{ name: 'a', text: '' }]) });
  assert.equal((await preview.build()).error, 'empty-assembly');
});

test('our own render is inserted after the persona blocks, marked as ours', async () => {
  const preview = createFullPromptPreview({
    resolveService: () => serviceWith([
      { name: 'harness:identity', text: 'ты модель' },
      { name: 'deployment:persona-prefix', text: 'персона профиля' },
      { name: 'memory-guide', text: 'про память' }
    ])
  });
  const answer = await preview.build({}, { text: 'НАША СЕКЦИЯ', name: OWN_SECTION, order: 120 });
  assert.equal(answer.available, true);
  assert.equal(answer.inserted, true);
  assert.equal(answer.placedAfter, 'deployment:persona-prefix');
  assert.deepEqual(answer.sections.map((section) => section.name), [
    'harness:identity',
    'deployment:persona-prefix',
    OWN_SECTION,
    'memory-guide'
  ]);
  assert.equal(answer.sections[2].ours, true);
  assert.match(answer.text, /персона профиля\n\nНАША СЕКЦИЯ\n\nпро память/);
  assert.equal(answer.ours.length, 'НАША СЕКЦИЯ'.length);
  assert.equal(answer.total, answer.text.length);
});

test('without an anchor our section still lands in the prompt', async () => {
  const preview = createFullPromptPreview({
    resolveService: () => serviceWith([{ name: 'memory-guide', text: 'про память' }])
  });
  const answer = await preview.build({}, { text: 'НАШЕ' });
  assert.deepEqual(answer.sections.map((section) => section.name), [OWN_SECTION, 'memory-guide']);
  assert.equal(answer.placedAfter, null);
});
