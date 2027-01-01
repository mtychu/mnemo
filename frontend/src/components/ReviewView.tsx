import { useState, useEffect, useRef } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { ArrowLeft, Check, ChevronRight, List, Plus, Search as SearchIcon, Undo2, Volume2, X } from 'lucide-react'
import { Accordion, AccordionDetails, AccordionSummary, Button, Checkbox, FormControlLabel, IconButton, TextField } from '@mui/material'
import { isDictionaryWord, isWordKnown, lookupWithVariants, search } from '../db/dictionary'
import type { DictEntry } from '../db/dictionary'
import type { IDBPDatabase } from 'idb'
import type { ImportedWord } from './ImportView'
import { getEnrichment, type ContentLanguage, type EnrichmentTask, type ExampleResponse } from '../api/enrichment'
import { getPronunciation, getDictionaryPronunciations, getSentencePronunciations, type ChinesePronunciation } from '../api/pronunciation'
import type { SourceLanguage, TargetLanguage } from '../languages'
import { sourceLanguageNames, targetLanguages } from '../languages'
import { getChineseFrequencyRank } from '../api/frequency'
import { tokenizeChinese } from '../api/anki'
import { useSpeech } from '../api/useSpeech'
import { createCardFromEntry, getCardByWord, saveCardWithUndo } from '../db/cards'
import { markKnownForReview, markSelectedExampleWordsKnown, restoreReviewChange, type ReviewChange } from '../db/reviewUndo'
import { clearReviewQueue, saveReviewQueue } from '../db/reviewQueue'
import { createSenseChoices, groupMeanings, type SenseChoice } from './reviewLogic'
import { ExampleGenerationControls, readExampleCount, readExampleDifficulty, type ExampleCount, type ExampleDifficulty } from './ExampleGenerationControls'
import { ShortcutHint, useShortcut } from '../shortcuts'
import './ReviewView.css'

interface ReviewViewProps {
  words: ImportedWord[]
  db: IDBPDatabase<any>
  targetLanguage: TargetLanguage
  sourceLanguage: SourceLanguage
  alreadyKnownCount: number
  initialIndex?: number
  onExit: () => void
  onDone: () => void
}

type ReviewState = 'prompt' | 'lookup' | 'done'
type NuanceValues = Record<ContentLanguage, string | null>
type NuanceOpen = Record<ContentLanguage, boolean>

interface ReviewSnapshot {
  index: number
  words: ImportedWord[]
  componentSuggestions: string[] | null
  selectedComponents: Set<string>
  state: ReviewState
  results: DictEntry[]
  senseChoices: SenseChoice[]
  englishDefinitions: string[] | null
  englishError: string | null
  dictionaryMiss: boolean | null
  selectedSenseKeys: string[]
  knownCount: number
  lookupCount: number
  generatedExamples: ExampleResponse[]
  customExampleText: string
  customExampleReading: { pinyin: string; zhuyin: string }
  translations: Record<string, string>
  translationErrors: Record<string, string>
  preferredExample: number | null
  selectedExampleSentences: string[]
  exampleDefinition: string
  exampleError: string | null
  loadingExamples: boolean
  nuances: NuanceValues
  nuanceOpen: NuanceOpen
  error: string | null
}

interface ReviewUndoStep {
  snapshot: ReviewSnapshot
  changes?: ReviewChange[]
}

type MobilePanel = 'queue' | 'dictionary' | null

function ReviewQueue({ words, currentIndex, targetLanguage }: { words: ImportedWord[]; currentIndex: number; targetLanguage: TargetLanguage }) {
  const currentItemRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    currentItemRef.current?.scrollIntoView({ block: 'nearest' })
  }, [currentIndex])
  return (
    <div className="review-queue-list">
      {words.map((item, index) => (
        <div
          ref={index === currentIndex ? currentItemRef : undefined}
          className="review-queue-item"
          data-state={index === currentIndex ? 'current' : index < currentIndex ? 'reviewed' : 'upcoming'}
          key={`${item.word}-${index}`}
        >
          <span className="review-queue-index">{index + 1}</span>
          <span className="review-queue-word" lang={targetLanguages[targetLanguage].htmlLang}>{item.word}</span>
          {item.context && <span className="review-queue-context">{item.context}</span>}
        </div>
      ))}
    </div>
  )
}

function DictionarySidebar({ db, targetLanguage, queuedWords, onAddWord }: { db: IDBPDatabase<any>; targetLanguage: TargetLanguage; queuedWords: ImportedWord[]; onAddWord: (word: string) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<DictEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const trimmed = query.trim()
    if (!trimmed) {
      setResults([])
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    void search(db, trimmed, 20, targetLanguage).then(found => {
      if (active) setResults(found)
    }).catch(requestError => {
      if (active) setError(requestError instanceof Error ? requestError.message : 'Dictionary search failed.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [db, query, targetLanguage])

  return (
    <div className="dictionary-sidebar-content">
      <label className="dictionary-search-label" htmlFor="review-dictionary-search">Dictionary</label>
      <div className="dictionary-search-control">
        <SearchIcon size={16} aria-hidden="true" />
        <TextField
          id="review-dictionary-search"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={`Search ${targetLanguages[targetLanguage].name} or an entry`}
          slotProps={{ htmlInput: { autoComplete: 'off' } }}
          size="small"
          fullWidth
        />
      </div>
      {error && <p className="dictionary-panel-error" role="alert">{error}</p>}
      {loading && <p className="dictionary-panel-status" role="status">Searching…</p>}
      {!loading && query.trim() && results.length === 0 && !error && (
        <p className="dictionary-panel-status">No matching entries.</p>
      )}
      <div className="dictionary-sidebar-results">
        {results.map((entry, index) => {
          const queued = queuedWords.some(item => item.word === entry.t || item.word === entry.s)
          return (
          <article className="dictionary-sidebar-result" key={`${entry.t}-${entry.s}-${entry.p}-${index}`}>
            <div className="dictionary-result-heading">
              <strong lang={targetLanguages[targetLanguage].htmlLang}>{entry.t}</strong>
              {entry.t !== entry.s && <span lang={targetLanguage === 'zh' ? 'zh-Hans' : targetLanguages[targetLanguage].htmlLang}>({entry.s})</span>}
              <IconButton
                className="dictionary-add-queue-btn"
                onClick={() => onAddWord(entry.t)}
                disabled={queued}
                aria-label={queued ? `${entry.t} is already in the review queue` : `Add ${entry.t} to review queue`}
                title={queued ? 'Already in queue' : 'Add to queue'}
              >
                {queued ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              </IconButton>
            </div>
            <PronunciationDetails text={entry.t} targetLanguage={targetLanguage} dictionaryReading={entry.p} />
            <ul className={entry.definitionLanguage === targetLanguage ? 'dictionary-result-definitions target-language' : 'dictionary-result-definitions'}>
              {entry.d.map((definition, definitionIndex) => (
                <li key={definitionIndex} lang={entry.definitionLanguage === targetLanguage ? targetLanguages[targetLanguage].htmlLang : undefined}>{definition}</li>
              ))}
            </ul>
            {entry.source && <p className="dictionary-result-source">{entry.source}</p>}
          </article>
          )
        })}
      </div>
    </div>
  )
}

function handleCardClick(event: MouseEvent<HTMLElement>, select: () => void) {
  const target = event.target as HTMLElement
  if (target.closest?.('button, summary, details, a, input, textarea')) return
  const selection = window.getSelection?.()
  if (selection && !selection.isCollapsed && selection.rangeCount > 0 && selection.getRangeAt(0).intersectsNode(event.currentTarget)) return
  select()
}

export function PronunciationDetails({ text, targetLanguage = 'zh', dictionaryReading, dictionaryDb, sentenceWord, sentenceReadings, defaultOpen = false, children }: {
  text: string
  targetLanguage?: TargetLanguage
  dictionaryReading?: string
  dictionaryDb?: IDBPDatabase<any>
  sentenceWord?: string
  sentenceReadings?: string[]
  defaultOpen?: boolean
  children?: ReactNode
}) {
  const [readings, setReadings] = useState<ChinesePronunciation[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [readingError, setReadingError] = useState<string | null>(null)
  const [open, setOpen] = useState(defaultOpen)
  const [attempt, setAttempt] = useState(0)
  const sentenceReadingsKey = JSON.stringify(sentenceReadings ?? [])

  useEffect(() => {
    if (defaultOpen) setOpen(true)
  }, [defaultOpen])

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setReadingError(null)
    setReadings(null)
    const resolveReadings = async () => {
      if (dictionaryDb) {
        const entries = await lookupWithVariants(dictionaryDb, text, targetLanguage)
        if (targetLanguage === 'ja') return entries.map(entry => ({ pinyin: entry.p, zhuyin: '' })).filter(reading => reading.pinyin)
        const dictionaryReadings = await getDictionaryPronunciations(entries.map(entry => entry.p))
        return dictionaryReadings.length ? dictionaryReadings : [await getPronunciation(text, targetLanguage)]
      }
      if (sentenceWord) {
        if (targetLanguage === 'ja') return [{ pinyin: dictionaryReading || JSON.parse(sentenceReadingsKey)[0] || '', zhuyin: '' }]
        return getSentencePronunciations(text, sentenceWord, JSON.parse(sentenceReadingsKey) as string[])
      }
      return [await getPronunciation(text, targetLanguage, dictionaryReading)]
    }
    void resolveReadings().then(result => {
      if (active) setReadings(result)
    }).catch(requestError => {
      if (active) setReadingError(requestError instanceof Error ? requestError.message : 'Could not load pronunciation.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [open, text, targetLanguage, dictionaryReading, dictionaryDb, sentenceWord, sentenceReadingsKey, attempt])

  return (
    <Accordion
      className="reveal-details reading-reveal"
      expanded={open}
      onChange={(_, expanded) => setOpen(expanded)}
      disableGutters
      elevation={0}
    >
      <AccordionSummary aria-label={`Show ${targetLanguages[targetLanguage].readingLabel}`} title={targetLanguages[targetLanguage].readingLabel} expandIcon={<ChevronRight size={16} aria-hidden="true" />}>
        <span aria-hidden="true">{targetLanguage === 'ja' ? '読' : 'ㄅ'}</span>
      </AccordionSummary>
      <AccordionDetails className="reveal-content">
        {loading && <p>Loading reading…</p>}
        {readings && readings.length > 1 && <p>Possible readings</p>}
        {readings?.map(reading => (
          <div className="pronunciation-reading" key={`${reading.pinyin}:${reading.zhuyin}`}>
            <p>{reading.pinyin}</p>{reading.zhuyin && <p lang="zh-Bopo">{reading.zhuyin}</p>}
          </div>
        ))}
        {readingError && <p role="alert">{readingError} <Button size="small" onClick={() => setAttempt(previous => previous + 1)}>Retry</Button></p>}
        {children}
      </AccordionDetails>
    </Accordion>
  )
}

/**
 * Review imported words one at a time.
 * 
 * Flow for each word:
 * 1. Show the word (and context if provided)
 * 2. User chooses: "I know this" or "Look it up"
 * 3. If lookup: show dictionary results
 * 4. Optional: "More context" for AI enrichment
 * 5. "Got it" to continue
 */
export function ReviewView({ words, db, targetLanguage, sourceLanguage, alreadyKnownCount, initialIndex = 0, onExit, onDone }: ReviewViewProps) {
  const { play, loadingText } = useSpeech()
  const [reviewWords, setReviewWords] = useState<ImportedWord[]>(() => [...words])
  const [currentIndex, setCurrentIndex] = useState(() => Math.min(initialIndex, Math.max(0, words.length - 1)))
  const [state, setState] = useState<ReviewState>('prompt')
  const [results, setResults] = useState<DictEntry[]>([])
  const [senseChoices, setSenseChoices] = useState<SenseChoice[]>([])
  const [englishDefinitions, setEnglishDefinitions] = useState<string[] | null>(null)
  const [englishLoading, setEnglishLoading] = useState(false)
  const [englishError, setEnglishError] = useState<string | null>(null)
  const [dictionaryMiss, setDictionaryMiss] = useState<boolean | null>(null)
  const [selectedSenseKeys, setSelectedSenseKeys] = useState<string[]>([])
  const [knownCount, setKnownCount] = useState(0)
  const [lookupCount, setLookupCount] = useState(0)
  const [generatedExamples, setGeneratedExamples] = useState<ExampleResponse[]>([])
  const [customExampleText, setCustomExampleText] = useState('')
  const [customExampleReading, setCustomExampleReading] = useState<{ pinyin: string; zhuyin: string }>({ pinyin: '', zhuyin: '' })
  const [translations, setTranslations] = useState<Record<string, string>>({})
  const [translationLoading, setTranslationLoading] = useState<Record<string, boolean>>({})
  const [translationErrors, setTranslationErrors] = useState<Record<string, string>>({})
  const [preferredExample, setPreferredExample] = useState<number | null>(null)
  const [selectedExampleSentences, setSelectedExampleSentences] = useState<string[]>([])
  const [exampleDefinition, setExampleDefinition] = useState('')
  const [loadingExamples, setLoadingExamples] = useState(false)
  const [exampleDifficulty, setExampleDifficulty] = useState<ExampleDifficulty>(readExampleDifficulty)
  const [exampleCount, setExampleCount] = useState<ExampleCount>(readExampleCount)
  const [exampleError, setExampleError] = useState<string | null>(null)
  const [nuances, setNuances] = useState<NuanceValues>({ en: null, zh: null, ja: null })
  const [nuanceOpen, setNuanceOpen] = useState<NuanceOpen>({ en: false, zh: false, ja: false })
  const [nuanceErrors, setNuanceErrors] = useState<NuanceValues>({ en: null, zh: null, ja: null })
  const [nuanceLoading, setNuanceLoading] = useState<ContentLanguage | null>(null)
  const [loadingLookup, setLoadingLookup] = useState(false)
  const [loadingTask, setLoadingTask] = useState<EnrichmentTask | null>(null)
  const [saving, setSaving] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [componentSuggestions, setComponentSuggestions] = useState<string[] | null>(null)
  const [selectedComponents, setSelectedComponents] = useState<Set<string>>(new Set())
  const [loadingComponents, setLoadingComponents] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>(null)
  const requestId = useRef(0)
  const history = useRef<ReviewUndoStep[]>([])
  const restoredNuance = useRef<{ word: string; definitions: string; values: NuanceValues; open: NuanceOpen } | null>(null)

  const currentWord = reviewWords[currentIndex] ?? { word: '', context: '', importOrigin: 'text-analysis' as const }
  const progress = reviewWords.length ? (currentIndex / reviewWords.length) * 100 : 100
  const { target: targetChoices, localEnglish: dictionaryEnglishChoices, english: englishChoices, selectable } = groupMeanings(senseChoices, englishDefinitions, targetLanguage, sourceLanguage)
  const nuanceLanguages = [...new Set([sourceLanguage, targetLanguage])] as SourceLanguage[]
  const hasDictionaryDefinitions = senseChoices.some(choice => choice.entry !== null)
  const selectedSenses = selectable.filter(choice => selectedSenseKeys.includes(choice.key))
  const selectedDefinitions = selectedSenses.map(choice => choice.definition).join('; ')
  const readingEntries = selectedSenses.length > 0 && selectedSenses.every(choice => choice.entry?.p?.trim())
    ? selectedSenses.map(choice => choice.entry as DictEntry)
    : results
  const headerEntry = state === 'lookup'
    ? results.find(entry => entry.t === currentWord.word || entry.s === currentWord.word) ?? results[0]
    : undefined
  const exampleReadings = readingEntries.every(entry => entry.p?.trim()) ? readingEntries.map(entry => entry.p) : []
  const customExample: ExampleResponse | null = customExampleText.trim()
    ? { sentence: customExampleText.trim(), translation: translations[customExampleText.trim()] ?? '', ...customExampleReading, source: 'user' }
    : null
  const allExamples = customExample ? [customExample, ...generatedExamples] : generatedExamples

  useEffect(() => {
    if (reviewWords.length === 0) {
      void clearReviewQueue(db, targetLanguage)
      return
    }
    void saveReviewQueue(db, { words: reviewWords, currentIndex, alreadyKnownCount }, targetLanguage)
  }, [db, reviewWords, currentIndex, alreadyKnownCount, targetLanguage])

  useEffect(() => {
    let active = true
    void getCardByWord(db, currentWord.word).then(card => {
      if (!active) return
      const savedExamples = card?.examples ?? []
      const savedCustom = savedExamples.find(example => example.source === 'user')
      setGeneratedExamples(savedExamples.filter(example => example.source !== 'user'))
      const initialCustom = savedCustom?.sentence ?? currentWord.exampleSentence ?? ''
      setCustomExampleText(initialCustom)
      setCustomExampleReading({
        pinyin: savedCustom?.pinyin ?? '',
        zhuyin: savedCustom?.zhuyin ?? '',
      })
      const ordered = savedExamples.some(example => example.syncOrder !== undefined)
        ? [...savedExamples].filter(example => example.syncOrder !== undefined).sort((first, second) => (first.syncOrder ?? 0) - (second.syncOrder ?? 0)).map(example => example.sentence)
        : savedExamples.slice(0, 2).map(example => example.sentence)
      setSelectedExampleSentences(ordered)
      if (initialCustom) setPreferredExample(0)
      else if (ordered.length) setPreferredExample(0)
    })
    return () => { active = false }
  }, [db, currentWord.word, currentWord.exampleSentence])

  const resetWord = () => {
    setState('prompt')
    setResults([])
    setSenseChoices([])
    setEnglishDefinitions(null)
    setEnglishLoading(false)
    setEnglishError(null)
    setDictionaryMiss(null)
    setSelectedSenseKeys([])
    setGeneratedExamples([])
    setCustomExampleText('')
    setCustomExampleReading({ pinyin: '', zhuyin: '' })
    setTranslations({})
    setTranslationLoading({})
    setTranslationErrors({})
    setPreferredExample(null)
    setSelectedExampleSentences([])
    setExampleDefinition('')
    setExampleError(null)
    setLoadingExamples(false)
    setNuances({ en: null, zh: null, ja: null })
    setNuanceOpen({ en: false, zh: false, ja: false })
    setNuanceErrors({ en: null, zh: null, ja: null })
    setNuanceLoading(null)
    setComponentSuggestions(null)
    setSelectedComponents(new Set())
    setLoadingComponents(false)
    setError(null)
  }

  const captureSnapshot = (): ReviewSnapshot => ({
    index: currentIndex,
    words: [...reviewWords],
    componentSuggestions,
    selectedComponents: new Set(selectedComponents),
    state,
    results,
    senseChoices,
    englishDefinitions,
    englishError,
    dictionaryMiss,
    selectedSenseKeys,
    knownCount,
    lookupCount,
    generatedExamples,
    customExampleText,
    customExampleReading,
    translations,
    translationErrors,
    preferredExample,
    selectedExampleSentences,
    exampleDefinition,
    exampleError,
    loadingExamples,
    nuances,
    nuanceOpen,
    error,
  })

  const rememberAction = (snapshot: ReviewSnapshot, change?: ReviewChange | ReviewChange[]) => {
    history.current.push({ snapshot, changes: change ? (Array.isArray(change) ? change : [change]) : undefined })
    setCanUndo(true)
  }

  const handleUndo = async () => {
    const step = history.current.at(-1)
    if (!step || undoing || saving || loadingTask || englishLoading || Object.values(translationLoading).some(Boolean)) return
    setUndoing(true)
    try {
      if (step.changes) {
        for (const change of [...step.changes].reverse()) await restoreReviewChange(db, change)
      }
      requestId.current += 1
      history.current.pop()
      setCanUndo(history.current.length > 0)
      const previous = step.snapshot
      setReviewWords(previous.words)
      setComponentSuggestions(previous.componentSuggestions)
      setSelectedComponents(new Set(previous.selectedComponents))
      setCurrentIndex(previous.index)
      setState(previous.state)
      setResults(previous.results)
      setSenseChoices(previous.senseChoices)
      setEnglishDefinitions(previous.englishDefinitions)
      setEnglishError(previous.englishError)
      setEnglishLoading(false)
      setDictionaryMiss(previous.dictionaryMiss)
      setSelectedSenseKeys(previous.selectedSenseKeys)
      setKnownCount(previous.knownCount)
      setLookupCount(previous.lookupCount)
      setGeneratedExamples(previous.generatedExamples)
      setCustomExampleText(previous.customExampleText)
      setCustomExampleReading(previous.customExampleReading)
      setTranslations(previous.translations)
      setTranslationLoading({})
      setTranslationErrors(previous.translationErrors)
      setPreferredExample(previous.preferredExample)
      setSelectedExampleSentences(previous.selectedExampleSentences)
      setExampleDefinition(previous.exampleDefinition)
      setExampleError(previous.loadingExamples ? 'Examples were still loading. Retry to finish.' : previous.exampleError)
      setLoadingExamples(false)
      setLoadingLookup(false)
      restoredNuance.current = {
        word: reviewWords[previous.index].word,
        definitions: groupMeanings(previous.senseChoices, previous.englishDefinitions, targetLanguage, sourceLanguage).selectable
          .filter(choice => previous.selectedSenseKeys.includes(choice.key))
          .map(choice => choice.definition).join('; ') || previous.exampleDefinition,
        values: previous.nuances,
        open: previous.nuanceOpen,
      }
      setNuances(previous.nuances)
      setNuanceOpen(previous.nuanceOpen)
      setNuanceErrors({ en: null, zh: null, ja: null })
      setNuanceLoading(null)
      setError(previous.error)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not undo the last action.')
    } finally {
      setUndoing(false)
    }
  }

  useEffect(() => {
    const restored = restoredNuance.current
    restoredNuance.current = null
    const definition = selectedDefinitions || exampleDefinition
    if (restored && restored.word === currentWord.word && restored.definitions === definition) {
      setNuances(restored.values)
      setNuanceOpen(restored.open)
      return
    }
    setNuances({ en: null, zh: null, ja: null })
    setNuanceOpen({ en: false, zh: false, ja: false })
    setNuanceErrors({ en: null, zh: null, ja: null })
  }, [currentWord.word, currentWord.context, selectedDefinitions, exampleDefinition])

  const handleKnown = async () => {
    if (saving || undoing) return
    const snapshot = captureSnapshot()
    setSaving(true)
    setError(null)
    try {
      const change = await markKnownForReview(db, currentWord.word, targetLanguage)
      rememberAction(snapshot, change)
      setKnownCount(k => k + 1)
      goNext()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not mark the word known.')
    } finally {
      setSaving(false)
    }
  }

  const loadExamples = async (
    definition: string,
    activeRequest: number,
    difficulty: ExampleDifficulty = exampleDifficulty,
    count: ExampleCount = exampleCount,
  ) => {
    setLoadingExamples(true)
    setExampleError(null)
    try {
      const result = await getEnrichment(db, {
        word: currentWord.word,
        task: 'examples',
        definition,
        userContext: currentWord.context,
        language: targetLanguage,
        sourceLanguage,
        targetLanguage,
        exampleCount: count,
        includeTranslation: false,
        difficulty,
        avoidExamples: generatedExamples.map(example => example.sentence),
      })
      if (activeRequest !== requestId.current) return
      if (result.examples?.length !== count) throw new Error(`Expected ${count} example sentences.`)
      const examples = result.examples.map(example => ({ ...example, source: 'generated' as const }))
      setGeneratedExamples(examples)
      const defaults = customExampleText.trim()
        ? [customExampleText.trim(), examples[0]?.sentence].filter((sentence): sentence is string => Boolean(sentence))
        : examples.slice(0, 2).map(example => example.sentence)
      setSelectedExampleSentences(defaults)
      setPreferredExample(defaults.length ? 0 : null)
    } catch (requestError) {
      if (activeRequest === requestId.current) {
        setExampleError(requestError instanceof Error ? requestError.message : 'Could not generate examples.')
      }
    } finally {
      if (activeRequest === requestId.current) setLoadingExamples(false)
    }
  }

  const handleLookup = async () => {
    if (state === 'prompt') rememberAction(captureSnapshot())
    const activeRequest = ++requestId.current
    void play(currentWord.word, targetLanguage)
    setState('lookup')
    setLookupCount(l => l + 1)
    setError(null)
    setLoadingLookup(true)
    try {
      const exact = await lookupWithVariants(db, currentWord.word, targetLanguage)
      if (activeRequest !== requestId.current) return
      const displayEntries = await Promise.all(exact.map(async entry => {
        if (entry.definitionLanguage === sourceLanguage || entry.d.length === 0) return entry
        const translated = await getEnrichment(db, {
          word: entry.t,
          task: 'translate_definitions',
          definitions: entry.d.slice(0, 50),
          language: sourceLanguage,
          sourceLanguage,
          targetLanguage,
        }).catch(() => null)
        return translated?.definitions?.length
          ? { ...entry, d: translated.definitions, definitionLanguage: sourceLanguage }
          : entry
      }))
      let choices = createSenseChoices(displayEntries)
      setDictionaryMiss(choices.length === 0)
      choices.sort((first, second) => Number(second.entry?.definitionLanguage === targetLanguage) - Number(first.entry?.definitionLanguage === targetLanguage))
      setResults(exact)
      setSenseChoices(choices)
      if (choices.length === 0) {
        try {
          const result = await getEnrichment(db, {
            word: currentWord.word,
            task: 'definitions',
            language: targetLanguage,
            sourceLanguage,
            targetLanguage,
            userContext: currentWord.context,
          })
          if (!result.definitions?.length) throw new Error(`No ${targetLanguages[targetLanguage].name} definition was returned.`)
          const aiChoices = result.definitions.map((definition, index) => ({
            key: `ai:${targetLanguage}:${index}`,
            entry: null,
            definition,
          }))
          choices = [...aiChoices, ...choices]
        } catch (requestError) {
          if (activeRequest !== requestId.current) return
          setError(requestError instanceof Error ? requestError.message : `${targetLanguages[targetLanguage].name} definition lookup failed.`)
        }
      }
      if (activeRequest !== requestId.current) return
      setResults(exact)
      setSenseChoices(choices)
      const chineseChoices = choices.filter(choice => !choice.entry || choice.entry.definitionLanguage === targetLanguage)
      const visibleChoices = chineseChoices.length ? chineseChoices : choices
      setSelectedSenseKeys(visibleChoices.length ? [visibleChoices[0].key] : [])
      const definition = choices.map(choice => choice.definition).join('; ').slice(0, 500)
      setExampleDefinition(definition)
      if (choices.length && allExamples.length === 0) void loadExamples(definition, activeRequest)
    } catch (requestError) {
      if (activeRequest === requestId.current) {
        setError(requestError instanceof Error ? requestError.message : 'Dictionary lookup failed.')
      }
    } finally {
      if (activeRequest === requestId.current) setLoadingLookup(false)
    }
  }

  const handleEnglishDefinitions = async () => {
    if (hasDictionaryDefinitions || dictionaryEnglishChoices.length || englishDefinitions || englishLoading) return
    const activeRequest = requestId.current
    setEnglishLoading(true)
    setEnglishError(null)
    try {
      const result = await getEnrichment(db, {
        word: currentWord.word,
        task: 'definitions',
        language: sourceLanguage,
        sourceLanguage,
        targetLanguage,
        userContext: currentWord.context,
      })
      if (activeRequest !== requestId.current) return
      if (!result.definitions?.length) throw new Error(`No ${targetLanguages[targetLanguage].name} translation was returned.`)
      setEnglishDefinitions(result.definitions)
    } catch (requestError) {
      if (activeRequest === requestId.current) {
        setEnglishError(requestError instanceof Error ? requestError.message : `${sourceLanguageNames[sourceLanguage]} definition lookup failed.`)
      }
    } finally {
      if (activeRequest === requestId.current) setEnglishLoading(false)
    }
  }

  const handleNuance = async (language: ContentLanguage) => {
    if (loadingTask || saving || undoing || loadingLookup) return
    setLoadingTask('nuance')
    setNuanceLoading(language)
    setNuanceErrors(previous => ({ ...previous, [language]: null }))
    try {
      const result = await getEnrichment(db, {
        word: currentWord.word,
        task: 'nuance',
        definition: (selectedDefinitions || exampleDefinition).slice(0, 500),
        userContext: currentWord.context,
        language,
      })
      if (!result.nuance) throw new Error('No usage note was returned.')
      setNuances(previous => ({ ...previous, [language]: result.nuance ?? null }))
    } catch (requestError) {
      setNuanceErrors(previous => ({
        ...previous,
        [language]: requestError instanceof Error ? requestError.message : 'Could not generate usage note.',
      }))
    } finally {
      setNuanceLoading(null)
      setLoadingTask(null)
    }
  }

  useEffect(() => {
    const sentence = customExampleText.trim()
    if (!sentence) {
      setCustomExampleReading({ pinyin: '', zhuyin: '' })
      return
    }
    let active = true
    const readingPromise = targetLanguage === 'ja'
      ? getPronunciation(sentence, targetLanguage)
      : getSentencePronunciations(sentence, currentWord.word, exampleReadings).then(([reading]) => reading)
    void readingPromise.then(reading => {
      if (active && reading) setCustomExampleReading(reading)
    }).catch(() => {
      if (active) setCustomExampleReading({ pinyin: '', zhuyin: '' })
    })
    return () => { active = false }
  }, [customExampleText, currentWord.word, currentWord.context, targetLanguage])

  const handleTranslation = async (sentence: string) => {
    if (translations[sentence] || translationLoading[sentence]) return
    const activeRequest = requestId.current
    setTranslationLoading(previous => ({ ...previous, [sentence]: true }))
    setTranslationErrors(previous => ({ ...previous, [sentence]: '' }))
    try {
      const result = await getEnrichment(db, {
        word: currentWord.word,
        task: 'translate_example',
        sentence,
        language: sourceLanguage,
        sourceLanguage,
        targetLanguage,
      })
      if (activeRequest === requestId.current && result.translation) {
        setTranslations(previous => ({ ...previous, [sentence]: result.translation as string }))
      }
    } catch (requestError) {
      if (activeRequest === requestId.current) {
        setTranslationErrors(previous => ({
          ...previous,
          [sentence]: requestError instanceof Error ? requestError.message : 'Translation failed.',
        }))
      }
    } finally {
      if (activeRequest === requestId.current) setTranslationLoading(previous => ({ ...previous, [sentence]: false }))
    }
  }

  const toggleExampleSelection = (sentence: string) => {
    if (!sentence || saving || undoing) return
    setSelectedExampleSentences(previous => {
      const next = previous.includes(sentence)
        ? previous.filter(item => item !== sentence)
        : [...previous, sentence].slice(0, 6)
      setPreferredExample(next.length ? allExamples.findIndex(example => example.sentence === next[0]) : null)
      return next
    })
  }

  const handleAddCard = async () => {
    if (saving || undoing || !selectedSenses.length || selectedExampleSentences.length === 0 || !allExamples.length) return
    const snapshot = captureSnapshot()
    const entry = selectedSenses.find(choice => choice.entry)?.entry ?? {
      t: currentWord.word,
      s: currentWord.word,
      p: '',
      d: senseChoices.filter(choice => choice.entry === null).map(choice => choice.definition),
      definitionLanguage: targetLanguage,
      targetLanguage,
    }

    setSaving(true)
    setError(null)
    try {
      const applicableReadings = targetLanguage === 'ja'
        ? [...new Set(exampleReadings.filter(Boolean))].map(reading => ({ pinyin: reading, zhuyin: '' }))
        : await getDictionaryPronunciations(exampleReadings)
      if (applicableReadings.length > 1) {
        throw new Error('The selected meanings have different pronunciations. Select meanings with one reading before saving.')
      }
      const [wordReading, examples, frequencyRank] = await Promise.all([
        applicableReadings.length === 1
          ? Promise.resolve(applicableReadings[0])
          : getPronunciation(entry.t, targetLanguage, entry.p || undefined),
        Promise.all(allExamples.map(async example => ({
          ...example,
          translation: translations[example.sentence] ?? example.translation,
          ...(targetLanguage === 'ja'
            ? await getPronunciation(example.sentence, targetLanguage, example.reading || example.furigana)
            : (await getSentencePronunciations(example.sentence, currentWord.word, exampleReadings))[0]),
        }))),
        targetLanguage === 'zh' ? getChineseFrequencyRank(entry.t, entry.s) : Promise.resolve(undefined),
      ])
      const targetDefinitions = selectedSenses
        .filter(choice => !choice.entry || choice.entry.definitionLanguage === targetLanguage)
        .map(choice => choice.definition)
      const sourceDefinitions = selectedSenses
        .filter(choice => choice.entry && choice.entry.definitionLanguage !== targetLanguage)
        .map(choice => choice.definition)
      const selectedSentences = selectedExampleSentences.slice(0, 6)
      const orderedExamples = examples.map(example => {
        const syncOrder = selectedSentences.indexOf(example.sentence)
        return syncOrder < 0 ? example : { ...example, syncOrder }
      })
      const primaryIndex = examples.findIndex(example => example.sentence === selectedSentences[0])
      const card = createCardFromEntry({
        ...entry,
        t: currentWord.word === entry.s ? entry.t : currentWord.word,
        d: selectedSenses.map(choice => choice.definition),
      }, {
        pinyin: wordReading.pinyin,
        zhuyin: wordReading.zhuyin,
        dictionarySources: [...new Set(selectedSenses.map(choice => choice.entry?.source).filter((source): source is string => Boolean(source)))],
        context: nuances[sourceLanguage] || nuances[targetLanguage] ? { nuance: nuances[sourceLanguage] ?? nuances[targetLanguage] ?? '', collocations: [], notes: '' } : undefined,
        nuanceTranslations: nuances[sourceLanguage] || nuances[targetLanguage] ? {
          ...(nuances.en ? { en: nuances.en } : {}),
          ...(nuances.zh ? { zh: nuances.zh } : {}),
          ...(nuances.ja ? { ja: nuances.ja } : {}),
        } : undefined,
        examples: orderedExamples,
        example: orderedExamples[primaryIndex],
        userContext: currentWord.context,
      })
      card.targetDefinitions = targetDefinitions
      card.sourceDefinitions = sourceDefinitions
      card.sourceLanguage = sourceLanguage
      card.partOfSpeech = selectedSenses.find(choice => choice.partOfSpeech)?.partOfSpeech
      card.frequencyRank = frequencyRank
      const cardChange = await saveCardWithUndo(db, card)
      const exampleWordChange = await markSelectedExampleWordsKnown(db, orderedExamples[primaryIndex].sentence, currentWord.word, targetLanguage)
      rememberAction(snapshot, [cardChange, exampleWordChange])
      goNext()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save the card draft.')
    } finally {
      setSaving(false)
    }
  }

  const goNext = () => {
    requestId.current += 1
    restoredNuance.current = null
    resetWord()
    const remaining = reviewWords.filter((_, index) => index !== currentIndex)
    setReviewWords(remaining)
    if (remaining.length === 0) {
      setCurrentIndex(0)
      setState('done')
    } else {
      setCurrentIndex(Math.min(currentIndex, remaining.length - 1))
    }
  }

  const handleContextChange = (value: string) => {
    setReviewWords(previous => previous.map((item, index) => index === currentIndex ? { ...item, context: value } : item))
  }

  const handleShowComponents = async () => {
    if (loadingComponents) return
    setLoadingComponents(true)
    setError(null)
    try {
      const queued = new Set(reviewWords.map(item => item.word))
      const candidates = targetLanguage === 'zh' ? [...new Set(tokenizeChinese(currentWord.word))]
        .filter(word => word !== currentWord.word && !queued.has(word)) : []
      const valid = (await Promise.all(candidates.map(async word =>
        await isDictionaryWord(db, word, targetLanguage) && !await isWordKnown(db, word, targetLanguage) ? word : null,
      ))).filter((word): word is string => Boolean(word))
      setComponentSuggestions(valid)
      setSelectedComponents(new Set())
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not find component words.')
    } finally {
      setLoadingComponents(false)
    }
  }

  const handleAddComponents = () => {
    if (selectedComponents.size === 0) return
    rememberAction(captureSnapshot())
    const additions = [...selectedComponents].map(word => ({
      word,
      context: currentWord.context,
      exampleSentence: currentWord.exampleSentence,
      importOrigin: 'component' as const,
    }))
    setReviewWords(previous => [...previous, ...additions])
    setComponentSuggestions(previous => previous?.filter(word => !selectedComponents.has(word)) ?? previous)
    setSelectedComponents(new Set())
  }

  const handleRemoveFromQueue = () => {
    const snapshot = captureSnapshot()
    rememberAction(snapshot)
    const nextWords = reviewWords.filter((_, index) => index !== currentIndex)
    setReviewWords(nextWords)
    resetWord()
    if (nextWords.length === 0 || currentIndex >= nextWords.length) {
      setCurrentIndex(Math.max(0, nextWords.length - 1))
      setState('done')
    }
  }

  const shortcutsBlocked = saving || undoing || Boolean(loadingTask) || Object.values(translationLoading).some(Boolean) || loadingLookup
  useShortcut('reviewKnown', () => void handleKnown(), !shortcutsBlocked && (state === 'prompt' || state === 'lookup'))
  useShortcut('reviewLookup', () => void handleLookup(), !shortcutsBlocked && state === 'prompt')
  useShortcut('reviewDiscard', () => handleRemoveFromQueue(), !shortcutsBlocked)
  useShortcut('reviewSave', () => void handleAddCard(), !shortcutsBlocked && state === 'lookup' && selectedSenses.length > 0 && selectedExampleSentences.length > 0 && allExamples.length > 0)
  useShortcut('reviewRegenerate', () => void loadExamples(exampleDefinition, requestId.current, exampleDifficulty, exampleCount), !shortcutsBlocked && state === 'lookup' && Boolean(exampleDefinition))
  useShortcut('reviewUndo', () => void handleUndo(), canUndo && !shortcutsBlocked)
  useShortcut('reviewExit', onExit, !shortcutsBlocked)
  useShortcut('reviewComponents', () => void handleShowComponents(), !shortcutsBlocked && state === 'prompt' && Boolean(currentWord) && currentWord.importOrigin === 'file')

  // Done screen
  if (state === 'done') {
    return (
      <div className="review-view">
        <div className="done-screen">
          <h1>Done!</h1>
          {error && <p className="enrichment-error" role="alert">{error}</p>}
          <div className="stats">
            <div className="stat">
              <span className="stat-value">{knownCount + lookupCount}</span>
              <span className="stat-label">words reviewed</span>
            </div>
            <div className="stat">
              <span className="stat-value">{knownCount}</span>
              <span className="stat-label">already knew</span>
            </div>
            <div className="stat">
              <span className="stat-value">{lookupCount}</span>
              <span className="stat-label">looked up</span>
            </div>
          </div>
          <IconButton className="review-undo-btn" onClick={() => void handleUndo()} disabled={!canUndo || undoing} aria-label="Undo last review action" title="Undo last review action">
            <Undo2 size={20} aria-hidden="true" />
          </IconButton>
          <Button className="primary-btn" variant="contained" onClick={onDone} disabled={undoing}>
            Back to Search <ShortcutHint id="reviewExit" />
          </Button>
        </div>
      </div>
    )
  }

  const renderSenseChoice = (choice: SenseChoice) => {
    const selected = selectedSenseKeys.includes(choice.key)
    const disabled = saving || undoing || loadingTask !== null
    const toggle = () => {
      if (disabled) return
      setSelectedSenseKeys(keys => keys.includes(choice.key)
        ? keys.filter(key => key !== choice.key)
        : [...keys, choice.key])
    }
    return (
    <div className="sense-option" data-selected={selected} key={choice.key} onClick={event => handleCardClick(event, toggle)}>
      <div className="sense-choice-row">
        <div className="sense-copy">
          {choice.entry && (
            <span className="sense-word" lang={targetLanguages[targetLanguage].htmlLang}>
              {choice.entry.t}{choice.entry.t !== choice.entry.s ? ` (${choice.entry.s})` : ''}
            </span>
          )}
          <span lang={choice.entry?.definitionLanguage === targetLanguage || choice.key.startsWith(`ai:${targetLanguage}:`) ? targetLanguages[targetLanguage].htmlLang : undefined}>{choice.definition}</span>
          {choice.partOfSpeech && <span className="sense-pos">{choice.partOfSpeech}</span>}
          {choice.entry?.source && <span className="sense-source">{choice.entry.source}</span>}
          {!choice.entry && <span className="sense-source">AI definition</span>}
        </div>
        <IconButton
          className="sense-choice"
          aria-label={`${selected ? 'Deselect' : 'Select'} meaning: ${choice.definition}`}
          aria-pressed={selected}
          disabled={disabled}
          onClick={toggle}
          title={selected ? 'Deselect meaning' : 'Select meaning'}
        >
          {selected && <Check size={18} aria-hidden="true" />}
        </IconButton>
      </div>
      <PronunciationDetails text={choice.entry?.t ?? currentWord.word} targetLanguage={targetLanguage} dictionaryReading={choice.entry?.p} />
    </div>
    )
  }

  const usageSection = (
    <section className="review-section usage-section">
      <div className="section-heading">
        <h2>Nuance</h2>
      </div>
      <div className="nuance-card">
        {nuanceLanguages.map(language => (
          <div className="nuance-row" key={language}>
            <Button
              className="nuance-expander"
              aria-expanded={nuanceOpen[language]}
              aria-label={`${sourceLanguageNames[language]} nuance`}
              title={`${sourceLanguageNames[language]} nuance`}
              disabled={(loadingTask !== null && nuanceLoading !== language) || loadingLookup || saving || undoing}
              onClick={() => {
                const opening = !nuanceOpen[language]
                setNuanceOpen(previous => ({ ...previous, [language]: opening }))
                if (opening && !nuances[language] && !nuanceLoading) void handleNuance(language)
              }}
            >
              <ChevronRight size={16} aria-hidden="true" />
              <span>{language.toUpperCase()}</span>
            </Button>
            {nuanceOpen[language] && (
              <div className="nuance-content">
                {nuanceLoading === language && <p role="status">Looking up…</p>}
                {nuances[language] && <p lang={language === 'en' ? 'en' : targetLanguages[language].htmlLang}>{nuances[language]}</p>}
                {nuanceErrors[language] && (
                  <div className="empty-definitions">
                    <p role="alert">{nuanceErrors[language]}</p>
                    <Button className="secondary-btn" variant="outlined" onClick={() => void handleNuance(language)} disabled={loadingTask !== null}>Retry</Button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )

  return (
    <div className="review-view">
      <div className="progress-bar-container">
        <div className="progress-bar-fill" style={{ width: `${progress}%` }} />
      </div>

      <div className="detail-page-toolbar review-page-toolbar">
        <Button className="detail-page-back" onClick={onExit} disabled={saving || undoing || loadingTask !== null || loadingLookup} startIcon={<ArrowLeft size={18} aria-hidden="true" />}>Back <ShortcutHint id="reviewExit" /></Button>
      </div>

      <div className="review-mobile-tools" aria-label="Review panels">
        <Button onClick={() => setMobilePanel('queue')} aria-label="Open review queue" startIcon={<List size={18} aria-hidden="true" />}>
          Queue
        </Button>
        <Button onClick={() => setMobilePanel('dictionary')} aria-label="Open dictionary search" startIcon={<SearchIcon size={18} aria-hidden="true" />}>
          Dictionary
        </Button>
      </div>

      {mobilePanel && <Button className="review-panel-backdrop" aria-label="Close panel" onClick={() => setMobilePanel(null)} />}

      <div className="review-workspace">
        <aside className={`review-side-panel review-queue-panel${mobilePanel === 'queue' ? ' is-open' : ''}`} aria-label="Review queue">
          <div className="review-side-panel-header">
            <h2>Queue</h2>
            <IconButton className="review-panel-close" onClick={() => setMobilePanel(null)} aria-label="Close queue panel">
              <X size={18} aria-hidden="true" />
            </IconButton>
          </div>
          <ReviewQueue words={reviewWords} currentIndex={currentIndex} targetLanguage={targetLanguage} />
        </aside>

        <main className="review-shell">
        <div className="review-toolbar">
          <div>
            <span className="counter">{currentIndex + 1} / {reviewWords.length}</span>
            <span className="import-summary">{reviewWords.length} word{reviewWords.length === 1 ? '' : 's'} · {alreadyKnownCount} from latest import already known</span>
          </div>
          <div className="review-toolbar-actions">
            <IconButton
              className="review-undo-btn"
              onClick={() => void handleUndo()}
              disabled={!canUndo || undoing || saving || loadingTask !== null || englishLoading || Object.values(translationLoading).some(Boolean)}
              aria-label="Undo last review action"
              title="Undo last review action"
            >
              <Undo2 size={20} aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        <section className="review-main">
          <div className="review-word-row">
            <h1 className="word-display">
              {headerEntry?.t ?? currentWord.word}
              {headerEntry && headerEntry.t !== headerEntry.s && <span className="word-display-simplified" lang={targetLanguage === 'zh' ? 'zh-Hans' : 'ja'}> ({headerEntry.s})</span>}
            </h1>
            <IconButton
              className="tts-btn"
              onClick={() => void play(currentWord.word, 'zh')}
              disabled={loadingText !== null}
              aria-label={loadingText === currentWord.word ? 'Loading audio' : `Listen to ${currentWord.word}`}
              title={loadingText === currentWord.word ? 'Loading audio' : 'Listen'}
            >
              {loadingText === currentWord.word ? '…' : <Volume2 size={20} aria-hidden="true" />}
            </IconButton>
          </div>
          <div className="review-word-pronunciation">
            <PronunciationDetails key={`${currentIndex}:${currentWord.word}`} text={headerEntry?.t ?? currentWord.word} targetLanguage={targetLanguage} dictionaryDb={db} defaultOpen={state === 'lookup' && Boolean(headerEntry)} />
          </div>
          <TextField
            className="review-context-input"
            label="Context"
            value={currentWord.context}
            onChange={event => handleContextChange(event.target.value)}
            placeholder="Lyrics from 童話, source, or encounter context"
            size="small"
            fullWidth
          />
          {currentWord.importOrigin === 'file' && [...currentWord.word].length > 1 && (
            <section className="imported-components" aria-label="Optional component words">
              <div>
                <strong>Keep this entry as one expression?</strong>
                <span>Or inspect dictionary words contained in it.</span>
              </div>
              {componentSuggestions === null ? (
                <Button size="small" onClick={() => void handleShowComponents()} disabled={loadingComponents}>
                  {loadingComponents ? 'Checking…' : <>Show component words<ShortcutHint id="reviewComponents" /></>}
                </Button>
              ) : componentSuggestions.length > 0 ? (
                <div className="imported-component-list">
                  {componentSuggestions.map(word => (
                    <FormControlLabel
                      key={word}
                      control={
                        <Checkbox
                          size="small"
                          checked={selectedComponents.has(word)}
                          onChange={(_, checked) => setSelectedComponents(previous => {
                            const next = new Set(previous)
                            if (checked) next.add(word)
                            else next.delete(word)
                            return next
                          })}
                        />
                      }
                      label={word}
                    />
                  ))}
                  <Button size="small" variant="outlined" onClick={handleAddComponents} disabled={selectedComponents.size === 0}>
                    Add {selectedComponents.size} to queue
                  </Button>
                </div>
              ) : (
                <span className="imported-components-empty">No additional unknown dictionary words found.</span>
              )}
            </section>
          )}
          {error && <p className="enrichment-error" role="alert">{error}</p>}

          {state === 'prompt' && (
            <div className="review-actions">
              <Button className="action-btn known" variant="contained" color="success" onClick={() => void handleKnown()} disabled={saving || undoing || loadingTask !== null}>
                I know this word  <ShortcutHint id="reviewKnown" />
              </Button>
              <Button className="action-btn lookup" variant="outlined" onClick={() => void handleLookup()} disabled={saving || undoing || loadingTask !== null}>
                I don’t know this <ShortcutHint id="reviewLookup" />
              </Button>
              <Button className="discard-expression-btn" variant="text" color="error" onClick={handleRemoveFromQueue} disabled={saving || undoing || loadingTask !== null}>
                Discard from queue <ShortcutHint id="reviewDiscard" />
              </Button>
            </div>
          )}

          {state === 'lookup' && (
            <div className="review-details">
              <section className="review-section">
                <div className="section-heading">
                  <h2>Definitions</h2>
                  <span>{dictionaryMiss === true ? 'Not found in dictionary' : targetChoices.some(choice => !choice.entry) ? `No ${targetLanguages[targetLanguage].name} dictionary definition` : results.length ? 'Dictionary' : ''}</span>
                </div>
                {loadingLookup ? (
                  <p className="lookup-loading" role="status">Looking up definitions…</p>
                ) : targetChoices.length > 0 ? (
                  <div className="sense-list" role="group" aria-label="Select matching meanings">
                    {targetChoices.map(renderSenseChoice)}
                  </div>
                ) : dictionaryEnglishChoices.length > 0 ? (
                  <div className="sense-list" role="group" aria-label="Select matching meanings">
                    {dictionaryEnglishChoices.map(renderSenseChoice)}
                  </div>
                ) : (
                  <div className="empty-definitions">
                    <p>{dictionaryMiss === false ? `No ${targetLanguages[targetLanguage].name} definition found in the dictionary.` : `No ${targetLanguages[targetLanguage].name} definitions available.`}</p>
                    {error && <Button className="secondary-btn" variant="outlined" onClick={() => void handleLookup()}>Retry lookup</Button>}
                  </div>
                )}
                {!loadingLookup && (targetChoices.length > 0 || dictionaryEnglishChoices.length === 0) && (
                  <Accordion
                    className="reveal-details definition-fallback"
                    onChange={(_, expanded) => { if (expanded) void handleEnglishDefinitions() }}
                    disableGutters
                    elevation={0}
                  >
                    <AccordionSummary aria-label={`Show ${sourceLanguageNames[sourceLanguage]} definitions`} title={`${sourceLanguageNames[sourceLanguage]} definitions`} expandIcon={<ChevronRight size={16} aria-hidden="true" />}>
                      <span aria-hidden="true">{sourceLanguage.toUpperCase()}</span>
                    </AccordionSummary>
                    <AccordionDetails>
                    {englishLoading && <p role="status">Looking up {sourceLanguageNames[sourceLanguage]} definitions…</p>}
                    {englishError && (
                      <div className="empty-definitions">
                        <p role="alert">{englishError}</p>
                        <Button className="secondary-btn" variant="outlined" onClick={() => void handleEnglishDefinitions()}>Retry</Button>
                      </div>
                    )}
                    {hasDictionaryDefinitions && englishChoices.length === 0 && (
                      <p>No {sourceLanguageNames[sourceLanguage]} definition found in the dictionary.</p>
                    )}
                    {englishChoices.length > 0 && (
                      <div className="sense-list" role="group" aria-label={`Select ${sourceLanguageNames[sourceLanguage]} meanings`}>
                        {englishChoices.map(renderSenseChoice)}
                      </div>
                    )}
                    </AccordionDetails>
                  </Accordion>
                )}
              </section>

              {usageSection}
              <section className="review-section generated-content">
                <div className="section-heading">
                  <h2>Examples</h2>
                </div>
                <ExampleGenerationControls
                  difficulty={exampleDifficulty}
                  count={exampleCount}
                  loading={loadingExamples}
                  disabled={saving || undoing || !exampleDefinition}
                  hasExamples={generatedExamples.length > 0}
                  shortcutId="reviewRegenerate"
                  onDifficultyChange={setExampleDifficulty}
                  onCountChange={setExampleCount}
                  onGenerate={() => void loadExamples(exampleDefinition, requestId.current, exampleDifficulty, exampleCount)}
                />
                {loadingExamples && <p role="status">Generating {exampleDifficulty === 'advanced' ? 'native-level' : exampleDifficulty} examples…</p>}
                {exampleError && (
                  <div className="empty-definitions">
                    <p role="alert">{exampleError}</p>
                    <Button className="secondary-btn" variant="outlined" onClick={() => void loadExamples(exampleDefinition, requestId.current)}>Retry examples</Button>
                  </div>
                )}
                {[customExample ?? { sentence: '', translation: '', source: 'user' as const }, ...generatedExamples].map((example, index) => (
                  <article
                    className={`generated-example${example.source === 'user' ? ' custom-example-card' : ''}`}
                    data-selected={selectedExampleSentences.includes(example.sentence)}
                    key={`${example.source ?? 'generated'}:${index}`}
                    onClick={event => handleCardClick(event, () => toggleExampleSelection(example.sentence))}
                  >
                    <div className="example-text-row">
                      {example.source === 'user' ? (
                        <TextField
                          className="example-text"
                          value={customExampleText}
                          onChange={event => {
                            const nextText = event.target.value
                            setSelectedExampleSentences(previous => previous
                              .map(sentence => sentence === customExampleText ? nextText : sentence)
                              .filter(Boolean))
                            setCustomExampleText(nextText)
                          }}
                          placeholder="Your example here"
                          aria-label="Your example here"
                          variant="standard"
                          fullWidth
                        />
                      ) : <p className="example-text" lang={targetLanguages[targetLanguage].htmlLang}>{example.sentence}</p>}
                      <IconButton
                        className="example-choice"
                        disabled={!example.sentence || saving || undoing}
                        aria-pressed={Boolean(example.sentence && selectedExampleSentences.includes(example.sentence))}
                        aria-label={`${selectedExampleSentences.includes(example.sentence) ? 'Remove' : 'Select'} example ${index + 1} for Anki: ${example.sentence}`}
                        title={selectedExampleSentences[0] === example.sentence ? 'First selected; gets audio' : 'Select for Anki in order'}
                        onClick={() => toggleExampleSelection(example.sentence)}
                      >
                        {example.sentence && selectedExampleSentences.includes(example.sentence) && (
                          <span className="example-choice-order">{selectedExampleSentences.indexOf(example.sentence) + 1}</span>
                        )}
                      </IconButton>
                      <IconButton
                        className="tts-btn"
                        onClick={() => void play(example.sentence, 'zh')}
                        disabled={!example.sentence || loadingText !== null}
                        aria-label={`Listen to example ${index + 1}`}
                      >{loadingText === example.sentence ? '…' : <Volume2 size={18} aria-hidden="true" />}</IconButton>
                    </div>
                    <PronunciationDetails text={example.sentence} targetLanguage={targetLanguage} sentenceWord={currentWord.word} sentenceReadings={example.pinyin || example.reading ? [example.pinyin || example.reading || ''] : exampleReadings}>
                      <Accordion
                        className="reveal-details translation-reveal"
                        onChange={(_, expanded) => { if (expanded) void handleTranslation(example.sentence) }}
                        disableGutters
                        elevation={0}
                      >
                        <AccordionSummary aria-label={`Show ${sourceLanguageNames[sourceLanguage]} translation`} title={`${sourceLanguageNames[sourceLanguage]} translation`} expandIcon={<ChevronRight size={16} aria-hidden="true" />}>
                          <span aria-hidden="true">{sourceLanguage.toUpperCase()}</span>
                        </AccordionSummary>
                        <AccordionDetails className="reveal-content">
                          {translationLoading[example.sentence] && <p role="status">Translating…</p>}
                          {translations[example.sentence] && <p>{translations[example.sentence]}</p>}
                          {translationErrors[example.sentence] && (
                            <div className="empty-definitions">
                              <p role="alert">{translationErrors[example.sentence]}</p>
                              <Button className="secondary-btn" variant="outlined" onClick={() => void handleTranslation(example.sentence)}>Retry</Button>
                            </div>
                          )}
                        </AccordionDetails>
                      </Accordion>
                    </PronunciationDetails>
                  </article>
                ))}
              </section>
              <div className="generation-actions card-actions">
                <Button className="secondary-btn" variant="outlined" onClick={() => void handleKnown()} disabled={saving || undoing || loadingTask !== null || loadingLookup}>Mark this word as known <ShortcutHint id="reviewKnown" /></Button>
                <Button className="primary-btn" variant="contained" onClick={() => void handleAddCard()} disabled={saving || undoing || !selectedSenses.length || selectedExampleSentences.length === 0 || allExamples.length === 0 || loadingTask !== null || Object.values(translationLoading).some(Boolean) || loadingLookup}>
                  {saving ? 'Saving…' : <>Save card & next <ShortcutHint id="reviewSave" /></>}
                </Button>
              </div>
              <Button className="remove-from-queue-btn" size="small" onClick={handleRemoveFromQueue} disabled={saving || undoing || loadingTask !== null || loadingLookup}>Remove from queue <ShortcutHint id="reviewDiscard" /></Button>
            </div>
          )}
        </section>
        </main>

        <aside className={`review-side-panel review-dictionary-panel${mobilePanel === 'dictionary' ? ' is-open' : ''}`} aria-label="Dictionary search panel">
          <div className="review-side-panel-header">
            <h2>Dictionary</h2>
            <IconButton className="review-panel-close" onClick={() => setMobilePanel(null)} aria-label="Close dictionary panel">
              <X size={18} aria-hidden="true" />
            </IconButton>
          </div>
          <DictionarySidebar
            db={db}
            targetLanguage={targetLanguage}
            queuedWords={reviewWords}
            onAddWord={word => setReviewWords(items => items.some(item => item.word === word) ? items : [...items, { word, context: '' }])}
          />
        </aside>
      </div>
    </div>
  )
}
