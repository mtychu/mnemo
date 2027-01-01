import type { IDBPDatabase } from 'idb'
import type { TargetLanguage } from '../languages'

export interface ReviewQueueWord {
  word: string
  context: string
  exampleSentence?: string
  importOrigin?: 'file' | 'component' | 'anki' | 'text-analysis'
}

export interface ReviewQueueSnapshot {
  words: ReviewQueueWord[]
  currentIndex: number
  alreadyKnownCount?: number
  targetLanguage?: TargetLanguage
}

function queueKey(targetLanguage: TargetLanguage): string {
  return targetLanguage === 'zh' ? 'reviewQueue' : `reviewQueue:${targetLanguage}`
}

export async function loadReviewQueue(db: IDBPDatabase<any>, targetLanguage: TargetLanguage = 'zh'): Promise<ReviewQueueSnapshot | null> {
  const stored = await db.get('meta', queueKey(targetLanguage)) as string | undefined
  if (!stored) return null
  try {
    const parsed = JSON.parse(stored) as ReviewQueueSnapshot
    if (!Array.isArray(parsed.words) || !parsed.words.every(item =>
      item && typeof item.word === 'string' && typeof item.context === 'string'
    )) return null
    const currentIndex = Math.min(
      Math.max(0, Number.isInteger(parsed.currentIndex) ? parsed.currentIndex : 0),
      Math.max(0, parsed.words.length - 1),
    )
    return {
      words: parsed.words,
      currentIndex,
      alreadyKnownCount: Number.isFinite(parsed.alreadyKnownCount) ? Math.max(0, parsed.alreadyKnownCount as number) : 0,
    }
  } catch {
    return null
  }
}

export async function saveReviewQueue(db: IDBPDatabase<any>, snapshot: ReviewQueueSnapshot, targetLanguage: TargetLanguage = 'zh'): Promise<void> {
  await db.put('meta', JSON.stringify({ ...snapshot, targetLanguage }), queueKey(targetLanguage))
}

export async function mergeReviewQueue(
  db: IDBPDatabase<any>,
  incoming: ReviewQueueWord[],
  incomingAlreadyKnownCount = 0,
  targetLanguage: TargetLanguage = 'zh',
): Promise<ReviewQueueSnapshot> {
  const existing = await loadReviewQueue(db, targetLanguage)
  if (!existing) {
    const snapshot = {
      words: incoming,
      currentIndex: 0,
      alreadyKnownCount: incomingAlreadyKnownCount,
    }
    await saveReviewQueue(db, snapshot, targetLanguage)
    return snapshot
  }

  const words = [...existing.words]
  const indexes = new Map(words.map((item, index) => [item.word, index]))
  for (const item of incoming) {
    const index = indexes.get(item.word)
    if (index === undefined) {
      indexes.set(item.word, words.length)
      words.push(item)
      continue
    }
    const previous = words[index]
    words[index] = {
      ...previous,
      context: previous.context || item.context,
      exampleSentence: previous.exampleSentence || item.exampleSentence,
      importOrigin: previous.importOrigin || item.importOrigin,
    }
  }
  const snapshot = {
    words,
    currentIndex: Math.min(existing.currentIndex, Math.max(0, words.length - 1)),
    alreadyKnownCount: incomingAlreadyKnownCount,
  }
  await saveReviewQueue(db, snapshot, targetLanguage)
  return snapshot
}

export async function pruneSyncedReviewQueue(db: IDBPDatabase<any>, targetLanguage: TargetLanguage = 'zh'): Promise<ReviewQueueSnapshot | null> {
  const existing = await loadReviewQueue(db, targetLanguage)
  if (!existing || existing.words.length === 0) return existing
  const cards = await db.getAll('cards') as Array<{ word: string; language?: TargetLanguage; syncState?: string; anki?: unknown }>
  const syncedWords = new Set(cards
    .filter(card => (card.language ?? 'zh') === targetLanguage)
    .filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) === 'synced')
    .map(card => card.word))
  if (syncedWords.size === 0) return existing
  const currentWord = existing.words[existing.currentIndex]?.word
  const words = existing.words.filter(item => !syncedWords.has(item.word))
  if (words.length === 0) {
    await clearReviewQueue(db, targetLanguage)
    return null
  }
  const currentIndex = Math.max(0, words.findIndex(item => item.word === currentWord))
  const snapshot = { ...existing, words, currentIndex }
  await saveReviewQueue(db, snapshot, targetLanguage)
  return snapshot
}

export async function clearReviewQueue(db: IDBPDatabase<any>, targetLanguage: TargetLanguage = 'zh'): Promise<void> {
  await db.delete('meta', queueKey(targetLanguage))
}
