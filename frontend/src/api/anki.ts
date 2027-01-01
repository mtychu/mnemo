import type { Card } from '../db/cards'
import type { ExampleResponse } from './enrichment'
import { getCachedSpeech } from './speechCache'

const ANKI_CONNECT_URL = 'http://localhost:8765'
const GLYPH_ZH_MODEL = 'glyph-zh'
const GLYPH_ZH_OUTPUT_MODEL = 'glyph-zh-output'
const GLYPH_JA_MODEL = 'glyph-ja'
const GLYPH_JA_OUTPUT_MODEL = 'glyph-ja-output'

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

  if (response.status === 403) {
    throw new Error('AnkiConnect blocked this browser origin. Add the mnemo Vite URL to webCorsOriginList in the AnkiConnect config, then restart Anki.')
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

export async function getAnkiModelsForScope(decks: string[], allDecks = false): Promise<AnkiModel[]> {
  if (allDecks) {
    const names = await invoke<string[]>('modelNames')
    return Promise.all(names.map(async name => ({
      name,
      fields: await invoke<string[]>('modelFieldNames', { modelName: name }),
    }))).then(models => models.sort((first, second) => first.name.localeCompare(second.name)))
  }
  const models = new Map<string, AnkiModel>()
  for (const deck of decks) {
    for (const model of await getAnkiModelsForDeck(deck)) {
      if (!models.has(model.name)) models.set(model.name, model)
    }
  }
  return [...models.values()].sort((first, second) => first.name.localeCompare(second.name))
}

export async function getAnkiTemplates(modelName: string): Promise<Array<{ name: string; ord: number }>> {
  const templates = await invoke<Record<string, { Front: string; Back: string }>>('modelTemplates', { modelName })
  return Object.keys(templates).map((name, ord) => ({ name, ord }))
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

function normalizeChineseText(value: string): string {
  return value
    .replace(/[，。！？；：、“”‘’（）【】《》]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenizeChinese(sentence: string): string[] {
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
  const compact = normalized.replace(/\s+/g, '')
  const isWholeExpression = /^[\u3400-\u9fff]+$/.test(compact)
  return [...new Set([...(isWholeExpression ? [compact] : []), ...tokens])]
}

export function sentencePhraseCandidates(sentence: string, maxLength = 6): string[] {
  const compactRuns = normalizeChineseText(sentence).split(/[^\u3400-\u9fff]+/).filter(Boolean)
  const candidates = new Set<string>(tokenizeChinese(sentence))
  for (const run of compactRuns) {
    const characters = [...run]
    for (let length = 1; length <= Math.min(maxLength, characters.length); length += 1) {
      for (let start = 0; start + length <= characters.length; start += 1) {
        candidates.add(characters.slice(start, start + length).join(''))
      }
    }
  }
  return [...candidates]
}

export interface VocabularyBuildOptions {
  decks: string[]
  noteType: string
  vocabField: string
  sentenceFields: string[]
  cardState: 'all' | 'reviewed' | 'new' | 'suspended' | 'leeches'
  templateOrd?: number
}

export async function previewAnkiVocabulary(options: VocabularyBuildOptions): Promise<AnkiPreview> {
  const stateQuery = options.cardState === 'new'
    ? 'is:new -is:suspended'
    : options.cardState === 'suspended'
      ? 'is:suspended'
      : options.cardState === 'leeches'
        ? 'tag:leech'
        : 'is:review -is:suspended -tag:leech'
  const deckQuery = options.decks.length ? `(${options.decks.map(deck => `deck:"${escapeAnkiSearchValue(deck)}"`).join(' OR ')})` : ''
  const cardIds = await invoke<number[]>('findCards', {
    query: [deckQuery, `note:"${escapeAnkiSearchValue(options.noteType)}"`, stateQuery].filter(Boolean).join(' '),
  })
  if (!cardIds.length) return { learnedNotes: 0, words: [] }

  const cards = (await invoke<Array<{ note: number; ord: number }>>('cardsInfo', { cards: cardIds }))
    .filter(card => options.templateOrd === undefined || card.ord === options.templateOrd)
  const noteIds = [...new Set(cards.map(card => card.note))]
  if (!noteIds.length) return { learnedNotes: 0, words: [] }
  const notes = await invoke<Array<{ fields: Record<string, { value: string }> }>>('notesInfo', { notes: noteIds })
  const words = new Map<string, AnkiWord>()

  for (const note of notes) {
    const vocab = cleanField(note.fields[options.vocabField]?.value ?? '')
    const vocabWords = tokenizeVocabulary(vocab)
    const sentenceWords = options.sentenceFields.flatMap(field =>
      sentencePhraseCandidates(cleanField(note.fields[field]?.value ?? '')),
    )
    const candidates = [
      ...vocabWords.map(word => ({ word, kind: 'vocabulary' as const })),
      ...sentenceWords.map(word => ({ word, kind: 'example' as const })),
    ]
    for (const candidate of candidates) {
      if (!candidate.word) continue
      const existing = words.get(candidate.word)
      if (existing?.kind === 'vocabulary' && candidate.kind === 'example') continue
      words.set(candidate.word, {
        word: candidate.word,
        simplified: candidate.word,
        traditional: candidate.word,
        source: 'anki',
        kind: candidate.kind,
      })
    }
  }

  return {
    learnedNotes: notes.length,
    words: [...words.values()].sort((first, second) => first.word.localeCompare(second.word, 'zh')),
  }
}

export async function previewAnkiImport(
  deck: string,
  noteType: string,
  vocabField: string,
  sentenceField: string,
  mode: AnkiImportMode,
): Promise<AnkiPreview> {
  const stateQuery = mode === 'learned' ? 'is:review -is:suspended -tag:leech' : 'is:suspended'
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
      ? tokenizeChinese(sentence)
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
  'vocab_simplified',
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
  'example_sentence_pinyin',
  'example_sentence_zhuyin',
  'example_sentence_pinyin_2',
  'example_sentence_zhuyin_2',
  'example_sentence_pinyin_3',
  'example_sentence_zhuyin_3',
  'example_sentence_4',
  'example_sentence_translation_4',
  'example_sentence_pinyin_4',
  'example_sentence_zhuyin_4',
  'example_audio_4',
  'example_sentence_5',
  'example_sentence_translation_5',
  'example_sentence_pinyin_5',
  'example_sentence_zhuyin_5',
  'example_audio_5',
  'example_sentence_6',
  'example_sentence_translation_6',
  'example_sentence_pinyin_6',
  'example_sentence_zhuyin_6',
  'example_audio_6',
  'vocab_audio',
  'example_audio',
  'example_audio_2',
  'example_audio_3',
  'note_short',
  'note_full',
  'cloze_before',
  'cloze_inside',
  'cloze_after',
  'context',
  'vocab_zhuyin',
  'nuance_target',
  'nuance_source_language',
  'nuance_target_language',
] as const

const GLYPH_JA_FIELDS = [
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
  'example_sentence_reading',
  'example_sentence_reading_2',
  'example_sentence_reading_3',
  'example_sentence_reading_4',
  'example_sentence_reading_5',
  'example_sentence_reading_6',
  'example_sentence_4',
  'example_sentence_translation_4',
  'example_audio_4',
  'example_sentence_5',
  'example_sentence_translation_5',
  'example_audio_5',
  'example_sentence_6',
  'example_sentence_translation_6',
  'example_audio_6',
  'example_audio_2',
  'example_audio_3',
] as const

const GLYPH_JA_OUTPUT_FIELDS = [
  'index',
  'part_of_speech',
  'output_prompt',
  'context',
  'note_full',
  'example_sentence',
  'example_sentence_translation',
  'example_sentence_reading',
  'example_audio',
  'example_nuance',
  'example_sentence_2',
  'example_sentence_translation_2',
  'example_sentence_reading_2',
  'example_audio_2',
  'example_nuance_2',
  'example_sentence_3',
  'example_sentence_translation_3',
  'example_sentence_reading_3',
  'example_audio_3',
  'example_nuance_3',
] as const

const GLYPH_ZH_OUTPUT_FIELDS = [
  'index',
  'part_of_speech',
  'output_prompt',
  'context',
  'note_full',
  'example_sentence',
  'example_sentence_translation',
  'example_sentence_pinyin',
  'example_sentence_zhuyin',
  'example_audio',
  'example_nuance',
  'example_sentence_2',
  'example_sentence_translation_2',
  'example_sentence_pinyin_2',
  'example_sentence_zhuyin_2',
  'example_audio_2',
  'example_nuance_2',
  'example_sentence_3',
  'example_sentence_translation_3',
  'example_sentence_pinyin_3',
  'example_sentence_zhuyin_3',
  'example_audio_3',
  'example_nuance_3',
] as const

function escapeAnkiSearchValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function fieldValue(value: string | undefined, fallback = 'N/A'): string {
  const trimmed = value?.trim()
  return trimmed || fallback
}

function exampleFields(card: Card) {
  const examples: ExampleResponse[] = card.examples?.length ? card.examples : (card.exampleSentence ? [{
    sentence: card.exampleSentence,
    translation: card.exampleTranslation ?? '',
    pinyin: card.exampleReading,
    zhuyin: card.exampleZhuyin,
  }] : [])
  const selected = examples.some(example => example.syncOrder !== undefined)
    ? [...examples].filter(example => example.syncOrder !== undefined).sort((first, second) => (first.syncOrder ?? 0) - (second.syncOrder ?? 0))
    : examples.slice(0, 2)
  return selected.slice(0, 6).map(example => ({
    sentence: fieldValue(example.sentence),
    translation: fieldValue(example.translation),
    pinyin: fieldValue(example.pinyin),
    zhuyin: fieldValue(example.zhuyin),
    nuance: example.nuance || example.tone
      ? `${example.tone ? `${example.tone}: ` : ''}${example.nuance ?? ''}`.trim()
      : 'N/A',
  }))
}

function clozeFields(word: string, sentence?: string): { before: string; inside: string; after: string } {
  if (!sentence || sentence === 'N/A') return { before: 'N/A', inside: 'N/A', after: 'N/A' }
  const wordIndex = sentence.indexOf(word)
  if (wordIndex < 0) return { before: 'N/A', inside: 'N/A', after: 'N/A' }
  return {
    before: fieldValue(sentence.slice(0, wordIndex)),
    inside: word,
    after: fieldValue(sentence.slice(wordIndex + word.length)),
  }
}

export function buildGlyphZhFields(card: Card): Record<string, string> {
  const examples = exampleFields(card)
  const sourceDefinitions = card.sourceDefinitions?.length ? card.sourceDefinitions : card.definitions
  const targetDefinitions = card.targetDefinitions ?? []
  const cardMode = card.cardMode ?? 'reading'
  const vocab = cardMode === 'output' ? examples[0]?.sentence ?? card.word : card.word
  const cloze = clozeFields(vocab, examples[0]?.sentence)
  return {
    index: card.frequencyRank?.toString() ?? 'N/A',
    vocab: fieldValue(vocab),
    vocab_reading: fieldValue(card.pinyin),
    vocab_simplified: fieldValue(card.simplified || vocab, vocab),
    vocab_zhuyin: fieldValue(card.zhuyin),
    source_language_definition: fieldValue(sourceDefinitions.join('; ')),
    target_language_definition: fieldValue(targetDefinitions.join('; ')),
    part_of_speech: fieldValue(card.partOfSpeech === 'N/A' ? undefined : card.partOfSpeech, '-'),
    vocab_ruby: fieldValue(card.pinyin ? `<ruby>${card.word}<rt>${card.pinyin}</rt></ruby>` : card.word),
    example_sentence: examples[0]?.sentence ?? 'N/A',
    example_sentence_translation: examples[0]?.translation ?? 'N/A',
    example_sentence_2: examples[1]?.sentence ?? 'N/A',
    example_sentence_translation_2: examples[1]?.translation ?? 'N/A',
    example_sentence_3: examples[2]?.sentence ?? 'N/A',
    example_sentence_translation_3: examples[2]?.translation ?? 'N/A',
    example_sentence_4: examples[3]?.sentence ?? 'N/A',
    example_sentence_translation_4: examples[3]?.translation ?? 'N/A',
    example_sentence_5: examples[4]?.sentence ?? 'N/A',
    example_sentence_translation_5: examples[4]?.translation ?? 'N/A',
    example_sentence_6: examples[5]?.sentence ?? 'N/A',
    example_sentence_translation_6: examples[5]?.translation ?? 'N/A',
    example_sentence_pinyin: examples[0]?.pinyin ?? 'N/A',
    example_sentence_zhuyin: examples[0]?.zhuyin ?? 'N/A',
    example_sentence_pinyin_2: examples[1]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_2: examples[1]?.zhuyin ?? 'N/A',
    example_sentence_pinyin_3: examples[2]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_3: examples[2]?.zhuyin ?? 'N/A',
    example_sentence_pinyin_4: examples[3]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_4: examples[3]?.zhuyin ?? 'N/A',
    example_sentence_pinyin_5: examples[4]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_5: examples[4]?.zhuyin ?? 'N/A',
    example_sentence_pinyin_6: examples[5]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_6: examples[5]?.zhuyin ?? 'N/A',
    vocab_audio: 'N/A',
    example_audio: 'N/A',
    example_audio_2: 'N/A',
    example_audio_3: 'N/A',
    example_audio_4: 'N/A',
    example_audio_5: 'N/A',
    example_audio_6: 'N/A',
    note_short: fieldValue(card.nuanceTranslations?.[card.sourceLanguage ?? 'en'] ?? card.nuance),
    note_full: fieldValue(card.userNotes),
    nuance_target: fieldValue(card.language === 'zh' ? card.nuanceTranslations?.zh : undefined),
    nuance_source_language: 'EN',
    nuance_target_language: card.language.toUpperCase(),
    cloze_before: cloze.before,
    cloze_inside: cloze.inside,
    cloze_after: cloze.after,
    context: fieldValue(card.context),
  }
}

export function buildGlyphZhOutputFields(card: Card): Record<string, string> {
  const examples = exampleFields(card).slice(0, 3)
  return {
    index: card.frequencyRank?.toString() ?? 'N/A',
    part_of_speech: fieldValue(card.partOfSpeech === 'N/A' ? undefined : card.partOfSpeech, '-'),
    output_prompt: fieldValue(card.outputPrompt || card.word),
    context: fieldValue(card.context),
    note_full: fieldValue(card.userNotes),
    example_sentence: examples[0]?.sentence ?? 'N/A',
    example_sentence_translation: examples[0]?.translation ?? 'N/A',
    example_sentence_pinyin: examples[0]?.pinyin ?? 'N/A',
    example_sentence_zhuyin: examples[0]?.zhuyin ?? 'N/A',
    example_audio: 'N/A',
    example_nuance: examples[0]?.nuance ?? 'N/A',
    example_sentence_2: examples[1]?.sentence ?? 'N/A',
    example_sentence_translation_2: examples[1]?.translation ?? 'N/A',
    example_sentence_pinyin_2: examples[1]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_2: examples[1]?.zhuyin ?? 'N/A',
    example_audio_2: 'N/A',
    example_nuance_2: examples[1]?.nuance ?? 'N/A',
    example_sentence_3: examples[2]?.sentence ?? 'N/A',
    example_sentence_translation_3: examples[2]?.translation ?? 'N/A',
    example_sentence_pinyin_3: examples[2]?.pinyin ?? 'N/A',
    example_sentence_zhuyin_3: examples[2]?.zhuyin ?? 'N/A',
    example_audio_3: 'N/A',
    example_nuance_3: examples[2]?.nuance ?? 'N/A',
  }
}

export function buildGlyphJaOutputFields(card: Card): Record<string, string> {
  const examples = exampleFields(card).slice(0, 3)
  return {
    index: card.frequencyRank?.toString() ?? 'N/A',
    part_of_speech: fieldValue(card.partOfSpeech === 'N/A' ? undefined : card.partOfSpeech, '-'),
    output_prompt: fieldValue(card.outputPrompt || card.word),
    context: fieldValue(card.context),
    note_full: fieldValue(card.userNotes),
    example_sentence: examples[0]?.sentence ?? 'N/A',
    example_sentence_translation: examples[0]?.translation ?? 'N/A',
    example_sentence_reading: examples[0]?.pinyin ?? 'N/A',
    example_audio: 'N/A',
    example_nuance: examples[0]?.nuance ?? 'N/A',
    example_sentence_2: examples[1]?.sentence ?? 'N/A',
    example_sentence_translation_2: examples[1]?.translation ?? 'N/A',
    example_sentence_reading_2: examples[1]?.pinyin ?? 'N/A',
    example_audio_2: 'N/A',
    example_nuance_2: examples[1]?.nuance ?? 'N/A',
    example_sentence_3: examples[2]?.sentence ?? 'N/A',
    example_sentence_translation_3: examples[2]?.translation ?? 'N/A',
    example_sentence_reading_3: examples[2]?.pinyin ?? 'N/A',
    example_audio_3: 'N/A',
    example_nuance_3: examples[2]?.nuance ?? 'N/A',
  }
}

export function buildGlyphJaFields(card: Card): Record<string, string> {
  const examples = exampleFields(card)
  const sourceDefinitions = card.sourceDefinitions?.length ? card.sourceDefinitions : card.definitions
  const targetDefinitions = card.targetDefinitions ?? []
  const vocab = card.cardMode === 'output' ? card.traditional || examples[0]?.sentence || card.word : card.word
  const cloze = clozeFields(vocab, examples[0]?.sentence)
  return {
    index: card.frequencyRank?.toString() ?? 'N/A',
    vocab: fieldValue(vocab),
    vocab_reading: fieldValue(card.pinyin),
    source_language_definition: fieldValue(sourceDefinitions.join('; ')),
    target_language_definition: fieldValue(targetDefinitions.join('; ')),
    part_of_speech: fieldValue(card.partOfSpeech === 'N/A' ? undefined : card.partOfSpeech, '-'),
    vocab_ruby: card.pinyin ? `${vocab}[${card.pinyin}]` : vocab,
    example_sentence: examples[0]?.sentence ?? 'N/A',
    example_sentence_translation: examples[0]?.translation ?? 'N/A',
    example_sentence_2: examples[1]?.sentence ?? 'N/A',
    example_sentence_translation_2: examples[1]?.translation ?? 'N/A',
    example_sentence_3: examples[2]?.sentence ?? 'N/A',
    example_sentence_translation_3: examples[2]?.translation ?? 'N/A',
    example_sentence_4: examples[3]?.sentence ?? 'N/A',
    example_sentence_translation_4: examples[3]?.translation ?? 'N/A',
    example_sentence_5: examples[4]?.sentence ?? 'N/A',
    example_sentence_translation_5: examples[4]?.translation ?? 'N/A',
    example_sentence_6: examples[5]?.sentence ?? 'N/A',
    example_sentence_translation_6: examples[5]?.translation ?? 'N/A',
    example_sentence_reading: examples[0]?.pinyin ?? 'N/A',
    example_sentence_reading_2: examples[1]?.pinyin ?? 'N/A',
    example_sentence_reading_3: examples[2]?.pinyin ?? 'N/A',
    example_sentence_reading_4: examples[3]?.pinyin ?? 'N/A',
    example_sentence_reading_5: examples[4]?.pinyin ?? 'N/A',
    example_sentence_reading_6: examples[5]?.pinyin ?? 'N/A',
    vocab_audio: 'N/A',
    example_audio_2: 'N/A',
    example_audio_3: 'N/A',
    example_audio_4: 'N/A',
    example_audio_5: 'N/A',
    example_audio_6: 'N/A',
    example_audio: 'N/A',
    note_short: fieldValue(card.nuanceTranslations?.[card.sourceLanguage ?? 'en'] ?? card.nuance),
    note_full: fieldValue(card.userNotes),
    cloze_before: cloze.before,
    cloze_inside: cloze.inside,
    cloze_after: cloze.after,
    context: fieldValue(card.context),
  }
}

async function fetchTtsBlob(text: string, language: 'zh' | 'ja'): Promise<Blob> {
  return getCachedSpeech(`${language}:${text}`, async () => {
    let response: Response
    try {
      response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language }),
      })
    } catch {
      throw new Error('Could not reach the speech service. Start it with `python3 -m scripts.azure_tts_server`.')
    }
    if (!response.ok) {
      const contentType = response.headers.get('content-type') ?? ''
      const data = contentType.includes('application/json')
        ? await response.json().catch(() => null) as { error?: string } | null
        : null
      if (data?.error) throw new Error(data.error)
      if (response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504) {
        throw new Error('Could not reach the speech service on port 8766. Start `scripts.azure_tts_server` and retry sync.')
      }
      throw new Error(`Could not generate card audio (HTTP ${response.status}).`)
    }
    const audio = await response.blob()
    if (!audio.size) throw new Error('The speech service returned empty audio.')
    return audio
  })
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

async function storeAudio(text: string, kind: 'word' | 'example', language: 'zh' | 'ja'): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${language}:${kind}:${text}`))
  const hash = Array.from(new Uint8Array(digest)).slice(0, 12).map(byte => byte.toString(16).padStart(2, '0')).join('')
  const filename = `mnemo-${kind}-${hash}.mp3`
  const audio = await fetchTtsBlob(text, language)
  const stored = await invoke<string>('storeMediaFile', {
    filename,
    data: await blobToBase64(audio),
    deleteExisting: true,
  })
  return `[sound:${stored}]`
}

async function senseTag(card: Card): Promise<string | undefined> {
  if (!card.senseKey) return undefined
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(card.senseKey))
  const hash = Array.from(new Uint8Array(digest)).slice(0, 8).map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `mnemo-sense-${hash}`
}

export async function syncGlyphNote(deck: string, card: Card, knownNoteId?: number): Promise<AnkiNoteSync> {
  const modelName = card.language === 'ja'
    ? card.cardMode === 'output' ? GLYPH_JA_OUTPUT_MODEL : GLYPH_JA_MODEL
    : card.cardMode === 'output' ? GLYPH_ZH_OUTPUT_MODEL : GLYPH_ZH_MODEL
  const expectedFields = card.language === 'ja'
    ? card.cardMode === 'output' ? GLYPH_JA_OUTPUT_FIELDS : GLYPH_JA_FIELDS
    : card.cardMode === 'output' ? GLYPH_ZH_OUTPUT_FIELDS : GLYPH_ZH_FIELDS
  const modelFields = await invoke<string[]>('modelFieldNames', { modelName })
  const missingFields = expectedFields.filter(field => !modelFields.includes(field))
  if (missingFields.length) {
    throw new Error(`${modelName} is missing fields: ${missingFields.join(', ')}`)
  }

  const liveKnownNote = knownNoteId
    ? await invoke<Array<{ noteId: number; modelName: string }>>('notesInfo', { notes: [knownNoteId] })
    : []
  const tag = await senseTag(card)
  const existing = liveKnownNote.length && liveKnownNote[0].modelName === modelName
    ? [knownNoteId as number]
    : await invoke<number[]>('findNotes', {
        query: tag
          ? `deck:"${escapeAnkiSearchValue(deck)}" note:"${modelName}" tag:${tag}`
          : `deck:"${escapeAnkiSearchValue(deck)}" note:"${modelName}" "vocab:${escapeAnkiSearchValue(card.word)}"`,
      })
  if (existing.length > 1) {
    throw new Error(`More than one ${modelName} note exists for ${card.word} in ${deck}.`)
  }

  const examples = exampleFields(card)
  const outputMode = card.cardMode === 'output'
  const vocabText = outputMode ? examples[0]?.sentence ?? card.word : card.word
  const [vocabAudio, exampleAudio] = await Promise.all([
    outputMode ? Promise.resolve('N/A') : storeAudio(vocabText, 'word', card.language),
    examples[0]?.sentence && examples[0].sentence !== 'N/A'
      ? storeAudio(examples[0].sentence, 'example', card.language)
      : Promise.resolve('N/A'),
  ])
  const fields = {
    ...(card.language === 'ja'
      ? card.cardMode === 'output' ? buildGlyphJaOutputFields(card) : buildGlyphJaFields(card)
      : card.cardMode === 'output' ? buildGlyphZhOutputFields(card) : buildGlyphZhFields(card)),
    ...(outputMode ? { example_audio: exampleAudio } : { vocab_audio: vocabAudio, example_audio: exampleAudio }),
  }
  let noteId = existing[0]
  if (noteId !== undefined) {
    await invoke('updateNoteFields', { note: { id: noteId, fields } })
  } else {
    const created = await invoke<number | null>('addNote', {
      note: {
        deckName: deck,
        modelName,
        fields,
        options: {
          allowDuplicate: true,
          duplicateScope: 'deck',
        },
        tags: ['mnemo', ...(tag ? [tag] : [])],
      },
    })
    if (created === null) throw new Error(`Anki rejected the note for ${card.word}.`)
    noteId = created
  }

  const cardIds = await invoke<number[]>('findCards', { query: `nid:${noteId}` })
  return { noteId, cardIds }
}

export const createGlyphZhNote = syncGlyphNote
