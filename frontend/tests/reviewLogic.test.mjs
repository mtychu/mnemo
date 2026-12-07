import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultExample, groupMeanings } from '../src/components/reviewLogic.ts'

test('Chinese meanings remain visible and local English meanings are the fallback', () => {
  const chinese = { key: 'zh', entry: { t: '貓', s: '貓', p: 'mao1', d: [], definitionLanguage: 'zh' }, definition: '動物' }
  const english = { key: 'en', entry: { t: '貓', s: '猫', p: 'mao1', d: [] }, definition: 'cat' }
  const groups = groupMeanings([chinese, english], ['unused AI result'])
  assert.deepEqual(groups.target, [chinese])
  assert.deepEqual(groups.english, [english])
  assert.deepEqual(groups.selectable, [chinese, english])
})

test('AI English fallback remains separate from target meanings and is selectable', () => {
  const chinese = { key: 'ai:zh:0', entry: null, definition: '貓科動物' }
  const groups = groupMeanings([chinese], ['cat'])
  assert.deepEqual(groups.target, [chinese])
  assert.deepEqual(groups.english, [{ key: 'ai:en:0', entry: null, definition: 'cat' }])
  assert.deepEqual(groups.selectable, [chinese, ...groups.english])
})

test('English fallback is selectable when no dictionary entry exists', () => {
  const groups = groupMeanings([], ['moldy'])
  assert.deepEqual(groups.target, [])
  assert.deepEqual(groups.localEnglish, [])
  assert.deepEqual(groups.selectable, [{ key: 'ai:en:0', entry: null, definition: 'moldy' }])
})

test('first example is selected only when both examples exist', () => {
  const examples = [{ sentence: '一。', translation: '' }, { sentence: '二。', translation: '' }]
  assert.equal(defaultExample(examples), 0)
  assert.equal(defaultExample([]), null)
  assert.equal(defaultExample(examples.slice(0, 1)), null)
})