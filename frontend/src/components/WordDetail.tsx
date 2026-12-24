import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Volume2, X } from 'lucide-react'
import { addKnownWord, getKnownWordEntry, removeKnownWord, type DictEntry } from '../db/dictionary'
import type { IDBPDatabase } from 'idb'
import { getEnrichment, type ExampleResponse } from '../api/enrichment'
import { getChineseFrequencyRank } from '../api/frequency'
import { getChinesePronunciation, getSentencePronunciations } from '../api/pronunciation'
import { useSpeech } from '../api/useSpeech'
import { saveCard, createCardFromEntry, getCardForEntry } from '../db/cards'
import { markSelectedExampleWordsKnown } from '../db/reviewUndo'
import { PronunciationDetails } from './ReviewView'
import './WordDetail.css'

interface WordDetailProps {
  entry: DictEntry
  db: IDBPDatabase<any>
  userContext?: string
  onClose: () => void
  onCardAdded?: () => void
}

/**
 * Detailed view for a single word.
 * Shows dictionary info, allows TTS, enrichment, and card creation.
 */
export function WordDetail({ entry, db, userContext, onClose, onCardAdded }: WordDetailProps) {
  const { play, loadingText } = useSpeech()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [lookupContext, setLookupContext] = useState(() => window.localStorage.getItem('mnemo-lookup-context') ?? userContext ?? '')
  const [displayPinyin, setDisplayPinyin] = useState(entry.p)
  const [generatedExamples, setGeneratedExamples] = useState<ExampleResponse[]>([])
  const [customExampleText, setCustomExampleText] = useState('')
  const [customExampleReading, setCustomExampleReading] = useState<{ pinyin: string; zhuyin: string }>({ pinyin: '', zhuyin: '' })
  const [preferredExample, setPreferredExample] = useState(0)
  const [translations, setTranslations] = useState<Record<string, string>>({})
  const [nuances, setNuances] = useState<{ en: string | null; zh: string | null }>({ en: null, zh: null })
  const [loading, setLoading] = useState(false)
  const [loadingExamples, setLoadingExamples] = useState(false)
  const [loadingTranslation, setLoadingTranslation] = useState<string | null>(null)
  const [loadingNuance, setLoadingNuance] = useState<'en' | 'zh' | null>(null)
  const [cardExists, setCardExists] = useState(false)
  const [cardAdded, setCardAdded] = useState(false)
  const [userNotes, setUserNotes] = useState('')
  const [cardError, setCardError] = useState<string | null>(null)
  const [chineseDefinitions, setChineseDefinitions] = useState<string[] | null>(null)
  const [selectedChineseDefinition, setSelectedChineseDefinition] = useState(0)
  const [definitionLoading, setDefinitionLoading] = useState(false)
  const [definitionError, setDefinitionError] = useState<string | null>(null)
  const [knownEntry, setKnownEntry] = useState(false)
  const [knownLoading, setKnownLoading] = useState(false)
  const [markWordFormUnlearned, setMarkWordFormUnlearned] = useState(false)
  const [senseCardStatus, setSenseCardStatus] = useState<'none' | 'draft' | 'synced' | 'failed'>('none')

  useEffect(() => {
    void getChinesePronunciation(entry.t, entry.p).then(reading => setDisplayPinyin(reading.pinyin)).catch(() => undefined)
  }, [entry.t, entry.p])

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], summary, [tabindex]:not([tabindex="-1"])',
      )].filter(element => element.offsetParent !== null)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previouslyFocused?.focus()
    }
  }, [onClose])

  // Only a card for this exact dictionary sense counts as an existing card.
  useEffect(() => {
    void getCardForEntry(db, entry).then(card => {
      setCardExists(card?.anki?.deck === 'TEST' && card.anki.noteType === 'glyph-zh')
      setSenseCardStatus(card?.anki ? 'synced' : card?.syncState === 'failed' ? 'failed' : card ? 'draft' : 'none')
      const savedExamples = card?.examples ?? []
      const savedCustom = savedExamples.find(example => example.source === 'user')
      setGeneratedExamples(savedExamples.filter(example => example.source !== 'user'))
      if (savedCustom) {
        setCustomExampleText(savedCustom.sentence)
        setCustomExampleReading({ pinyin: savedCustom.pinyin ?? '', zhuyin: savedCustom.zhuyin ?? '' })
      }
    })
    void getKnownWordEntry(db, entry.t).then(existing => setKnownEntry(Boolean(existing)))
  }, [db, entry])

  const handleSpeak = () => {
    void play(entry.t, 'zh', {
      zhScript: 'traditional',
      fallbackText: entry.s
    })
  }

  const handleSpeakSentence = (sentence: string) => {
    void play(sentence, 'zh', { zhScript: 'traditional' })
  }

  const handleChineseDefinitions = async () => {
    setDefinitionLoading(true)
    setDefinitionError(null)
    try {
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'definitions',
        language: 'zh',
        userContext: lookupContext,
      })
      if (!result.definitions?.length) throw new Error('No Chinese definition was returned.')
      setChineseDefinitions(result.definitions)
      setSelectedChineseDefinition(0)
    } catch (requestError) {
      setDefinitionError(requestError instanceof Error ? requestError.message : 'Could not generate Chinese definitions.')
    } finally {
      setDefinitionLoading(false)
    }
  }

  const handleGenerateExamples = async (difficulty: 'beginner' | 'intermediate' = 'intermediate') => {
    setLoadingExamples(true)
    setCardError(null)
    try {
      const definition = chineseDefinitions?.[selectedChineseDefinition]
        || (entry.definitionLanguage === 'zh' ? entry.d[0] : entry.d.join('; '))
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'examples',
        definition,
        userContext: lookupContext,
        language: 'zh',
        exampleCount: 2,
        includeTranslation: false,
        difficulty,
        avoidExamples: generatedExamples.map(example => example.sentence),
      })
      if (result.examples?.length !== 2) throw new Error('Expected two example sentences.')
      const examples = await Promise.all(result.examples.map(async example => ({
        ...example,
        source: 'generated' as const,
        ...(await getSentencePronunciations(example.sentence, entry.t, [entry.p]))[0],
      })))
      setGeneratedExamples(examples)
      setPreferredExample(customExampleText.trim() ? 0 : 0)
      setTranslations({})
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not generate examples.')
    } finally {
      setLoadingExamples(false)
    }
  }

  useEffect(() => {
    const sentence = customExampleText.trim()
    if (!sentence) {
      setCustomExampleReading({ pinyin: '', zhuyin: '' })
      return
    }
    let active = true
    void getSentencePronunciations(sentence, entry.t, [entry.p]).then(([reading]) => {
      if (active && reading) setCustomExampleReading(reading)
    }).catch(() => {
      if (active) setCustomExampleReading({ pinyin: '', zhuyin: '' })
    })
    return () => { active = false }
  }, [customExampleText, entry.t, entry.p])

  const customExample: ExampleResponse | null = customExampleText.trim()
    ? { sentence: customExampleText.trim(), translation: '', ...customExampleReading, source: 'user' }
    : null
  const allExamples = customExample ? [customExample, ...generatedExamples] : generatedExamples

  const handleTranslateExample = async (sentence: string) => {
    if (translations[sentence] || loadingTranslation) return
    setLoadingTranslation(sentence)
    try {
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'translate_example',
        sentence,
        language: 'en',
      })
      if (result.translation) setTranslations(previous => ({ ...previous, [sentence]: result.translation as string }))
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not translate example.')
    } finally {
      setLoadingTranslation(null)
    }
  }

  const handleNuance = async (language: 'en' | 'zh') => {
    if (nuances[language] || loadingNuance) return
    setLoadingNuance(language)
    try {
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'nuance',
        definition: chineseDefinitions?.[selectedChineseDefinition] || entry.d.join('; '),
        userContext: lookupContext,
        language,
      })
      if (result.nuance) setNuances(previous => ({ ...previous, [language]: result.nuance as string }))
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not generate nuance.')
    } finally {
      setLoadingNuance(null)
    }
  }

  const handleMarkKnown = async () => {
    setKnownLoading(true)
    setCardError(null)
    try {
      await addKnownWord(db, entry.t, entry.s, entry.t, 'lookup')
      setKnownEntry(true)
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not mark this word as known.')
    } finally {
      setKnownLoading(false)
    }
  }

  const handleAddCard = async () => {
    setLoading(true)
    setCardError(null)
    try {
      const selectedExample = allExamples[preferredExample]
      const card = createCardFromEntry(entry, {
        context: nuances.en || nuances.zh ? {
          nuance: nuances.en ?? nuances.zh ?? '',
          collocations: [],
          notes: '',
        } : undefined,
        nuanceTranslations: {
          ...(nuances.en ? { en: nuances.en } : {}),
          ...(nuances.zh ? { zh: nuances.zh } : {}),
        },
        examples: allExamples.map(example => ({ ...example, translation: translations[example.sentence] ?? example.translation })),
        example: selectedExample ? { ...selectedExample, translation: translations[selectedExample.sentence] ?? selectedExample.translation } : undefined,
        userContext: lookupContext,
        userNotes: userNotes || undefined,
      })
      card.frequencyRank = await getChineseFrequencyRank(entry.t, entry.s)
      const generatedDefinition = chineseDefinitions?.[selectedChineseDefinition]
      card.targetDefinitions = entry.definitionLanguage === 'zh'
        ? entry.d
        : generatedDefinition ? [generatedDefinition] : []
      card.sourceDefinitions = entry.definitionLanguage === 'zh' ? [] : entry.d
      await saveCard(db, card)
      setSenseCardStatus('draft')
      if (knownEntry && markWordFormUnlearned) {
        await removeKnownWord(db, entry.t)
        setKnownEntry(false)
        setMarkWordFormUnlearned(false)
      }
      if (selectedExample?.sentence) {
        await markSelectedExampleWordsKnown(db, selectedExample.sentence, entry.t)
      }
      setCardAdded(true)
      onCardAdded?.()
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not create the Anki card.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="word-detail-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="word-detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-detail-title"
        onClick={e => e.stopPropagation()}
      >
        <button ref={closeButtonRef} className="close-btn" onClick={onClose} aria-label="Close word details" title="Close">
          <X size={20} aria-hidden="true" />
        </button>
        
        {/* Word header */}
        <div className="word-header">
          <div className="word-main">
            <span className="traditional" id="word-detail-title">{entry.t}</span>
            <button className="tts-btn" onClick={handleSpeak} disabled={loadingText !== null} aria-busy={loadingText === entry.t} title={loadingText === entry.t ? 'Loading audio' : `Listen to ${entry.t}`} aria-label={loadingText === entry.t ? 'Loading audio' : `Listen to ${entry.t}`}>{loadingText === entry.t ? '…' : <Volume2 size={20} aria-hidden="true" />}</button>
          </div>
          {entry.t !== entry.s && (
            <div className="simplified">({entry.s})</div>
          )}
          <div className="pinyin">{displayPinyin}</div>
          <div className="speech-status" role="status">{loadingText ? 'Loading audio...' : ''}</div>
        </div>

        <section className={`lookup-vocabulary-status ${knownEntry ? 'is-known' : 'is-new'}`} aria-live="polite">
          <div>
            <strong>{knownEntry ? 'Known vocabulary' : 'Not in known vocabulary'}</strong>
            <span>
              Card for this sense: {senseCardStatus === 'synced' ? 'Synced to Anki' : senseCardStatus === 'draft' ? 'Draft' : senseCardStatus === 'failed' ? 'Sync failed' : 'None'}
            </span>
          </div>
          {!knownEntry && (
            <button type="button" onClick={() => void handleMarkKnown()} disabled={knownLoading || loading}>
              {knownLoading ? 'Saving…' : 'Mark known'}
            </button>
          )}
        </section>

        {/* Definitions */}
        <section className="lookup-stage lookup-definitions-stage">
          <div className="lookup-stage-heading"><h3>Definitions</h3></div>
          <ul className="definitions">
            {entry.d.map((def, i) => (
              <li key={i} lang={entry.definitionLanguage === 'zh' ? 'zh-Hant' : undefined}>{def}</li>
            ))}
          </ul>
          {entry.definitionLanguage !== 'zh' && !chineseDefinitions && (
            <button type="button" className="definition-ai-btn" onClick={() => void handleChineseDefinitions()} disabled={definitionLoading}>
              {definitionLoading ? 'Looking up…' : 'Chinese definition'}
            </button>
          )}
          {definitionError && <p className="enrichment-error" role="alert">{definitionError}</p>}
          {chineseDefinitions && (
            <fieldset className="ai-definition-choices">
              <legend>Chinese definition</legend>
              {chineseDefinitions.map((definition, index) => (
                <label key={`${definition}-${index}`}>
                  <input
                    type="radio"
                    name="chinese-definition"
                    checked={selectedChineseDefinition === index}
                    onChange={() => setSelectedChineseDefinition(index)}
                  />
                  <span lang="zh-Hant">{definition}</span>
                </label>
              ))}
            </fieldset>
          )}
        </section>

        <section className="lookup-stage lookup-context-section">
          <h3>Context</h3>
          <input
            id="lookup-context"
            value={lookupContext}
            onChange={event => {
              setLookupContext(event.target.value)
              window.localStorage.setItem('mnemo-lookup-context', event.target.value)
            }}
            placeholder="Where did you encounter this?"
            aria-label="Where did you encounter this?"
          />
        </section>

        <section className="lookup-stage">
          <div className="lookup-stage-heading">
            <h3>Examples</h3>
            <div className="lookup-example-generation-actions">
              <button type="button" className="definition-ai-btn" onClick={() => void handleGenerateExamples()} disabled={loadingExamples}>
                {loadingExamples ? 'Generating…' : generatedExamples.length ? 'Regenerate examples' : 'Generate 2 examples'}
              </button>
              {generatedExamples.length > 0 && (
                <button type="button" className="definition-ai-btn" onClick={() => void handleGenerateExamples('beginner')} disabled={loadingExamples}>
                  Generate simpler examples
                </button>
              )}
            </div>
          </div>
          {[customExample ?? { sentence: '', translation: '', source: 'user' as const }, ...generatedExamples].map((example, index) => (
            <article
              className={`generated-example${example.source === 'user' ? ' custom-example-card' : ''}`}
              data-selected={preferredExample === index}
              key={`${example.source ?? 'example'}-${index}`}
            >
              <div className="example-text-row">
                {example.source === 'user' ? (
                  <input
                    className="example-text"
                    value={customExampleText}
                    onChange={event => {
                      setCustomExampleText(event.target.value)
                      setPreferredExample(0)
                    }}
                    placeholder="Your example here"
                    aria-label="Your example here"
                  />
                ) : <p className="example-text" lang="zh-Hant">{example.sentence}</p>}
                <button
                  className="example-choice"
                  type="button"
                  disabled={!example.sentence || loading}
                  aria-pressed={Boolean(example.sentence && preferredExample === index)}
                  aria-label={`Select example ${index + 1}: ${example.sentence || 'Your example'}`}
                  title={preferredExample === index ? 'Preferred example' : 'Select example'}
                  onClick={() => setPreferredExample(index)}
                >
                  {example.sentence && preferredExample === index && <Check size={18} aria-hidden="true" />}
                </button>
                <button
                  className="tts-btn"
                  type="button"
                  onClick={() => handleSpeakSentence(example.sentence)}
                  disabled={!example.sentence || loadingText !== null}
                  aria-label={`Listen to example ${index + 1}`}
                >{loadingText === example.sentence ? '…' : <Volume2 size={18} aria-hidden="true" />}</button>
              </div>
              <PronunciationDetails text={example.sentence} sentenceWord={entry.t} sentenceReadings={[entry.p]}>
                <details className="reveal-details translation-reveal" onToggle={event => {
                  if (event.currentTarget.open && example.sentence) void handleTranslateExample(example.sentence)
                }}>
                  <summary aria-label="Show English translation" title="English translation">
                    <ChevronRight size={16} aria-hidden="true" /><span aria-hidden="true">EN</span>
                  </summary>
                  <div className="reveal-content">
                    {loadingTranslation === example.sentence && <p role="status">Translating…</p>}
                    {translations[example.sentence] && <p>{translations[example.sentence]}</p>}
                  </div>
                </details>
              </PronunciationDetails>
            </article>
          ))}
        </section>

        <section className="lookup-stage">
          <div className="lookup-stage-heading"><h3>Nuance</h3></div>
          <div className="lookup-nuance-actions">
            <button type="button" className="definition-ai-btn" onClick={() => void handleNuance('en')} disabled={loadingNuance !== null}>
              {loadingNuance === 'en' ? 'Loading…' : nuances.en ? 'English loaded' : 'English nuance'}
            </button>
            <button type="button" className="definition-ai-btn" onClick={() => void handleNuance('zh')} disabled={loadingNuance !== null}>
              {loadingNuance === 'zh' ? 'Loading…' : nuances.zh ? 'Chinese loaded' : 'Chinese nuance'}
            </button>
          </div>
          {nuances.en && <p>{nuances.en}</p>}
          {nuances.zh && <p lang="zh-Hant">{nuances.zh}</p>}
        </section>

        {/* User notes */}
        <section className="lookup-stage notes-input-section">
          <div className="lookup-stage-heading"><h3>Notes</h3></div>
          <textarea
            className="notes-input"
            placeholder="Add your own notes..."
            value={userNotes}
            onChange={e => setUserNotes(e.target.value)}
            rows={2}
          />
        </section>

        {/* Add card button */}
        <div className="card-actions">
          {knownEntry && !cardAdded && !cardExists && (
            <label className="mark-unlearned-option">
              <input
                type="checkbox"
                checked={markWordFormUnlearned}
                onChange={event => setMarkWordFormUnlearned(event.target.checked)}
              />
              Also mark this word form unlearned for future text imports
            </label>
          )}
          {cardError && <p className="enrichment-error" role="alert">{cardError}</p>}
          {cardAdded ? (
            <div className="card-added-msg">Draft saved for sync</div>
          ) : cardExists ? (
            <div className="card-exists-msg">Card already exists</div>
          ) : (
            <button className="add-card-btn" onClick={handleAddCard} disabled={loading}>
              {loading ? 'Saving…' : knownEntry ? 'Save card for this sense' : 'Save card draft'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
