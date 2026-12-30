import type { IDBPDatabase } from 'idb'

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
}

const QUEUE_KEY = 'reviewQueue'

export async function loadReviewQueue(db: IDBPDatabase<any>): Promise<ReviewQueueSnapshot | null> {
  const stored = await db.get('meta', QUEUE_KEY) as string | undefined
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

export async function saveReviewQueue(db: IDBPDatabase<any>, snapshot: ReviewQueueSnapshot): Promise<void> {
  await db.put('meta', JSON.stringify(snapshot), QUEUE_KEY)
}

export async function mergeReviewQueue(
  db: IDBPDatabase<any>,
  incoming: ReviewQueueWord[],
  incomingAlreadyKnownCount = 0,
): Promise<ReviewQueueSnapshot> {
  const existing = await loadReviewQueue(db)
  if (!existing) {
    const snapshot = {
      words: incoming,
      currentIndex: 0,
      alreadyKnownCount: incomingAlreadyKnownCount,
    }
    await saveReviewQueue(db, snapshot)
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
  await saveReviewQueue(db, snapshot)
  return snapshot
}

export async function pruneSyncedReviewQueue(db: IDBPDatabase<any>): Promise<ReviewQueueSnapshot | null> {
  const existing = await loadReviewQueue(db)
  if (!existing || existing.words.length === 0) return existing
  const cards = await db.getAll('cards') as Array<{ word: string; syncState?: string; anki?: unknown }>
  const syncedWords = new Set(cards
    .filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) === 'synced')
    .map(card => card.word))
  if (syncedWords.size === 0) return existing
  const currentWord = existing.words[existing.currentIndex]?.word
  const words = existing.words.filter(item => !syncedWords.has(item.word))
  if (words.length === 0) {
    await clearReviewQueue(db)
    return null
  }
  const currentIndex = Math.max(0, words.findIndex(item => item.word === currentWord))
  const snapshot = { ...existing, words, currentIndex }
  await saveReviewQueue(db, snapshot)
  return snapshot
}

export async function clearReviewQueue(db: IDBPDatabase<any>): Promise<void> {
  await db.delete('meta', QUEUE_KEY)
}
