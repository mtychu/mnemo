import type { IDBPDatabase } from 'idb'
import { isDictionaryWord, type KnownWord } from './dictionary'
import type { CardUndoChange } from './cards'
import { tokenizeChinese } from '../api/anki'
import type { TargetLanguage } from '../languages'

const knownWordKey = (language: TargetLanguage, word: string) => `${language}:${word}`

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
  targetLanguage: TargetLanguage = 'zh',
): Promise<ExampleKnownWordsUndoChange> {
  const candidates = targetLanguage === 'zh' ? [...new Set(tokenizeChinese(sentence))] : []
    .filter(word => word !== targetWord)
  const valid = (await Promise.all(candidates.map(async word => await isDictionaryWord(db, word, targetLanguage) ? word : null)))
    .filter((word): word is string => Boolean(word))
  const existing = new Set(await db.getAllKeys('knownWordsV2'))
  const added: KnownWord[] = []
  const transaction = db.transaction('knownWordsV2', 'readwrite')
  for (const word of valid) {
    const storageKey = knownWordKey(targetLanguage, word)
    if (existing.has(storageKey)) continue
    const saved: KnownWord = {
      storageKey,
      word,
      simplified: word,
      traditional: word,
      targetLanguage,
      addedDate: new Date().toISOString(),
      source: 'example',
    }
    await transaction.store.add(saved)
    added.push(saved)
    existing.add(storageKey)
  }
  await transaction.done
  return { kind: 'example-known-batch', added }
}

export async function markKnownForReview(db: IDBPDatabase<any>, word: string, targetLanguage: TargetLanguage = 'zh'): Promise<KnownWordUndoChange> {
  const transaction = db.transaction('knownWordsV2', 'readwrite')
  const storageKey = knownWordKey(targetLanguage, word)
  const previous = await transaction.store.get(storageKey) as KnownWord | undefined
  const saved: KnownWord = {
    storageKey,
    word,
    simplified: word,
    traditional: word,
    targetLanguage,
    addedDate: new Date().toISOString(),
    source: 'review',
  }
  await transaction.store.put(saved)
  await transaction.done
  return { kind: 'known', word: storageKey, previous, saved }
}

export async function restoreReviewChange(db: IDBPDatabase<any>, change: ReviewChange): Promise<void> {
  if (change.kind === 'example-known-batch') {
    const transaction = db.transaction('knownWordsV2', 'readwrite')
    for (const word of change.added) {
      const current = await transaction.store.get(word.storageKey)
      if (current && JSON.stringify(current) === JSON.stringify(word)) await transaction.store.delete(word.storageKey)
    }
    await transaction.done
    return
  }
  const storeName = change.kind === 'known' ? 'knownWordsV2' : 'cards'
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