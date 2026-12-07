import assert from 'node:assert/strict'
import test from 'node:test'
import { markKnownForReview, restoreReviewChange } from '../src/db/reviewUndo.ts'

function makeDb(initialKnown = [], initialCards = []) {
  const stores = {
    knownWords: new Map(initialKnown.map(value => [value.word, value])),
    cards: new Map(initialCards.map(value => [value.id, value])),
  }
  return {
    stores,
    transaction: name => ({
      store: {
        get: async key => stores[name].get(key),
        put: async value => stores[name].set(name === 'cards' ? value.id : value.word, value),
        delete: async key => stores[name].delete(key),
      },
      done: Promise.resolve(),
    }),
  }
}

test('undo removes a newly known word and restores a previous one', async () => {
  const previous = { word: '貓', traditional: '貓', simplified: '猫', addedDate: '2020', source: 'anki' }
  const db = makeDb([previous])
  const added = await markKnownForReview(db, '狗')
  await restoreReviewChange(db, added)
  assert.equal(db.stores.knownWords.has('狗'), false)
  const updated = await markKnownForReview(db, '貓')
  await restoreReviewChange(db, updated)
  assert.deepEqual(db.stores.knownWords.get('貓'), previous)
})

test('undo removes a new card or restores an existing draft', async () => {
  const previous = { id: 1, word: '貓', definitions: ['cat'], userNotes: 'keep' }
  const saved = { id: 1, word: '貓', definitions: ['feline'], userNotes: 'keep' }
  const created = { id: 2, word: '狗', definitions: ['dog'] }
  const db = makeDb([], [saved, created])
  await restoreReviewChange(db, { kind: 'card', id: 1, previous, saved })
  await restoreReviewChange(db, { kind: 'card', id: 2, previous: undefined, saved: created })
  assert.deepEqual(db.stores.cards.get(1), previous)
  assert.equal(db.stores.cards.has(2), false)
})

test('undo refuses to overwrite a newer change', async () => {
  const saved = { word: '貓', traditional: '貓', simplified: '貓', addedDate: '2024', source: 'review' }
  const newer = { ...saved, source: 'anki' }
  const db = makeDb([newer])
  await assert.rejects(restoreReviewChange(db, { kind: 'known', word: '貓', previous: undefined, saved }), /changed/)
  assert.deepEqual(db.stores.knownWords.get('貓'), newer)
})