import test from 'node:test';
import assert from 'node:assert/strict';

import { renderPrompt, SECTION_TITLES, DEFAULT_LIMIT } from '../lib/prompt.mjs';
import { aboutUserKey, forUserKey, kindOfTarget, memoriesFor, pairKeys } from '../lib/memory.mjs';
import { storeWith, stateWith } from './helpers.mjs';

const kesha = { id: 'a-kesha', name: 'Кеша', prompt: 'Ты Кеша.', notes: 'Любишь точность.' };
const unera = { id: 'u-unera', name: 'UNera', prompt: 'Имя: UNera.', facts: 'Программист.' };

test('four sections, in order, exactly as the spec says', () => {
  const { text } = renderPrompt({
    assistant: kesha,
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
  assert.match(text, /- любит короткие ответы/);
  assert.match(text, /- без списков/);
});

test('empty sections disappear instead of leaving bare headings', () => {
  const { text } = renderPrompt({ assistant: kesha, user: null, aboutUser: [], forUser: [] });
  assert.match(text, /# кто ты/);
  assert.doesNotMatch(text, /# с кем ты общаешься/);
  assert.doesNotMatch(text, /накоплена следующая инфа/);
});

test('nothing at all renders the empty string', () => {
  const { text } = renderPrompt({});
  assert.equal(text, '');
});

test('over the limit, the tail is dropped and the loss is reported', () => {
  const big = 'x'.repeat(DEFAULT_LIMIT);
  const { text, droppedSections, truncated } = renderPrompt({
    assistant: { ...kesha, prompt: big },
    user: unera,
    aboutUser: [{ text: 'a'.repeat(500) }],
    forUser: [{ text: 'b'.repeat(500) }],
    limit: 1500
  });
  assert.equal(truncated, true);
  assert.ok(droppedSections.length > 0);
  assert.ok(text.length <= 1500, `rendered ${text.length} chars`);
  assert.match(text, /# кто ты/, 'the persona survives, memory is what gets cut');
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
