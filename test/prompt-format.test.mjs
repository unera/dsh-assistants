import test from 'node:test'
import assert from 'node:assert/strict'

import { demoteHeadings, wrapPersonaSwitch } from '../lib/prompt.mjs'

test('the persona switch demotes headings and closes before the task', () => {
  const persona = '# кто ты\n\nТекст персоны.\n\n## Правила\n\n- пункт\n\n```\n# это код\n```\n'
  const wrapped = wrapPersonaSwitch(persona, 'ru')
  assert.match(wrapped, /^# Важно\n\nДалее действуй, как ассистент из следующего определения\./)
  assert.match(wrapped, /\n## кто ты\n/, 'level-1 heading becomes level 2')
  assert.match(wrapped, /\n### Правила\n/, 'level-2 heading becomes level 3')
  assert.match(wrapped, /```\n# это код\n```/, 'fenced code is untouched')
  assert.match(wrapped, /\n# Далее$/, 'the block closes and hands back to the task')
  assert.equal(demoteHeadings('###### six'), '###### six', 'level 6 cannot go deeper')
  assert.equal(wrapPersonaSwitch('', 'ru'), '')
  assert.equal(wrapPersonaSwitch('   ', 'ru'), '')
  // The root persona sits in the system prompt, so the block names the winner.
  const named = wrapPersonaSwitch('# кто ты', 'ru', { name: 'Душман Переделычев' })
  assert.match(named, /Ты — Душман Переделычев\. Имя в системном промпте не твоё/)
  assert.match(wrapPersonaSwitch('# кто ты', 'en', { name: 'Dushman' }), /You are Dushman\. The name in the system prompt is not yours/)
  // No name, no line: an empty name must not render "Ты — ."
  assert.doesNotMatch(wrapPersonaSwitch('# кто ты', 'ru', { name: '  ' }), /Ты —/)
})

test('the switch speaks the session language', () => {
  assert.match(wrapPersonaSwitch('# кто ты', 'en'), /^# Important\n\nFrom here on, act as the assistant/)
  assert.match(wrapPersonaSwitch('# кто ты', 'zh'), /^# 重要/)
})

test('headings inside fences stay untouched even with several fences', () => {
  const text = '# один\n```\n# два\n```\n# три\n~~~\n# четыре\n~~~\n# пять\n'
  const demoted = demoteHeadings(text)
  assert.match(demoted, /^## один$/m)
  assert.match(demoted, /^# два$/m)
  assert.match(demoted, /^## три$/m)
  assert.match(demoted, /^# четыре$/m)
  assert.match(demoted, /^## пять$/m)
})

test('the card footer does not turn into a second closing heading', () => {
  const wrapped = wrapPersonaSwitch('# кто ты\n\nТекст.\n\n# Далее\n', 'ru', { name: 'Душман' })
  assert.doesNotMatch(wrapped, /## Далее/, 'the card footer is stripped before demotion')
  assert.equal((wrapped.match(/# Далее/g) ?? []).length, 1, 'exactly one closing heading')
  assert.match(wrapped, /\n# Далее$/)
})

test('the switch names who started the task', () => {
  const block = wrapPersonaSwitch('# кто ты', 'ru', {
    name: 'Сергей Дебагов',
    launcher: { name: 'Душман Переделычев', id: 'a-obu7ph' }
  })
  assert.match(block, /Ты — Сергей Дебагов\. Имя в системном промпте не твоё\./)
  assert.match(block, /Тебя запустил Душман Переделычев \(a-obu7ph\) — другой ассистент\./)
  // Without a launcher the line is absent rather than empty.
  assert.doesNotMatch(wrapPersonaSwitch('# кто ты', 'ru', { name: 'Сергей Дебагов' }), /Тебя запустил/)
  assert.match(wrapPersonaSwitch('# кто ты', 'en', { name: 'X', launcher: { name: 'Y', id: 'z' } }), /You were started by Y \(z\) — another assistant\./)
})

test('the block names the interlocutor, so the launcher is not mistaken for the person', () => {
  const block = wrapPersonaSwitch('# кто ты', 'ru', {
    name: 'Душман Переделычев',
    launcher: { name: 'Кеша', id: 'a-d85lp1' },
    person: { name: 'UNera', id: 'u-pg6buw' }
  })
  assert.match(block, /Твой собеседник — UNera \(u-pg6buw\)\./)
  assert.match(block, /Тебя запустил Кеша \(a-d85lp1\) — другой ассистент\./)
  // With no person (an unresolved user) the line is absent rather than wrong.
  assert.doesNotMatch(wrapPersonaSwitch('# кто ты', 'ru', { name: 'X', launcher: { name: 'Y', id: 'z' } }), /Твой собеседник/)
  // Same name as the launcher: no "it is not the one who started you" note.
  const same = wrapPersonaSwitch('# кто ты', 'ru', { name: 'X', launcher: { name: 'UNera', id: 'u' }, person: { name: 'UNera', id: 'u' } })
  assert.doesNotMatch(same, /другой ассистент/)
  // Aliases ride along with the id: the person is named the way the prompt names it.
  const aliased = wrapPersonaSwitch('# кто ты', 'ru', { name: 'X', person: { name: 'UNera', aliases: ['Dmitry'], id: 'u-pg6buw' } })
  assert.match(aliased, /Твой собеседник — UNera \(Dmitry, u-pg6buw\)\./)
})
