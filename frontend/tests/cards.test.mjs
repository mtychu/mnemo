import assert from 'node:assert/strict'
import test from 'node:test'
import { createCardFromEntry, saveCard, saveCardWithUndo } from '../src/db/cards.ts'

test('one draft retains selected meanings and preferred example', async () => {
  const examples = [
    { sentence: '這個很便宜。', translation: '' },
    { sentence: '那個也很便宜。', translation: '' },
  ]
  const card = createCardFromEntry(
    { t: '便宜', s: '便宜', p: 'pian2 yi5', d: ['cheap', 'inexpensive'] },
    { examples, example: examples[1] },
  )
  let saved
  const db = {
    transaction: () => ({
      store: {
        index: () => ({ get: async () => undefined }),
        add: async value => { saved = value; return 7 },
      },
      done: Promise.resolve(),
    }),
  }
  assert.equal(await saveCard(db, card), 7)
  assert.deepEqual(saved.definitions, ['cheap', 'inexpensive'])
  assert.equal(saved.exampleSentence, examples[1].sentence)
  assert.equal(saved.examples.length, 2)
})

test('saving an existing draft preserves personal notes and review history', async () => {
  const existing = {
    id: 8, word: '貓', traditional: '貓', simplified: '猫', pinyin: 'mao1',
    definitions: ['cat'], language: 'zh', createdAt: '2020-01-01', reviewCount: 3,
    userNotes: 'Personal note', lastReviewed: '2025-01-01', nuanceTranslations: { zh: '原有說明' },
  }
  const card = createCardFromEntry({ t: '貓', s: '猫', p: 'mao1', d: ['cat', 'feline'] }, { nuanceTranslations: { en: 'English note' } })
  let saved
  const db = {
    transaction: () => ({
      store: {
        index: () => ({ get: async () => existing }),
        put: async value => { saved = value },
      },
      done: Promise.resolve(),
    }),
  }
  assert.equal(await saveCard(db, card), 8)
  assert.deepEqual(saved.definitions, ['cat', 'feline'])
  assert.equal(saved.userNotes, 'Personal note')
  assert.equal(saved.createdAt, '2020-01-01')
  assert.equal(saved.reviewCount, 3)
  assert.deepEqual(saved.nuanceTranslations, { en: 'English note', zh: '原有說明' })
})

test('saving a draft records its previous value for undo', async () => {
  const existing = {
    id: 8, word: '貓', traditional: '貓', simplified: '猫', pinyin: 'mao1',
    definitions: ['cat'], language: 'zh', createdAt: '2020-01-01', reviewCount: 3,
  }
  const card = createCardFromEntry({ t: '貓', s: '猫', p: 'mao1', d: ['feline'] })
  const db = {
    transaction: () => ({
      store: { index: () => ({ get: async () => existing }), put: async () => undefined },
      done: Promise.resolve(),
    }),
  }
  const change = await saveCardWithUndo(db, card)
  assert.deepEqual(change.previous, existing)
  assert.equal(change.id, 8)
  assert.deepEqual(change.saved.definitions, ['feline'])
})