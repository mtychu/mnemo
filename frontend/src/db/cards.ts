/**
 * Card storage for Anki-style flashcards.
 * 
 * Cards are stored in IndexedDB alongside dictionary entries.
 * Basic template for now - will be expanded later.
 */

import type { IDBPDatabase } from 'idb'
import type { SourceLanguage } from '../languages'
import { lookupWithVariants, type DictEntry } from './dictionary'
import { getEnrichment, type ContextResponse, type ExampleResponse } from '../api/enrichment'
import { syncGlyphNote } from '../api/anki'
import { getChineseFrequencyRank } from '../api/frequency'
import { getPronunciation, getChinesePronunciation, getSentencePronunciations } from '../api/pronunciation'
import { pruneSyncedReviewQueue } from './reviewQueue'

// ============================================================
// TYPES
// ============================================================

export type CardSyncState = 'ready' | 'syncing' | 'synced' | 'failed'
export type CardMode = 'reading' | 'output'

export interface Card {
  id?: number                  // Auto-generated
  word: string                 // Reading word or source-language output intent
  cardMode?: CardMode
  outputPrompt?: string
  traditional: string
  simplified: string
  pinyin: string
  zhuyin?: string
  partOfSpeech?: string
  definitions: string[]
  sourceDefinitions?: string[]
  targetDefinitions?: string[]
  dictionarySources?: string[]
  senseKey?: string
  senseId?: string
  frequencyRank?: number
  
  // Enrichment (optional)
  nuance?: string
  nuanceTranslations?: { en?: string; zh?: string; ja?: string }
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
  sourceLanguage?: SourceLanguage
  createdAt: string
  lastReviewed?: string
  reviewCount: number
  syncState?: CardSyncState
  syncError?: string
  updatedAt?: string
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
  const candidates = await transaction.store.index('word').getAll(card.word) as Card[]
  const existing = candidates.find(candidate => card.senseKey && candidate.senseKey === card.senseKey)
    ?? candidates.find(candidate => !candidate.senseKey && JSON.stringify(candidate.definitions) === JSON.stringify(card.definitions))
    ?? (candidates.length === 1 && !card.senseKey ? candidates[0] : undefined)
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

export function getDictionarySenseKey(entry: DictEntry): string {
  return entry.senseId
    ? JSON.stringify([entry.source ?? '', entry.senseId])
    : JSON.stringify([entry.t, entry.s, entry.p, entry.source ?? '', entry.d])
}

export async function getCardForEntry(
  db: IDBPDatabase<any>,
  entry: DictEntry,
): Promise<Card | undefined> {
  const senseKey = getDictionarySenseKey(entry)
  const candidates = await db.getAllFromIndex('cards', 'word', entry.t) as Card[]
  return candidates.find(card => card.senseKey === senseKey)
    ?? candidates.find(card => !card.senseKey && JSON.stringify(card.definitions) === JSON.stringify(entry.d))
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

export interface CardSyncProgress {
  id: number
  word: string
  index: number
  total: number
  state: 'syncing' | 'synced' | 'failed'
  operation?: 'new' | 'update'
  message?: string
}

export interface CardBatchSyncResult {
  attempted: number
  succeeded: number
  failed: number
  errors: string[]
}

export async function completeCardForSync(db: IDBPDatabase<any>, card: Card): Promise<Card> {
  const completed: Card = { ...card, partOfSpeech: card.partOfSpeech === 'N/A' ? undefined : card.partOfSpeech }
  if (card.language === 'ja') {
    const sourceLanguage = completed.sourceLanguage ?? 'en'
    if (completed.cardMode === 'output') {
      const selected = [...(completed.examples ?? [])]
        .filter(example => example.syncOrder !== undefined)
        .sort((first, second) => (first.syncOrder ?? 0) - (second.syncOrder ?? 0))
      const primary = selected[0] ?? completed.examples?.[0]
      if (!primary?.sentence) throw new Error('Select at least one Japanese answer before syncing the output card.')
      completed.traditional = primary.sentence
      completed.simplified = primary.reading || primary.furigana || primary.pinyin || primary.sentence
      completed.pinyin = primary.reading || primary.furigana || primary.pinyin || primary.sentence
      completed.outputPrompt = completed.outputPrompt || completed.word
      completed.sourceDefinitions = [completed.outputPrompt]
      completed.definitions = [completed.outputPrompt]
    } else {
      completed.pinyin ||= completed.traditional ? (await getPronunciation(completed.traditional, 'ja', completed.pinyin)).pinyin : completed.word
    }
    if (!completed.targetDefinitions?.length) {
      const result = await getEnrichment(db, {
        word: completed.traditional || completed.word,
        task: 'definitions',
        definition: completed.sourceDefinitions?.join('; ') || completed.definitions.join('; '),
        userContext: completed.context,
        language: 'ja',
        sourceLanguage,
        targetLanguage: 'ja',
      })
      if (result.definitions?.[0]) completed.targetDefinitions = [result.definitions[0]]
    }
    completed.examples = await Promise.all((completed.examples ?? []).map(async example => {
      let translation = example.translation
      if (!translation) {
        const result = await getEnrichment(db, {
          word: completed.traditional || completed.word,
          task: 'translate_example',
          sentence: example.sentence,
          language: sourceLanguage,
          sourceLanguage,
          targetLanguage: 'ja',
        })
        translation = result.translation || ''
      }
      return {
        ...example,
        translation,
        pinyin: example.pinyin || example.reading || example.furigana,
      }
    }))
    const nuanceTranslations = { ...completed.nuanceTranslations }
    if (!nuanceTranslations[sourceLanguage]) {
      const result = await getEnrichment(db, {
        word: completed.traditional || completed.word,
        task: 'nuance',
        definition: completed.targetDefinitions?.join('; ') || completed.definitions.join('; '),
        userContext: completed.context,
        language: sourceLanguage,
        sourceLanguage,
        targetLanguage: 'ja',
      })
      if (result.nuance) nuanceTranslations[sourceLanguage] = result.nuance
    }
    if (Object.keys(nuanceTranslations).length) completed.nuanceTranslations = nuanceTranslations
    completed.updatedAt = new Date().toISOString()
    return completed
  }
  if (completed.cardMode === 'output') {
    const selected = [...(completed.examples ?? [])]
      .filter(example => example.syncOrder !== undefined)
      .sort((first, second) => (first.syncOrder ?? 0) - (second.syncOrder ?? 0))
    const primary = selected[0] ?? completed.examples?.[0]
    if (!primary?.sentence) throw new Error('Select at least one target-language answer before syncing the output card.')
    completed.examples = completed.examples?.map(example => {
      if (example.pinyin && example.zhuyin) return example
      return example
    })
    const pronunciation = primary.pinyin && primary.zhuyin
      ? { pinyin: primary.pinyin, zhuyin: primary.zhuyin }
      : await getChinesePronunciation(primary.sentence)
    completed.traditional = primary.sentence
    completed.pinyin = pronunciation.pinyin
    completed.zhuyin = pronunciation.zhuyin
    completed.partOfSpeech = completed.partOfSpeech || '表達'
    completed.outputPrompt = completed.outputPrompt || completed.word
    completed.definitions = [completed.outputPrompt]
    completed.updatedAt = new Date().toISOString()
    return completed
  }
  const entries = await lookupWithVariants(db, card.word)
  const choices = entries.flatMap(entry => entry.d.map(definition => ({ entry, definition })))
  choices.sort((first, second) => Number(second.entry.definitionLanguage === 'zh') - Number(first.entry.definitionLanguage === 'zh'))

  let chosen = choices[0]
  if (!chosen) {
    try {
      const generated = await getEnrichment(db, {
        word: card.word,
        task: 'definitions',
        userContext: card.context,
        language: 'zh',
      })
      const definition = generated.definitions?.[0]
      if (definition) {
        chosen = {
          entry: { t: card.traditional || card.word, s: card.simplified || card.word, p: '', d: [definition], definitionLanguage: 'zh' },
          definition,
        }
      }
    } catch {
      // Existing content and N/A remain available when the enrichment service is offline.
    }
  }

  if (completed.targetDefinitions?.length && !completed.targetDefinitions.some(definition => /\p{Script=Han}/u.test(definition))) {
    completed.sourceDefinitions = completed.sourceDefinitions?.length
      ? completed.sourceDefinitions
      : [...completed.targetDefinitions]
    completed.targetDefinitions = []
  }

  if (chosen) {
    if (!completed.targetDefinitions?.length && chosen.entry.definitionLanguage === 'zh') {
      completed.targetDefinitions = [chosen.definition]
    }
    if (!completed.sourceDefinitions?.length && chosen.entry.definitionLanguage !== 'zh') {
      completed.sourceDefinitions = [chosen.definition]
    }
    completed.definitions = completed.definitions.length ? completed.definitions : [chosen.definition]
    completed.traditional = completed.traditional || chosen.entry.t
    completed.simplified = completed.simplified || chosen.entry.s
    completed.dictionarySources = completed.dictionarySources?.length
      ? completed.dictionarySources
      : chosen.entry.source ? [chosen.entry.source] : undefined
  }

  if (!completed.targetDefinitions?.length) {
    try {
      const generated = await getEnrichment(db, {
        word: completed.word,
        task: 'definitions',
        userContext: completed.context,
        language: 'zh',
      })
      const definition = generated.definitions?.[0]
      if (definition) completed.targetDefinitions = [definition]
    } catch (requestError) {
      const detail = requestError instanceof Error ? ` ${requestError.message}` : ''
      throw new Error(`Could not generate a target-language definition.${detail}`)
    }
  }

  if (!completed.targetDefinitions?.length) {
    throw new Error('The card still needs a target-language definition before it can sync to Anki.')
  }

  if (!completed.pinyin || !completed.zhuyin || /\d/.test(completed.pinyin)) {
    try {
      const reading = await getChinesePronunciation(
        completed.traditional || completed.word,
        chosen?.entry.p || entries.find(entry => entry.t === completed.traditional)?.p,
      )
      completed.pinyin = /\d/.test(completed.pinyin) ? reading.pinyin : completed.pinyin || reading.pinyin
      completed.zhuyin = reading.zhuyin || completed.zhuyin
    } catch {
      // Reading generation is optional if pronunciation data cannot be resolved.
    }
  }

  if (!completed.partOfSpeech || completed.partOfSpeech === 'N/A') {
    try {
      const result = await getEnrichment(db, {
        word: completed.word,
        task: 'part_of_speech',
        definition: [...(completed.targetDefinitions ?? []), ...(completed.sourceDefinitions ?? [])].join('; ').slice(0, 500),
        userContext: completed.context,
        language: 'zh',
      })
      if (result.partOfSpeech) completed.partOfSpeech = result.partOfSpeech
    } catch (requestError) {
      const detail = requestError instanceof Error ? ` ${requestError.message}` : ''
      throw new Error(`Could not identify the part of speech.${detail}`)
    }
  }

  if (!completed.partOfSpeech || completed.partOfSpeech === 'N/A') {
    throw new Error('The card still needs a part-of-speech label before it can sync to Anki.')
  }

  completed.frequencyRank ??= await getChineseFrequencyRank(completed.traditional || completed.word, completed.simplified)

  const definitionForExamples = [
    ...(completed.targetDefinitions ?? []),
    ...(completed.sourceDefinitions ?? []),
    ...completed.definitions,
  ].filter(Boolean).slice(0, 5).join('; ')

  if (!completed.examples?.length || completed.examples.length < 2) {
    try {
      const generated = await getEnrichment(db, {
        word: completed.word,
        task: 'examples',
        definition: definitionForExamples,
        userContext: completed.context,
        language: 'zh',
        exampleCount: 2,
        includeTranslation: false,
      })
      if (generated.examples?.length) {
        completed.examples = [...(completed.examples ?? []), ...generated.examples].filter((example, index, all) =>
          all.findIndex(candidate => candidate.sentence === example.sentence) === index,
        ).slice(0, 2)
      }
    } catch {
      // Keep dictionary-only drafts usable if example generation is unavailable.
    }
  }

  if (completed.examples?.length) {
    completed.examples = await Promise.all(completed.examples.map(async example => {
      let translation = example.translation?.trim()
      if (!translation) {
        try {
          const result = await getEnrichment(db, {
            word: completed.word,
            task: 'translate_example',
            sentence: example.sentence,
            language: 'en',
          })
          translation = result.translation?.trim() || translation
        } catch {
          // Translation remains unavailable if the request fails.
        }
      }
      if (!example.pinyin || !example.zhuyin) {
        try {
          const [pronunciation] = await getSentencePronunciations(example.sentence, completed.word, entries.map(entry => entry.p).filter(Boolean))
          return { ...example, translation: translation ?? '', pinyin: pronunciation?.pinyin ?? example.pinyin, zhuyin: pronunciation?.zhuyin ?? example.zhuyin }
        } catch {
          return { ...example, translation: translation ?? '' }
        }
      }
      return { ...example, translation: translation ?? '' }
    }))
    completed.exampleSentence ??= completed.examples[0]?.sentence
    completed.exampleTranslation ??= completed.examples[0]?.translation
    completed.exampleReading ??= completed.examples[0]?.pinyin
    completed.exampleZhuyin ??= completed.examples[0]?.zhuyin
  }

  const nuanceTranslations = { ...completed.nuanceTranslations }
  if (!nuanceTranslations.en) {
    try {
      const result = await getEnrichment(db, {
        word: completed.word,
        task: 'nuance',
        definition: definitionForExamples.slice(0, 500),
        userContext: completed.context,
        language: 'en',
      })
      if (result.nuance) nuanceTranslations.en = result.nuance
    } catch {
      // English nuance remains unavailable if the request fails.
    }
  }
  if (nuanceTranslations.en || nuanceTranslations.zh) {
    completed.nuanceTranslations = nuanceTranslations
    completed.nuance ??= nuanceTranslations.en ?? nuanceTranslations.zh
  }

  completed.updatedAt = new Date().toISOString()
  return completed
}

function needsSemanticCompletion(card: Card): boolean {
  if (card.cardMode === 'output') {
    return !card.pinyin
      || !card.examples?.some(example => example.syncOrder === 0)
  }
  return !card.pinyin
    || (!card.sourceDefinitions?.length && !card.targetDefinitions?.length)
    || (card.examples?.length ?? 0) < 2
    || !card.nuanceTranslations?.en
}

export async function backfillCardFrequencyRanks(db: IDBPDatabase<any>): Promise<number> {
  const cards = await getAllCards(db)
  let updated = 0
  for (const card of cards) {
    if (card.language !== 'zh' || card.id === undefined) continue
    const frequencyRank = card.frequencyRank ?? await getChineseFrequencyRank(card.traditional, card.simplified)
    const shouldPrepare = (frequencyRank !== undefined && card.frequencyRank === undefined)
      || (card.anki !== undefined && needsSemanticCompletion(card))
    if (!shouldPrepare) continue
    const next: Card = {
      ...card,
      ...(frequencyRank !== undefined ? { frequencyRank } : {}),
      updatedAt: new Date().toISOString(),
      syncState: 'ready',
    }
    await db.put('cards', next)
    updated += 1
  }
  return updated
}

export async function syncReadyCardsToAnki(
  db: IDBPDatabase<any>,
  deck: string,
  onProgress?: (progress: CardSyncProgress) => void | Promise<void>,
): Promise<CardBatchSyncResult> {
  const cards = await getAllCards(db)
  const pending = cards.filter(card => card.id !== undefined && (card.syncState ?? (card.anki ? 'synced' : 'ready')) !== 'synced')
  let succeeded = 0
  let failed = 0
  const errors: string[] = []
  for (const [cardIndex, card] of pending.entries()) {
    const id = card.id as number
    const progress = {
      id,
      word: card.word,
      index: cardIndex + 1,
      total: pending.length,
      operation: card.anki ? 'update' as const : 'new' as const,
    }
    await onProgress?.({ ...progress, state: 'syncing' })
    try {
      await syncCardToAnki(db, id, deck)
      succeeded += 1
      await onProgress?.({ ...progress, state: 'synced' })
    } catch (syncError) {
      const message = syncError instanceof Error ? syncError.message : 'Unknown sync error'
      failed += 1
      errors.push(`${card.word}: ${message}`)
      await onProgress?.({ ...progress, state: 'failed', message })
    }
  }
  return { attempted: pending.length, succeeded, failed, errors }
}

export async function syncCardToAnki(
  db: IDBPDatabase<any>,
  id: number,
  deck = 'TEST',
): Promise<Card> {
  const card = await db.get('cards', id) as Card | undefined
  if (!card) throw new Error('The saved card draft could not be found.')

  await db.put('cards', { ...card, syncState: 'syncing', syncError: undefined })
  try {
    const completed = await completeCardForSync(db, card)
    await db.put('cards', { ...completed, syncState: 'syncing', syncError: undefined })
    const targetNoteType = completed.language === 'ja'
      ? completed.cardMode === 'output' ? 'glyph-ja-output' : 'glyph-ja'
      : completed.cardMode === 'output' ? 'glyph-zh-output' : 'glyph-zh'
    const knownNoteId = completed.anki?.deck === deck && completed.anki.noteType === targetNoteType
      ? completed.anki.noteId
      : undefined
    const sync = await syncGlyphNote(deck, completed, knownNoteId)
    const saved: Card = {
      ...completed,
      syncState: 'synced',
      syncError: undefined,
      anki: {
        deck,
        noteType: targetNoteType,
        noteId: sync.noteId,
        cardIds: sync.cardIds,
        syncedAt: new Date().toISOString(),
      },
    }
    await db.put('cards', saved)
    await pruneSyncedReviewQueue(db, completed.language)
    return saved
  } catch (syncError) {
    const message = syncError instanceof Error ? syncError.message : 'Could not sync the card to Anki.'
    await db.put('cards', { ...card, syncState: 'failed', syncError: message })
    throw new Error(message)
  }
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
    nuanceTranslations?: { en?: string; zh?: string; ja?: string }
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
    senseKey: getDictionarySenseKey(entry),
    senseId: entry.senseId,
    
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
    language: entry.targetLanguage ?? 'zh',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    reviewCount: 0,
    syncState: 'ready'
  }
}
