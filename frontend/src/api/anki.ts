import type { Card } from '../db/cards'

const ANKI_CONNECT_URL = 'http://localhost:8765'
const GLYPH_ZH_MODEL = 'glyph-zh'

interface AnkiResponse<T> {
  result: T
  error: string | null
}

export interface AnkiModel {
  name: string
  fields: string[]
}

export interface AnkiWord {
  word: string
  simplified: string
  traditional: string
  source: string
  kind: 'vocabulary' | 'example'
}

export interface AnkiPreview {
  learnedNotes: number
  words: AnkiWord[]
}

export type AnkiImportMode = 'learned' | 'suspended'

async function invoke<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  let response: Response

  try {
    response = await fetch(ANKI_CONNECT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, version: 6, params }),
    })
  } catch {
    throw new Error('Could not connect to AnkiConnect. Make sure Anki is open and localhost access is enabled.')
  }

  if (!response.ok) {
    throw new Error(`AnkiConnect returned HTTP ${response.status}.`)
  }

  const payload = await response.json() as AnkiResponse<T>
  if (payload.error) throw new Error(payload.error)
  return payload.result
}

export async function getAnkiOptions(): Promise<{ decks: string[] }> {
  return { decks: await invoke<string[]>('deckNames') }
}

export async function getAnkiModelsForDeck(deck: string): Promise<AnkiModel[]> {
  const cardIds = await invoke<number[]>('findCards', { query: `deck:"${deck}"` })
  if (cardIds.length === 0) return []

  const cards = await invoke<Array<{ note: number }>>('cardsInfo', { cards: cardIds })
  const noteIds = [...new Set(cards.map(card => card.note))]
  const notes = await invoke<Array<{ modelName: string }>>('notesInfo', { notes: noteIds })
  const modelNames = [...new Set(notes.map(note => note.modelName))]

  return Promise.all(modelNames.map(async name => ({
    name,
    fields: await invoke<string[]>('modelFieldNames', { modelName: name }),
  })))
}

export async function getAnkiFieldExample(
  deck: string,
  noteType: string,
  vocabField: string,
  sentenceField: string,
): Promise<{ vocabulary: string; sentence: string } | null> {
  const cardIds = await invoke<number[]>('findCards', {
    query: `deck:"${deck}" note:"${noteType}"`,
  })
  if (cardIds.length === 0) return null

  const cards = await invoke<Array<{ note: number }>>('cardsInfo', {
    cards: [cardIds[0]],
  })
  const notes = await invoke<Array<{ fields: Record<string, { value: string }> }>>('notesInfo', {
    notes: [cards[0].note],
  })
  if (notes.length === 0) return null

  const note = notes[0]
  return {
    vocabulary: cleanField(note.fields[vocabField]?.value ?? ''),
    sentence: cleanField(note.fields[sentenceField]?.value ?? ''),
  }
}

function cleanField(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
}

const FUNCTION_WORDS = new Set([
  '我', '你', '他', '她', '它', '的', '了', '嗎', '吗', '呢', '吧', '啊',
  '在', '有', '是', '和', '跟', '與', '与', '也', '都', '很', '不', '沒', '没',
  '這', '这', '那', '哪', '就', '才', '會', '会', '能', '要', '把', '被',
])

function normalizeChineseText(value: string): string {
  return value
    .replace(/[，。！？；：、“”‘’（）【】《》]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeChinese(sentence: string): string[] {
  sentence = normalizeChineseText(sentence)
  const Segmenter = (Intl as typeof Intl & {
    Segmenter?: new (locale: string, options: { granularity: string }) => {
      segment: (input: string) => Iterable<{ segment: string }>
    }
  }).Segmenter

  if (Segmenter) {
    const segmenter = new Segmenter('zh', { granularity: 'word' })
    return Array.from(segmenter.segment(sentence), part => part.segment)
      .map(word => word.trim())
      .filter(word => /[\u3400-\u9fff]/.test(word))
  }

  return Array.from(sentence.matchAll(/[\u3400-\u9fff]{2,4}/g), match => match[0])
}

function tokenizeVocabulary(value: string): string[] {
  const normalized = normalizeChineseText(value)
  const tokens = tokenizeChinese(normalized)

  // Keep the original value as a fallback for an unusual but valid entry
  // that the browser segmenter cannot split into Chinese tokens.
  return tokens.length > 0 ? tokens : [normalized]
}

export async function previewAnkiImport(
  deck: string,
  noteType: string,
  vocabField: string,
  sentenceField: string,
  mode: AnkiImportMode,
): Promise<AnkiPreview> {
  const stateQuery = mode === 'learned' ? 'is:review -is:suspended' : 'is:suspended'
  const query = `deck:"${deck}" note:"${noteType}" ${stateQuery}`
  const cardIds = await invoke<number[]>('findCards', { query })
  if (cardIds.length === 0) return { learnedNotes: 0, words: [] }

  const cards = await invoke<Array<{ note: number }>>('cardsInfo', { cards: cardIds })
  const noteIds = [...new Set(cards.map(card => card.note))]
  const notes = await invoke<Array<{ fields: Record<string, { value: string }> }>>('notesInfo', { notes: noteIds })
  const words = new Map<string, AnkiWord>()

  for (const note of notes) {
    const vocab = cleanField(note.fields[vocabField]?.value ?? '')
    const sentence = cleanField(note.fields[sentenceField]?.value ?? '')
    const vocabWords = tokenizeVocabulary(vocab)
    const sentenceWords = mode === 'learned'
      ? tokenizeChinese(sentence).filter(word => word.length > 1 && !FUNCTION_WORDS.has(word))
      : []
    const candidates = [
      ...sentenceWords.map(word => ({ word, kind: 'example' as const })),
      ...vocabWords.map(word => ({ word, kind: 'vocabulary' as const })),
    ]

    for (const candidate of candidates) {
      const word = candidate.word
      if (!word) continue
      words.set(word, {
        word,
        simplified: word,
        traditional: word,
        source: 'anki',
        kind: candidate.kind,
      })
    }
  }

  return {
    learnedNotes: notes.length,
    words: [...words.values()].sort((a, b) => a.word.localeCompare(b.word, 'zh')),
  }
}

export interface AnkiNoteSync {
  noteId: number
  cardIds: number[]
}

const GLYPH_ZH_FIELDS = [
  'index',
  'vocab',
  'vocab_reading',
  'source_language_definition',
  'target_language_definition',
  'part_of_speech',
  'vocab_ruby',
  'example_sentence',
  'example_sentence_translation',
  'example_sentence_2',
  'example_sentence_translation_2',
  'example_sentence_3',
  'example_sentence_translation_3',
  'vocab_audio',
  'example_audio',
  'note_short',
  'note_full',
  'cloze_before',
  'cloze_inside',
  'cloze_after',
  'context',
] as const

function escapeAnkiSearchValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function exampleFields(card: Card) {
  const examples = card.examples?.length ? card.examples : (card.exampleSentence ? [{
    sentence: card.exampleSentence,
    translation: card.exampleTranslation,
  }] : [])
  return examples.slice(0, 3).map(example => ({
    sentence: example.sentence ?? '',
    translation: example.translation ?? '',
  }))
}

export function buildGlyphZhFields(card: Card): Record<string, string> {
  const examples = exampleFields(card)
  const targetDefinitions = card.targetDefinitions ?? card.definitions
  return {
    index: card.frequencyRank?.toString() ?? 'N/A',
    vocab: card.word,
    vocab_reading: card.pinyin,
    source_language_definition: (card.sourceDefinitions ?? []).join('; '),
    target_language_definition: targetDefinitions.join('; '),
    part_of_speech: '',
    vocab_ruby: card.pinyin ? `<ruby>${card.word}<rt>${card.pinyin}</rt></ruby>` : card.word,
    example_sentence: examples[0]?.sentence ?? '',
    example_sentence_translation: examples[0]?.translation ?? '',
    example_sentence_2: examples[1]?.sentence ?? '',
    example_sentence_translation_2: examples[1]?.translation ?? '',
    example_sentence_3: examples[2]?.sentence ?? '',
    example_sentence_translation_3: examples[2]?.translation ?? '',
    vocab_audio: '',
    example_audio: '',
    note_short: card.nuanceTranslations?.en ?? card.nuance ?? '',
    note_full: [card.nuanceTranslations?.zh, card.userNotes].filter(Boolean).join('\n\n'),
    cloze_before: '',
    cloze_inside: '',
    cloze_after: '',
    context: card.context ?? '',
  }
}

export async function createGlyphZhNote(deck: string, card: Card): Promise<AnkiNoteSync> {
  const modelFields = await invoke<string[]>('modelFieldNames', { modelName: GLYPH_ZH_MODEL })
  const missingFields = GLYPH_ZH_FIELDS.filter(field => !modelFields.includes(field))
  if (missingFields.length) {
    throw new Error(`glyph-zh is missing fields: ${missingFields.join(', ')}`)
  }

  const existing = await invoke<number[]>('findNotes', {
    query: `deck:"${escapeAnkiSearchValue(deck)}" note:"${GLYPH_ZH_MODEL}" "vocab:${escapeAnkiSearchValue(card.word)}"`,
  })
  if (existing.length > 1) {
    throw new Error(`More than one glyph-zh note exists for ${card.word} in ${deck}.`)
  }

  const noteId = existing[0] ?? await invoke<number | null>('addNote', {
    note: {
      deckName: deck,
      modelName: GLYPH_ZH_MODEL,
      fields: buildGlyphZhFields(card),
      options: {
        allowDuplicate: false,
        duplicateScope: 'deck',
      },
      tags: ['mnemo'],
    },
  })
  if (noteId === null) throw new Error(`Anki rejected the note for ${card.word}.`)

  const cardIds = await invoke<number[]>('findCards', { query: `nid:${noteId}` })
  return { noteId, cardIds }
}
