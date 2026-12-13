import type { IDBPDatabase } from 'idb'

export interface ReviewQueueWord {
  word: string
  context: string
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

export async function clearReviewQueue(db: IDBPDatabase<any>): Promise<void> {
  await db.delete('meta', QUEUE_KEY)
}
