import type { IDBPDatabase } from 'idb'
import type { KnownWord } from './dictionary'
import type { CardUndoChange } from './cards'

export interface KnownWordUndoChange {
  kind: 'known'
  word: string
  previous: KnownWord | undefined
  saved: KnownWord
}

export type ReviewChange = KnownWordUndoChange | CardUndoChange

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