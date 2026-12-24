import type { IDBPDatabase } from 'idb'
import { isDictionaryWord, type KnownWord } from './dictionary'
import type { CardUndoChange } from './cards'
import { tokenizeChinese } from '../api/anki'

export interface KnownWordUndoChange {
  kind: 'known'
  word: string
  previous: KnownWord | undefined
  saved: KnownWord
}

export interface ExampleKnownWordsUndoChange {
  kind: 'example-known-batch'
  added: KnownWord[]
}

export type ReviewChange = KnownWordUndoChange | CardUndoChange | ExampleKnownWordsUndoChange

export async function markSelectedExampleWordsKnown(
  db: IDBPDatabase<any>,
  sentence: string,
  targetWord: string,
): Promise<ExampleKnownWordsUndoChange> {
  const candidates = [...new Set(tokenizeChinese(sentence))]
    .filter(word => word !== targetWord)
  const valid = (await Promise.all(candidates.map(async word => await isDictionaryWord(db, word) ? word : null)))
    .filter((word): word is string => Boolean(word))
  const existing = new Set(await db.getAllKeys('knownWords'))
  const added: KnownWord[] = []
  const transaction = db.transaction('knownWords', 'readwrite')
  for (const word of valid) {
    if (existing.has(word)) continue
    const saved: KnownWord = {
      word,
      simplified: word,
      traditional: word,
      addedDate: new Date().toISOString(),
      source: 'example',
    }
    await transaction.store.add(saved)
    added.push(saved)
    existing.add(word)
  }
  await transaction.done
  return { kind: 'example-known-batch', added }
}

export async function markKnownForReview(db: IDBPDatabase<any>, word: string): Promise<KnownWordUndoChange> {
  const transaction = db.transaction('knownWords', 'readwrite')
  const previous = await transaction.store.get(word) as KnownWord | undefined
  const saved: KnownWord = {
    word,
    simplified: word,
    traditional: word,
    addedDate: new Date().toISOString(),
    source: 'review',
  }
  await transaction.store.put(saved)
  await transaction.done
  return { kind: 'known', word, previous, saved }
}

export async function restoreReviewChange(db: IDBPDatabase<any>, change: ReviewChange): Promise<void> {
  if (change.kind === 'example-known-batch') {
    const transaction = db.transaction('knownWords', 'readwrite')
    for (const word of change.added) {
      const current = await transaction.store.get(word.word)
      if (current && JSON.stringify(current) === JSON.stringify(word)) await transaction.store.delete(word.word)
    }
    await transaction.done
    return
  }
  const storeName = change.kind === 'known' ? 'knownWords' : 'cards'
  const key = change.kind === 'known' ? change.word : change.id
  const transaction = db.transaction(storeName, 'readwrite')
  const current = await transaction.store.get(key)
  if (JSON.stringify(current) !== JSON.stringify(change.saved)) {
    await transaction.done
    throw new Error('Cannot undo: this record has changed since the review action.')
  }
  if (change.previous) {
    await transaction.store.put(change.previous)
  } else {
    await transaction.store.delete(key)
  }
  await transaction.done
}