/**
 * Card storage for Anki-style flashcards.
 * 
 * Cards are stored in IndexedDB alongside dictionary entries.
 * Basic template for now - will be expanded later.
 */

import type { IDBPDatabase } from 'idb'
import type { DictEntry } from './dictionary'
import type { ContextResponse, ExampleResponse } from '../api/enrichment'
import { createGlyphZhNote } from '../api/anki'

// ============================================================
// TYPES
// ============================================================

export interface Card {
  id?: number                  // Auto-generated
  word: string                 // The word being studied
  traditional: string
  simplified: string
  pinyin: string
  zhuyin?: string
  definitions: string[]
  sourceDefinitions?: string[]
  targetDefinitions?: string[]
  dictionarySources?: string[]
  frequencyRank?: number
  
  // Enrichment (optional)
  nuance?: string
  nuanceTranslations?: { en?: string; zh?: string }
  collocations?: string[]
  notes?: string
  examples?: ExampleResponse[]
  exampleSentence?: string
  exampleTranslation?: string
  exampleReading?: string
  exampleZhuyin?: string
  
  // User additions
  userNotes?: string
  context?: string             // Where the word was encountered
  
  // Metadata
  language: 'zh' | 'ja'
  createdAt: string
  lastReviewed?: string
  reviewCount: number
  anki?: {
    deck: string
    noteType: string
    noteId: number
    cardIds: number[]
    syncedAt: string
  }
  
  // Future: SRS data
  // interval: number
  // easeFactor: number
  // dueDate: string
}

// ============================================================
// CARD OPERATIONS
// ============================================================

/**
 * Add a new card to the database.
 */
export async function addCard(
  db: IDBPDatabase<any>,
  card: Omit<Card, 'id'>
): Promise<number> {
  // Ensure cards store exists (it should from db init)
  const tx = db.transaction('cards', 'readwrite')
  const id = await tx.store.add(card)
  await tx.done
  return id as number
}

export async function saveCard(db: IDBPDatabase<any>, card: Omit<Card, 'id'>): Promise<number> {
  return (await saveCardWithUndo(db, card)).id
}

export interface CardUndoChange {
  kind: 'card'
  id: number
  previous: Card | undefined
  saved: Card
}

export async function saveCardWithUndo(db: IDBPDatabase<any>, card: Omit<Card, 'id'>): Promise<CardUndoChange> {
  const transaction = db.transaction('cards', 'readwrite')
  const existing = await transaction.store.index('word').get(card.word) as Card | undefined
  if (!existing) {
    const id = await transaction.store.add(card)
    await transaction.done
    return { kind: 'card', id: id as number, previous: undefined, saved: { ...card, id: id as number } }
  }
  const updated = {
    ...existing,
    ...card,
    id: existing.id,
    createdAt: existing.createdAt,
    reviewCount: existing.reviewCount,
    lastReviewed: existing.lastReviewed,
    userNotes: existing.userNotes,
    nuance: card.nuance ?? existing.nuance,
    nuanceTranslations: card.nuanceTranslations
      ? { ...existing.nuanceTranslations, ...card.nuanceTranslations }
      : existing.nuanceTranslations,
    collocations: card.collocations ?? existing.collocations,
    notes: card.notes ?? existing.notes,
  }
  await transaction.store.put(updated)
  await transaction.done
  return { kind: 'card', id: existing.id as number, previous: existing, saved: updated }
}

/**
 * Get all cards.
 */
export async function getAllCards(
  db: IDBPDatabase<any>
): Promise<Card[]> {
  return db.getAll('cards')
}

/**
 * Get card count.
 */
export async function getCardCount(
  db: IDBPDatabase<any>
): Promise<number> {
  return db.count('cards')
}

/**
 * Check if a card already exists for this word.
 */
export async function hasCard(
  db: IDBPDatabase<any>,
  word: string
): Promise<boolean> {
  return (await getCardByWord(db, word)) !== undefined
}

export async function getCardByWord(
  db: IDBPDatabase<any>,
  word: string,
): Promise<Card | undefined> {
  return db.getFromIndex('cards', 'word', word) as Promise<Card | undefined>
}

/**
 * Delete a card by ID.
 */
export async function deleteCard(
  db: IDBPDatabase<any>,
  id: number
): Promise<void> {
  await db.delete('cards', id)
}

export async function syncCardToAnki(
  db: IDBPDatabase<any>,
  id: number,
  deck = 'TEST',
): Promise<Card> {
  const card = await db.get('cards', id) as Card | undefined
  if (!card) throw new Error('The saved card draft could not be found.')
  if (card.language !== 'zh') throw new Error(`Anki sync is not implemented for ${card.language}.`)
  if (card.anki?.deck === deck && card.anki.noteType === 'glyph-zh') return card

  const sync = await createGlyphZhNote(deck, card)
  const saved = {
    ...card,
    anki: {
      deck,
      noteType: 'glyph-zh',
      noteId: sync.noteId,
      cardIds: sync.cardIds,
      syncedAt: new Date().toISOString(),
    },
  }
  await db.put('cards', saved)
  return saved
}

// ============================================================
// CARD CREATION HELPERS
// ============================================================

/**
 * Create a card from dictionary entry + optional enrichment.
 */
export function createCardFromEntry(
  entry: DictEntry,
  enrichment?: {
    pinyin?: string
    zhuyin?: string
    dictionarySources?: string[]
    context?: ContextResponse
    nuanceTranslations?: { en?: string; zh?: string }
    example?: ExampleResponse
    examples?: ExampleResponse[]
    userContext?: string
    userNotes?: string
  }
): Omit<Card, 'id'> {
  return {
    word: entry.t,
    traditional: entry.t,
    simplified: entry.s,
    pinyin: enrichment?.pinyin ?? entry.p,
    zhuyin: enrichment?.zhuyin,
    definitions: entry.d,
    dictionarySources: enrichment?.dictionarySources,
    
    // Enrichment
    nuance: enrichment?.context?.nuance,
    nuanceTranslations: enrichment?.nuanceTranslations,
    collocations: enrichment?.context?.collocations,
    notes: enrichment?.context?.notes,
    examples: enrichment?.examples,
    exampleSentence: enrichment?.example?.sentence,
    exampleTranslation: enrichment?.example?.translation,
    exampleReading: enrichment?.example?.pinyin || enrichment?.example?.furigana,
    exampleZhuyin: enrichment?.example?.zhuyin,
    
    // User
    context: enrichment?.userContext,
    userNotes: enrichment?.userNotes,
    
    // Metadata
    language: 'zh',
    createdAt: new Date().toISOString(),
    reviewCount: 0
  }
}
