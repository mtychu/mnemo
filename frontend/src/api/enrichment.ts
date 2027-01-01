import { getCachedSpeech } from './speechCache'
import type { IDBPDatabase } from 'idb'
import type { SourceLanguage, TargetLanguage } from '../languages'

/**
 * Enrichment API - AI-powered context, examples, and TTS.
 * 
 * Context and examples currently return placeholders.
 * 
 * Supports: Chinese (zh), Japanese (ja)
 */

export type Language = 'zh' | 'ja'

export interface ContextRequest {
  word: string
  language: Language
  definitions?: string[]      // From dictionary lookup
  userContext?: string        // User-provided context (e.g., "from restaurant menu")
}

export interface ContextResponse {
  nuance: string              // Usage nuance, register, common mistakes
  collocations: string[]      // Common word pairings
  notes: string               // Additional notes for Anki card
}

export interface ExampleRequest {
  word: string
  language: Language
  difficulty?: 'beginner' | 'intermediate' | 'advanced'
}

export interface ExampleResponse {
  sentence: string            // Example sentence using the word
  translation: string         // English translation
  pinyin?: string             // Computed locally for Chinese
  zhuyin?: string             // Computed locally for Chinese
  furigana?: string           // Anki-compatible Japanese reading markup
  reading?: string            // Kana reading returned by AI for Japanese
  source?: 'generated' | 'user'
  syncOrder?: number          // Order in Anki; the first selected example gets audio
  nuance?: string             // Candidate-specific register or situational note
  tone?: 'conversational' | 'neutral' | 'formal'
}

export type EnrichmentTask = 'definitions' | 'translate_definitions' | 'translate_example' | 'word_lookup' | 'nuance' | 'examples' | 'output' | 'part_of_speech'
export interface WordLookupCandidate {
  word: string
  simplified: string
  definition: string
  nuance?: string
  reading?: string
}
export type ContentLanguage = SourceLanguage

export interface EnrichmentRequest {
  word: string
  task: EnrichmentTask
  definition?: string
  definitions?: string[]
  sentence?: string
  userContext?: string
  language: ContentLanguage
  sourceLanguage?: SourceLanguage
  targetLanguage?: TargetLanguage
  exampleCount?: 1 | 2 | 3 | 4 | 5 | 6
  includeTranslation?: boolean
  difficulty?: 'beginner' | 'intermediate' | 'advanced'
  avoidExamples?: string[]
}

export interface EnrichmentResult {
  definitions?: string[]
  nuance?: string
  translation?: string
  partOfSpeech?: string
  examples?: ExampleResponse[]
  wordLookup?: WordLookupCandidate[]
}

export interface TTSRequest {
  text: string
  language: Language
  voice?: 'male' | 'female'
  speed?: 'slow' | 'normal' | 'fast'
}

export interface SpeakOptions {
  // For Chinese, indicate whether the primary text is traditional or simplified.
  zhScript?: 'traditional' | 'simplified'
  // Optional alternate form (e.g., simplified fallback for zh-CN voices).
  fallbackText?: string
}

export async function getCachedEnrichment(
  db: IDBPDatabase<any>,
  req: EnrichmentRequest,
): Promise<EnrichmentResult | null> {
  const cacheKey = enrichmentCacheKey(req)
  let cached: string | undefined
  try {
    cached = await db.get('meta', cacheKey) as string | undefined
  } catch {
    cached = undefined
  }
  if (cached) {
    try {
      return JSON.parse(cached) as EnrichmentResult
    } catch {
      await db.delete('meta', cacheKey).catch(() => undefined)
    }
  }
  return null
}

function enrichmentCacheKey(req: EnrichmentRequest): string {
  const version = req.task === 'output' ? 'output-v4:' : req.task === 'examples' ? 'examples-v2:' : ''
  return `enrichment-cache:${version}${JSON.stringify(req)}`
}

function exampleBankKey(req: EnrichmentRequest): string {
  return `example-bank:${JSON.stringify({
    task: req.task,
    promptVersion: req.task === 'output' ? 4 : 2,
    sourceLanguage: req.sourceLanguage ?? 'en',
    targetLanguage: req.targetLanguage ?? req.language,
    word: req.word,
    definition: req.definition ?? '',
    userContext: req.userContext ?? '',
    language: req.language,
    difficulty: req.difficulty ?? 'advanced',
    includeTranslation: Boolean(req.includeTranslation),
  })}`
}

async function getExampleBank(db: IDBPDatabase<any>, req: EnrichmentRequest): Promise<ExampleResponse[]> {
  try {
    const stored = await db.get('meta', exampleBankKey(req)) as string | undefined
    return stored ? JSON.parse(stored) as ExampleResponse[] : []
  } catch {
    return []
  }
}

async function saveExampleBank(db: IDBPDatabase<any>, req: EnrichmentRequest, examples: ExampleResponse[]): Promise<void> {
  const unique = examples.filter((example, index, all) =>
    all.findIndex(candidate => candidate.sentence === example.sentence) === index,
  )
  await db.put('meta', JSON.stringify(unique), exampleBankKey(req)).catch(() => undefined)
}

/** Return previously requested content from IndexedDB, or make one explicit model request. */
export async function getEnrichment(
  db: IDBPDatabase<any>,
  req: EnrichmentRequest,
): Promise<EnrichmentResult> {
  const cached = await getCachedEnrichment(db, req)
  if (cached) return cached

  let request = req
  let reusedExamples: ExampleResponse[] = []
  if (req.task === 'examples' || req.task === 'output') {
    const requestedCount = req.exampleCount ?? 1
    const avoided = new Set(req.avoidExamples ?? [])
    const bank = await getExampleBank(db, req)
    reusedExamples = bank.filter(example => !avoided.has(example.sentence)).slice(0, requestedCount)
    if (reusedExamples.length >= requestedCount) return { examples: reusedExamples }
    const missingCount = requestedCount - reusedExamples.length
    request = {
      ...req,
      exampleCount: missingCount as EnrichmentRequest['exampleCount'],
      avoidExamples: [...new Set([...(req.avoidExamples ?? []), ...reusedExamples.map(example => example.sentence)])],
    }
  }

  let response: Response
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 45_000)
  try {
    response = await fetch('/api/enrich', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    })
  } catch (requestError) {
    if (requestError instanceof DOMException && requestError.name === 'AbortError') {
      throw new Error('Card enrichment timed out after 45 seconds. Try again later.')
    }
    throw new Error('Could not reach the local enrichment service. Make sure it is running.')
  } finally {
    window.clearTimeout(timeout)
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null
    if (response.status === 502 || response.status === 503) {
      throw new Error('The local enrichment service is unavailable. Start it with `python3 -m scripts.azure_tts_server`.')
    }
    throw new Error(data?.error || `Card enrichment failed with HTTP ${response.status}.`)
  }

  const generated = await response.json() as EnrichmentResult
  const result = req.task === 'examples' || req.task === 'output'
    ? { ...generated, examples: [...reusedExamples, ...(generated.examples ?? [])] }
    : generated
  if (req.task === 'examples' || req.task === 'output') {
    await saveExampleBank(db, req, [
      ...await getExampleBank(db, req),
      ...(result.examples ?? []),
    ])
  }
  const cacheKey = enrichmentCacheKey(req)
  await db.put('meta', JSON.stringify(result), cacheKey).catch(() => undefined)
  return result
}

// ============================================================
// PLACEHOLDER IMPLEMENTATIONS
// These will be replaced with real API calls
// ============================================================

/**
 * Get AI-generated context for a word.
 * 
 * Future prompt strategy (token-efficient):
 * ```
 * Word: {word}
 * Defs: {definitions joined}
 * Context: {userContext}
 * 
 * Reply JSON: {nuance, collocations[], notes}
 * - nuance: 1 sentence on usage/register
 * - collocations: 3-5 common pairings
 * - notes: learner tips (common mistakes, similar words)
 * Keep each field under 50 words.
 * ```
 */
export async function getContext(req: ContextRequest): Promise<ContextResponse> {
  // Placeholder - simulate API delay
  await delay(500)
  
  return {
    nuance: `[Placeholder] "${req.word}" is commonly used in casual conversation.`,
    collocations: ['很' + req.word, req.word + '的'],
    notes: `[Placeholder] Often confused with similar-sounding words. Pay attention to tone.`
  }
}

/**
 * Get an example sentence using the word.
 * 
 * Future prompt:
 * ```
 * Word: {word} ({language})
 * Level: {difficulty}
 * 
 * Give 1 natural example sentence with translation.
 * Format: {sentence}|{translation}|{reading}
 * ```
 */
export async function getExample(req: ExampleRequest): Promise<ExampleResponse> {
  await delay(500)
  
  if (req.language === 'zh') {
    return {
      sentence: `[Placeholder] 這個${req.word}很有用。`,
      translation: `[Placeholder] This ${req.word} is very useful.`,
      pinyin: `Zhège ${req.word} hěn yǒuyòng.`
    }
  } else {
    return {
      sentence: `[Placeholder] この${req.word}はとても便利です。`,
      translation: `[Placeholder] This ${req.word} is very convenient.`,
      furigana: `この${req.word}はとてもべんりです。`
    }
  }
}

/**
 * Get TTS audio for text.
 * 
 * Returns a blob URL that can be played with <audio>.
 */
export async function getTTS(req: TTSRequest): Promise<string | null> {
  const audio = await getCachedSpeech(`${req.language}:${req.text}`, async () => {
    let response: Response
    try {
      response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: req.text, language: req.language }),
      })
    } catch {
      throw new Error('Could not reach the local speech service. Make sure it is running.')
    }

    if (!response.ok) {
      const data = await response.json().catch(() => null) as { error?: string } | null
      throw new Error(data?.error || 'Speech request failed. Check that the local speech service is running.')
    }
    return response.blob()
  })
  return URL.createObjectURL(audio)
}

let activeAudio: HTMLAudioElement | null = null
let activeAudioUrl: string | null = null
let speechRequestId = 0

/**
 * Wait until browser voices are available.
 */
async function getVoicesReady(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return []

  const synth = speechSynthesis
  let voices = synth.getVoices()
  if (voices.length > 0) return voices

  voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
    const timeout = window.setTimeout(() => resolve(synth.getVoices()), 1200)
    synth.onvoiceschanged = () => {
      window.clearTimeout(timeout)
      resolve(synth.getVoices())
    }
    // Trigger voice list loading in some browsers.
    synth.getVoices()
  })

  return voices
}

function pickVoice(
  voices: SpeechSynthesisVoice[],
  language: Language,
  preferOnline: boolean,
  zhScript: 'traditional' | 'simplified'
): SpeechSynthesisVoice | undefined {
  const candidates = voices.filter(v => v.lang.toLowerCase().startsWith(language))
  if (candidates.length === 0) return undefined

  const onlineFirst = [...candidates].sort((a, b) => {
    const scoreA = (a.localService ? 0 : 2) + (a.default ? 1 : 0)
    const scoreB = (b.localService ? 0 : 2) + (b.default ? 1 : 0)
    return scoreB - scoreA
  })
  const localFirst = [...candidates].sort((a, b) => {
    const scoreA = (a.localService ? 2 : 0) + (a.default ? 1 : 0)
    const scoreB = (b.localService ? 2 : 0) + (b.default ? 1 : 0)
    return scoreB - scoreA
  })

  const ordered = preferOnline ? onlineFirst : localFirst

  if (language !== 'zh') return ordered[0]

  const zhTraditional = ordered.find(v => /(zh-tw|zh-hk|hant)/i.test(v.lang))
  const zhSimplified = ordered.find(v => /(zh-cn|zh-sg|hans)/i.test(v.lang))

  if (zhScript === 'traditional') return zhTraditional ?? ordered[0]
  return zhSimplified ?? ordered[0]
}

/**
 * Play TTS audio.
 *
 * Chinese uses the local Azure Speech service; Japanese uses browser speech.
 */
export async function speak(
  text: string,
  language: Language,
  _options?: SpeakOptions
): Promise<void> {
  const requestId = ++speechRequestId
  if (activeAudio) {
    activeAudio.pause()
    activeAudio = null
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl)
    activeAudioUrl = null
  }
  if ('speechSynthesis' in window) speechSynthesis.cancel()

  if (language === 'zh' || language === 'ja') {
    try {
      const audioUrl = await getTTS({ text, language })
      if (!audioUrl) throw new Error('No speech audio was returned.')
      if (requestId !== speechRequestId) {
        URL.revokeObjectURL(audioUrl)
        return
      }
      const audio = new Audio(audioUrl)
      activeAudio = audio
      activeAudioUrl = audioUrl
      const releaseAudio = () => {
        if (activeAudio === audio) {
          activeAudio = null
          activeAudioUrl = null
          URL.revokeObjectURL(audioUrl)
        }
      }
      audio.onended = releaseAudio
      audio.onerror = releaseAudio
      try {
        await audio.play()
      } catch (error) {
        releaseAudio()
        throw error
      }
    } catch (error) {
      if (requestId === speechRequestId) {
        window.alert(error instanceof Error ? error.message : 'Could not play speech audio.')
      }
    }
    return
  }

  if (!('speechSynthesis' in window)) return

  const synth = speechSynthesis
  await new Promise(r => setTimeout(r, 40))

  const voices = await getVoicesReady()
  const preferOnline = navigator.onLine
  const chosenVoice = pickVoice(voices, language, preferOnline, 'traditional')
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'ja-JP'
  utterance.rate = 0.85
  if (chosenVoice) utterance.voice = chosenVoice

  await new Promise<void>((resolve) => {
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
    synth.speak(utterance)
  })
}

// ============================================================
// FUTURE: Real API implementation
// ============================================================

/**
 * Token-efficient prompt template for context enrichment.
 * Target: ~100 input tokens, ~150 output tokens
 */
export const CONTEXT_PROMPT_TEMPLATE = `Word: {word}
Defs: {definitions}
User context: {userContext}

JSON response format:
{"nuance":"<1 sentence: usage register, formality>","collocations":["<3-5 common pairings>"],"notes":"<learner tips: mistakes, similar words, mnemonics>"}

Rules:
- Each field max 40 words
- Be specific to this word
- {language} language`

/**
 * Token-efficient prompt for example sentences.
 */
export const EXAMPLE_PROMPT_TEMPLATE = `Word: {word} ({language})
Level: {difficulty}

One natural sentence with translation.
Format: sentence|translation|reading`

// ============================================================
// HELPERS
// ============================================================

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
