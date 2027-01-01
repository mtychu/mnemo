import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, Volume2 } from 'lucide-react'
import { Accordion, AccordionDetails, AccordionSummary, Button, Checkbox, FormControlLabel, IconButton, Radio, TextField } from '@mui/material'
import { addKnownWord, getKnownWordEntry, removeKnownWord, type DictEntry } from '../db/dictionary'
import type { IDBPDatabase } from 'idb'
import { getEnrichment, type ExampleResponse } from '../api/enrichment'
import { getChineseFrequencyRank } from '../api/frequency'
import { getPronunciation, getSentencePronunciations } from '../api/pronunciation'
import type { SourceLanguage, TargetLanguage } from '../languages'
import { sourceLanguageNames, targetLanguages } from '../languages'
import { useSpeech } from '../api/useSpeech'
import { saveCard, createCardFromEntry, getCardForEntry } from '../db/cards'
import { markSelectedExampleWordsKnown } from '../db/reviewUndo'
import { PronunciationDetails } from './ReviewView'
import { ExampleGenerationControls, readExampleCount, readExampleDifficulty, type ExampleCount, type ExampleDifficulty } from './ExampleGenerationControls'
import { ShortcutHint, useShortcut } from '../shortcuts'
import './WordDetail.css'

interface WordDetailProps {
  entry: DictEntry
  db: IDBPDatabase<any>
  targetLanguage: TargetLanguage
  sourceLanguage: SourceLanguage
  userContext?: string
  onClose: () => void
  onCardAdded?: () => void
}

/**
 * Detailed view for a single word.
 * Shows dictionary info, allows TTS, enrichment, and card creation.
 */
export function WordDetail({ entry, db, targetLanguage, sourceLanguage, userContext, onClose, onCardAdded }: WordDetailProps) {
  const { play, loadingText } = useSpeech()
  const [lookupContext, setLookupContext] = useState(() => window.localStorage.getItem('mnemo-lookup-context') ?? userContext ?? '')
  const [generatedExamples, setGeneratedExamples] = useState<ExampleResponse[]>([])
  const [nativeDefinitions, setNativeDefinitions] = useState<string[] | null>(() => entry.definitionLanguage === sourceLanguage ? entry.d : null)
  const [customExampleText, setCustomExampleText] = useState('')
  const [customExampleReading, setCustomExampleReading] = useState<{ pinyin: string; zhuyin: string }>({ pinyin: '', zhuyin: '' })
  const [selectedExampleSentences, setSelectedExampleSentences] = useState<string[]>([])
  const [translations, setTranslations] = useState<Record<string, string>>({})
  const [nuances, setNuances] = useState<Record<SourceLanguage, string | null>>({ en: null, zh: null, ja: null })
  const [loading, setLoading] = useState(false)
  const [loadingExamples, setLoadingExamples] = useState(false)
  const [exampleDifficulty, setExampleDifficulty] = useState<ExampleDifficulty>(readExampleDifficulty)
  const [exampleCount, setExampleCount] = useState<ExampleCount>(readExampleCount)
  const [loadingTranslation, setLoadingTranslation] = useState<string | null>(null)
  const [loadingNuance, setLoadingNuance] = useState<SourceLanguage | null>(null)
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
    if (entry.definitionLanguage === sourceLanguage) {
      setNativeDefinitions(entry.d)
      return
    }
    let active = true
    void getEnrichment(db, {
      word: entry.t,
      task: 'translate_definitions',
      definitions: entry.d.slice(0, 50),
      language: sourceLanguage,
      sourceLanguage,
      targetLanguage,
    }).then(result => {
      if (active && result.definitions?.length) setNativeDefinitions(result.definitions)
    }).catch(() => { if (active) setNativeDefinitions(entry.d) })
    return () => { active = false }
  }, [db, entry, sourceLanguage, targetLanguage])

  // Only a card for this exact dictionary sense counts as an existing card.
  useEffect(() => {
    void getCardForEntry(db, entry).then(async card => {
      setCardExists(card?.anki?.deck === 'TEST' && card.anki.noteType === targetLanguages[targetLanguage].noteType)
      setSenseCardStatus(card?.anki ? 'synced' : card?.syncState === 'failed' ? 'failed' : card ? 'draft' : 'none')
      const savedExamples = card?.examples ?? []
      const savedCustom = savedExamples.find(example => example.source === 'user')
      setGeneratedExamples(savedExamples.filter(example => example.source !== 'user'))
      if (savedCustom) {
        setCustomExampleText(savedCustom.sentence)
        setCustomExampleReading({ pinyin: savedCustom.pinyin ?? '', zhuyin: savedCustom.zhuyin ?? '' })
      }
      const ordered = savedExamples.some(example => example.syncOrder !== undefined)
        ? [...savedExamples].filter(example => example.syncOrder !== undefined).sort((first, second) => (first.syncOrder ?? 0) - (second.syncOrder ?? 0)).map(example => example.sentence)
        : savedExamples.slice(0, 2).map(example => example.sentence)
      setSelectedExampleSentences(ordered)
      if (savedExamples.length === 0) {
        let definition = entry.definitionLanguage === targetLanguage ? entry.d.join('; ') : ''
        if (!definition) {
          const generated = await getEnrichment(db, {
            word: entry.t,
            task: 'definitions',
            language: targetLanguage,
            sourceLanguage,
            targetLanguage,
            userContext: lookupContext,
          })
          if (generated.definitions?.length) {
            setChineseDefinitions(generated.definitions)
            setSelectedChineseDefinition(0)
            definition = generated.definitions[0]
          }
        }
        if (definition) await handleGenerateExamples(readExampleDifficulty(), readExampleCount(), definition)
      }
    }).catch(() => undefined)
    void getKnownWordEntry(db, entry.t, targetLanguage).then(existing => setKnownEntry(Boolean(existing)))
  }, [db, entry])

  const handleSpeak = () => {
    void play(entry.t, targetLanguage, targetLanguage === 'zh' ? {
      zhScript: 'traditional',
      fallbackText: entry.s,
    } : undefined)
  }

  const handleSpeakSentence = (sentence: string) => {
    void play(sentence, targetLanguage, targetLanguage === 'zh' ? { zhScript: 'traditional' } : undefined)
  }

  const handleChineseDefinitions = async () => {
    setDefinitionLoading(true)
    setDefinitionError(null)
    try {
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'definitions',
        language: targetLanguage,
        sourceLanguage,
        targetLanguage,
        userContext: lookupContext,
      })
      if (!result.definitions?.length) throw new Error(`No ${targetLanguages[targetLanguage].name} definition was returned.`)
      setChineseDefinitions(result.definitions)
      setSelectedChineseDefinition(0)
    } catch (requestError) {
      setDefinitionError(requestError instanceof Error ? requestError.message : `Could not generate ${targetLanguages[targetLanguage].name} definitions.`)
    } finally {
      setDefinitionLoading(false)
    }
  }

  const handleGenerateExamples = async (
    difficulty: ExampleDifficulty = exampleDifficulty,
    count: ExampleCount = exampleCount,
    definitionOverride?: string,
  ) => {
    setLoadingExamples(true)
    setCardError(null)
    try {
      const definition = definitionOverride
        || chineseDefinitions?.[selectedChineseDefinition]
        || nativeDefinitions?.join('; ')
        || entry.d.join('; ')
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'examples',
        definition,
        userContext: lookupContext,
        language: targetLanguage,
        sourceLanguage,
        targetLanguage,
        exampleCount: count,
        includeTranslation: false,
        difficulty,
        avoidExamples: generatedExamples.map(example => example.sentence),
      })
      if (result.examples?.length !== count) throw new Error(`Expected ${count} example sentences.`)
      const examples = await Promise.all(result.examples.map(async example => ({
        ...example,
        source: 'generated' as const,
        ...(targetLanguage === 'ja'
          ? await getPronunciation(example.sentence, targetLanguage, example.reading || example.furigana)
          : (await getSentencePronunciations(example.sentence, entry.t, [entry.p]))[0]),
      })))
      setGeneratedExamples(examples)
      const defaults = customExampleText.trim()
        ? [customExampleText.trim(), examples[0]?.sentence].filter((sentence): sentence is string => Boolean(sentence))
        : examples.slice(0, 2).map(example => example.sentence)
      setSelectedExampleSentences(defaults)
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
    const readingPromise = targetLanguage === 'ja'
      ? getPronunciation(sentence, targetLanguage)
      : getSentencePronunciations(sentence, entry.t, [entry.p]).then(([reading]) => reading)
    void readingPromise.then(reading => {
      if (active && reading) setCustomExampleReading(reading)
    }).catch(() => {
      if (active) setCustomExampleReading({ pinyin: '', zhuyin: '' })
    })
    return () => { active = false }
  }, [customExampleText, entry.t, entry.p, targetLanguage])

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
        language: sourceLanguage,
        sourceLanguage,
        targetLanguage,
      })
      if (result.translation) setTranslations(previous => ({ ...previous, [sentence]: result.translation as string }))
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not translate example.')
    } finally {
      setLoadingTranslation(null)
    }
  }

  const handleNuance = async (language: SourceLanguage) => {
    if (nuances[language] || loadingNuance) return
    setLoadingNuance(language)
    try {
      const result = await getEnrichment(db, {
        word: entry.t,
        task: 'nuance',
        definition: chineseDefinitions?.[selectedChineseDefinition] || nativeDefinitions?.join('; ') || entry.d.join('; '),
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
      await addKnownWord(db, entry.t, entry.s, entry.t, 'lookup', targetLanguage)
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
      const selectedSentences = selectedExampleSentences.slice(0, 6)
      const orderedExamples = allExamples.map(example => {
        const syncOrder = selectedSentences.indexOf(example.sentence)
        return syncOrder < 0 ? example : { ...example, syncOrder }
      })
      const selectedExample = orderedExamples.find(example => example.sentence === selectedSentences[0])
      if (!selectedExample) throw new Error('Select at least one example to sync.')
      const card = createCardFromEntry(entry, {
        context: nuances[sourceLanguage] || nuances[targetLanguage] ? {
          nuance: nuances[sourceLanguage] ?? nuances[targetLanguage] ?? '',
          collocations: [],
          notes: '',
        } : undefined,
        nuanceTranslations: {
          ...(nuances.en ? { en: nuances.en } : {}),
          ...(nuances.zh ? { zh: nuances.zh } : {}),
          ...(nuances.ja ? { ja: nuances.ja } : {}),
        },
        examples: orderedExamples.map(example => ({ ...example, translation: translations[example.sentence] ?? example.translation })),
        example: selectedExample ? { ...selectedExample, translation: translations[selectedExample.sentence] ?? selectedExample.translation } : undefined,
        userContext: lookupContext,
        userNotes: userNotes || undefined,
      })
      card.frequencyRank = targetLanguage === 'zh' ? await getChineseFrequencyRank(entry.t, entry.s) : undefined
      card.sourceLanguage = sourceLanguage
      const generatedDefinition = chineseDefinitions?.[selectedChineseDefinition]
      card.targetDefinitions = entry.definitionLanguage === targetLanguage
        ? entry.d
        : generatedDefinition ? [generatedDefinition] : []
      card.sourceDefinitions = entry.definitionLanguage === targetLanguage ? [] : nativeDefinitions ?? entry.d
      await saveCard(db, card)
      setSenseCardStatus('draft')
      if (knownEntry && markWordFormUnlearned) {
        await removeKnownWord(db, entry.t, targetLanguage)
        setKnownEntry(false)
        setMarkWordFormUnlearned(false)
      }
      if (selectedExample?.sentence) {
        await markSelectedExampleWordsKnown(db, selectedExample.sentence, entry.t, targetLanguage)
      }
      setCardAdded(true)
      onCardAdded?.()
      onClose()
    } catch (requestError) {
      setCardError(requestError instanceof Error ? requestError.message : 'Could not create the Anki card.')
    } finally {
      setLoading(false)
    }
  }

  useShortcut('lookupClose', onClose, !loading)
  useShortcut('lookupKnown', () => void handleMarkKnown(), !knownLoading && !loading)
  useShortcut('lookupDefinition', () => void handleChineseDefinitions(), !definitionLoading && entry.definitionLanguage !== targetLanguage && !chineseDefinitions)
  useShortcut('lookupRegenerate', () => void handleGenerateExamples(exampleDifficulty, exampleCount), !loadingExamples)
  useShortcut('lookupEnglishNuance', () => void handleNuance(sourceLanguage), loadingNuance === null && !nuances[sourceLanguage])
  useShortcut('lookupChineseNuance', () => void handleNuance(targetLanguage), loadingNuance === null && !nuances[targetLanguage])
  useShortcut('lookupSave', () => void handleAddCard(), !loading && !cardAdded && !cardExists && selectedExampleSentences.length > 0)

  return (
    <main className="word-detail word-detail-page" aria-labelledby="word-detail-title">
        <div className="detail-page-toolbar">
          <Button className="detail-page-back" onClick={onClose} startIcon={<ArrowLeft size={18} aria-hidden="true" />}>Back</Button>
        </div>
        
        {/* Word header */}
        <div className="word-header">
          <div className="review-word-row">
            <h1 className="word-display" id="word-detail-title">
              {entry.t}
              {entry.t !== entry.s && targetLanguage === 'zh' && <span className="word-display-simplified" lang="zh-Hans"> ({entry.s})</span>}
            </h1>
            <IconButton className="tts-btn" onClick={handleSpeak} disabled={loadingText !== null} aria-busy={loadingText === entry.t} title={loadingText === entry.t ? 'Loading audio' : `Listen to ${entry.t}`} aria-label={loadingText === entry.t ? 'Loading audio' : `Listen to ${entry.t}`}>{loadingText === entry.t ? '…' : <Volume2 size={20} aria-hidden="true" />}</IconButton>
          </div>
          <div className="review-word-pronunciation">
            <PronunciationDetails text={entry.t} targetLanguage={targetLanguage} dictionaryReading={entry.p} defaultOpen />
          </div>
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
            <Button size="small" onClick={() => void handleMarkKnown()} disabled={knownLoading || loading}>
              {knownLoading ? 'Saving…' : <>Mark known <ShortcutHint id="lookupKnown" /></>}
            </Button>
          )}
        </section>

        {/* Definitions */}
        <section className="lookup-stage lookup-definitions-stage">
          <div className="lookup-stage-heading"><h3>Definitions</h3></div>
          <ul className="definitions">
            {(nativeDefinitions ?? entry.d).map((def, i) => (
              <li key={i} lang={sourceLanguage === 'en' ? 'en' : targetLanguages[sourceLanguage].htmlLang}>{def}</li>
            ))}
          </ul>
          {entry.definitionLanguage !== targetLanguage && !chineseDefinitions && (
            <Button className="definition-ai-btn" size="small" variant="outlined" onClick={() => void handleChineseDefinitions()} disabled={definitionLoading}>
              {definitionLoading ? 'Looking up…' : <>{targetLanguages[targetLanguage].name} definition <ShortcutHint id="lookupDefinition" /></>}
            </Button>
          )}
          {definitionError && <p className="enrichment-error" role="alert">{definitionError}</p>}
          {chineseDefinitions && (
            <Accordion className="reveal-details lookup-definition-disclosure" disableGutters elevation={0}>
              <AccordionSummary aria-label={`Show ${targetLanguages[targetLanguage].name} definitions`} expandIcon={<ChevronRight size={16} aria-hidden="true" />}>
                {targetLanguages[targetLanguage].name} definitions · {targetLanguages[targetLanguage].shortName}
              </AccordionSummary>
              <AccordionDetails>
                <fieldset className="ai-definition-choices" aria-label={`Choose ${targetLanguages[targetLanguage].name} definition`}>
                  {chineseDefinitions.map((definition, index) => (
                    <label key={`${definition}-${index}`}>
                      <Radio
                        size="small"
                        name="chinese-definition"
                        checked={selectedChineseDefinition === index}
                        onChange={() => setSelectedChineseDefinition(index)}
                      />
                      <span lang={targetLanguages[targetLanguage].htmlLang}>{definition}</span>
                    </label>
                  ))}
                </fieldset>
              </AccordionDetails>
            </Accordion>
          )}
        </section>

        <section className="lookup-stage lookup-context-section">
          <h3>Context</h3>
          <TextField
            id="lookup-context"
            value={lookupContext}
            onChange={event => {
              setLookupContext(event.target.value)
              window.localStorage.setItem('mnemo-lookup-context', event.target.value)
            }}
            placeholder="Where did you encounter this?"
            aria-label="Where did you encounter this?"
            fullWidth
            size="small"
          />
        </section>

        <section className="lookup-stage">
          <div className="lookup-stage-heading">
            <h3>Examples</h3>
            <div className="lookup-example-generation-actions">
              <ExampleGenerationControls
                difficulty={exampleDifficulty}
                count={exampleCount}
                loading={loadingExamples}
                hasExamples={generatedExamples.length > 0}
                shortcutId="lookupRegenerate"
                onDifficultyChange={setExampleDifficulty}
                onCountChange={setExampleCount}
                onGenerate={() => void handleGenerateExamples(exampleDifficulty, exampleCount)}
              />
            </div>
          </div>
          {[customExample ?? { sentence: '', translation: '', source: 'user' as const }, ...generatedExamples].map((example, index) => (
            <article
              className={`generated-example${example.source === 'user' ? ' custom-example-card' : ''}`}
              data-selected={selectedExampleSentences.includes(example.sentence)}
              key={`${example.source ?? 'example'}-${index}`}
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
                  disabled={!example.sentence || loading}
                  aria-pressed={Boolean(example.sentence && selectedExampleSentences.includes(example.sentence))}
                  aria-label={`${selectedExampleSentences.includes(example.sentence) ? 'Remove' : 'Select'} example ${index + 1} for Anki: ${example.sentence || 'Your example'}`}
                  title={selectedExampleSentences[0] === example.sentence ? 'First selected; gets audio' : 'Select for Anki in order'}
                  onClick={() => setSelectedExampleSentences(previous => {
                    const next = previous.includes(example.sentence)
                      ? previous.filter(sentence => sentence !== example.sentence)
                      : [...previous, example.sentence].slice(0, 6)
                    return next
                  })}
                >
                  {example.sentence && selectedExampleSentences.includes(example.sentence) && (
                    <span className="example-choice-order">{selectedExampleSentences.indexOf(example.sentence) + 1}</span>
                  )}
                </IconButton>
                <IconButton
                  className="tts-btn"
                  type="button"
                  onClick={() => handleSpeakSentence(example.sentence)}
                  disabled={!example.sentence || loadingText !== null}
                  aria-label={`Listen to example ${index + 1}`}
                >{loadingText === example.sentence ? '…' : <Volume2 size={18} aria-hidden="true" />}</IconButton>
              </div>
              <PronunciationDetails text={example.sentence} targetLanguage={targetLanguage} sentenceWord={entry.t} sentenceReadings={[example.pinyin || example.reading || entry.p]}>
                <Accordion
                  className="reveal-details translation-reveal"
                  onChange={(_, expanded) => { if (expanded && example.sentence) void handleTranslateExample(example.sentence) }}
                  disableGutters
                  elevation={0}
                >
                  <AccordionSummary aria-label={`Show ${sourceLanguageNames[sourceLanguage]} translation`} title={`${sourceLanguageNames[sourceLanguage]} translation`} expandIcon={<ChevronRight size={16} aria-hidden="true" />}>
                    <span aria-hidden="true">{sourceLanguage.toUpperCase()}</span>
                  </AccordionSummary>
                  <AccordionDetails className="reveal-content">
                    {loadingTranslation === example.sentence && <p role="status">Translating…</p>}
                    {translations[example.sentence] && <p>{translations[example.sentence]}</p>}
                  </AccordionDetails>
                </Accordion>
              </PronunciationDetails>
            </article>
          ))}
        </section>

        <section className="lookup-stage">
          <div className="lookup-stage-heading"><h3>Nuance</h3></div>
          <div className="lookup-nuance-actions">
            {[...new Set([sourceLanguage, targetLanguage])].map((language, index) => (
              <Button key={language} className="definition-ai-btn" size="small" variant="outlined" onClick={() => void handleNuance(language)} disabled={loadingNuance !== null}>
                {loadingNuance === language ? 'Loading…' : nuances[language] ? `${sourceLanguageNames[language]} loaded` : <>{sourceLanguageNames[language]} nuance <ShortcutHint id={index === 0 ? 'lookupEnglishNuance' : 'lookupChineseNuance'} /></>}
              </Button>
            ))}
          </div>
          {nuances[sourceLanguage] && <p lang={sourceLanguage === 'en' ? 'en' : targetLanguages[sourceLanguage].htmlLang}>{nuances[sourceLanguage]}</p>}
          {targetLanguage !== sourceLanguage && nuances[targetLanguage] && <p lang={targetLanguages[targetLanguage].htmlLang}>{nuances[targetLanguage]}</p>}
        </section>

        {/* User notes */}
        <section className="lookup-stage notes-input-section">
          <div className="lookup-stage-heading"><h3>Notes</h3></div>
          <TextField
            className="notes-input"
            placeholder="Add your own notes..."
            value={userNotes}
            onChange={e => setUserNotes(e.target.value)}
            multiline
            minRows={2}
            fullWidth
          />
        </section>

        {/* Add card button */}
        <div className="card-actions">
          {knownEntry && !cardAdded && !cardExists && (
            <FormControlLabel
              className="mark-unlearned-option"
              control={<Checkbox checked={markWordFormUnlearned} onChange={event => setMarkWordFormUnlearned(event.target.checked)} size="small" />}
              label="Also mark this word form unlearned for future text imports"
            />
          )}
          {cardError && <p className="enrichment-error" role="alert">{cardError}</p>}
          {cardAdded ? (
            <div className="card-added-msg">Draft saved for sync</div>
          ) : cardExists ? (
            <div className="card-exists-msg">Card already exists</div>
          ) : (
            <Button className="add-card-btn" variant="contained" onClick={handleAddCard} disabled={loading || selectedExampleSentences.length === 0} fullWidth>
              {loading ? 'Saving…' : <>{knownEntry ? 'Save card for this sense' : 'Save card draft'} <ShortcutHint id="lookupSave" /></>}
            </Button>
          )}
        </div>
    </main>
  )
}
