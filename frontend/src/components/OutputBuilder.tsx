import { useState } from 'react'
import { ArrowLeft, Check, Volume2 } from 'lucide-react'
import { Button, Chip, IconButton, TextField } from '@mui/material'
import type { IDBPDatabase } from 'idb'
import { getEnrichment, type ExampleResponse } from '../api/enrichment'
import { getPronunciation } from '../api/pronunciation'
import { saveCard } from '../db/cards'
import type { SourceLanguage, TargetLanguage } from '../languages'
import { targetLanguages } from '../languages'
import { useSpeech } from '../api/useSpeech'
import { ExampleGenerationControls, readExampleCount, readExampleDifficulty, type ExampleCount, type ExampleDifficulty } from './ExampleGenerationControls'
import { ShortcutHint, useShortcut } from '../shortcuts'
import './OutputBuilder.css'

interface OutputBuilderProps {
  db: IDBPDatabase<any>
  initialPrompt: string
  targetLanguage: TargetLanguage
  sourceLanguage: SourceLanguage
  onClose: () => void
  onCardAdded?: () => void
}

function isSingleLexicalItem(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  return /^[\p{L}\p{Script=Han}]+(?:['’-][\p{L}\p{Script=Han}]+)?$/u.test(trimmed)
}

export function OutputBuilder({ db, initialPrompt, targetLanguage, sourceLanguage, onClose, onCardAdded }: OutputBuilderProps) {
  const { play, loadingText } = useSpeech()
  const [prompt, setPrompt] = useState(initialPrompt)
  const [context, setContext] = useState(() => window.localStorage.getItem('mnemo-output-context') ?? '')
  const [difficulty, setDifficulty] = useState<ExampleDifficulty>(readExampleDifficulty)
  const [count, setCount] = useState<ExampleCount>(() => Math.min(3, readExampleCount()) as ExampleCount)
  const [examples, setExamples] = useState<ExampleResponse[]>([])
  const [selectedSentences, setSelectedSentences] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lexicalLookup = isSingleLexicalItem(prompt)

  const generate = async () => {
    const intent = prompt.trim()
    if (!intent || (!lexicalLookup && !context.trim())) {
      setError(lexicalLookup ? 'Enter a word to look up.' : 'Add context so Mnemo can generate a situation-appropriate phrase.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      const result = await getEnrichment(db, {
        word: intent,
        task: 'output',
        userContext: lexicalLookup ? 'Return concise target-language vocabulary equivalents for this one-word lookup.' : context.trim(),
        language: targetLanguage,
        sourceLanguage,
        targetLanguage,
        exampleCount: count,
        includeTranslation: true,
        difficulty,
        avoidExamples: examples.map(example => example.sentence),
      })
      if (result.examples?.length !== count) throw new Error(`Expected ${count} output candidates.`)
      const candidates = await Promise.all(result.examples.map(async example => ({
        ...example,
        source: 'generated' as const,
        ...(await getPronunciation(example.sentence, targetLanguage, example.reading || example.furigana || example.pinyin)),
      })))
      setExamples(candidates)
      setSelectedSentences(candidates.slice(0, lexicalLookup ? 1 : 2).map(example => example.sentence))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not generate output candidates.')
    } finally {
      setLoading(false)
    }
  }

  const toggleSelection = (sentence: string) => {
    if (lexicalLookup) {
      setSelectedSentences([sentence])
      return
    }
    setSelectedSentences(previous => previous.includes(sentence)
      ? previous.filter(item => item !== sentence)
      : [...previous, sentence].slice(0, 6))
  }

  const saveOutputCard = async () => {
    const selected = selectedSentences.slice(0, lexicalLookup ? 1 : 6)
    if (!prompt.trim() || selected.length === 0 || (!lexicalLookup && !context.trim())) return
    setSaving(true)
    setError(null)
    try {
      const primary = examples.find(example => example.sentence === selected[0])
      if (!primary) throw new Error('Select at least one target-language answer.')
      const pronunciation = primary.pinyin && (targetLanguage === 'ja' || primary.zhuyin)
        ? { pinyin: primary.pinyin, zhuyin: primary.zhuyin ?? '' }
        : await getPronunciation(primary.sentence, targetLanguage, primary.reading || primary.furigana || primary.pinyin)
      const simplified = targetLanguage === 'zh'
        ? (await import('opencc-js/t2cn')).Converter({ from: 'tw', to: 'cn' })(primary.sentence)
        : primary.reading || primary.furigana || primary.pinyin || primary.sentence
      const normalizedPrompt = prompt.trim()
      const normalizedContext = context.trim()

      if (lexicalLookup) {
        await saveCard(db, {
          word: primary.sentence,
          cardMode: 'reading',
          traditional: primary.sentence,
          simplified: simplified || primary.sentence,
          pinyin: pronunciation.pinyin,
          zhuyin: pronunciation.zhuyin,
          definitions: primary.translation ? [primary.translation] : [normalizedPrompt],
          sourceDefinitions: [primary.translation || normalizedPrompt],
          sourceLanguage,
          dictionarySources: ['AI output lookup'],
          senseKey: `lookup:${primary.sentence}:${normalizedPrompt}`,
          examples: [],
          context: '',
          language: targetLanguage,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          reviewCount: 0,
          syncState: 'ready',
        })
      } else {
        const orderedExamples = examples.map(example => {
          const syncOrder = selected.indexOf(example.sentence)
          return syncOrder < 0 ? example : { ...example, syncOrder }
        })
        await saveCard(db, {
          word: normalizedPrompt,
          cardMode: 'output',
          outputPrompt: normalizedPrompt,
          traditional: primary.sentence,
          simplified: simplified || primary.sentence,
          pinyin: pronunciation.pinyin,
          zhuyin: pronunciation.zhuyin,
          partOfSpeech: '表達',
          definitions: [normalizedPrompt],
          sourceDefinitions: [normalizedPrompt],
          sourceLanguage,
          senseKey: `output:${normalizedPrompt}:${normalizedContext}`,
          examples: orderedExamples,
          exampleSentence: primary.sentence,
          exampleTranslation: primary.translation,
          exampleReading: pronunciation.pinyin,
          exampleZhuyin: pronunciation.zhuyin,
          context: normalizedContext,
          language: targetLanguage,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          reviewCount: 0,
          syncState: 'ready',
        })
      }
      onCardAdded?.()
      onClose()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save the card.')
    } finally {
      setSaving(false)
    }
  }

  useShortcut('lookupClose', onClose, !saving)
  useShortcut('lookupRegenerate', () => void generate(), !loading && Boolean(prompt.trim()))
  useShortcut('lookupSave', () => void saveOutputCard(), !saving && selectedSentences.length > 0)

  return (
    <main className="output-builder output-builder-page" aria-labelledby="output-builder-title">
      <div className="detail-page-toolbar">
        <Button className="detail-page-back" onClick={onClose} startIcon={<ArrowLeft size={18} aria-hidden="true" />}>Back</Button>
      </div>
      <header className="output-builder-header">
        <span className="output-builder-kicker">{lexicalLookup ? 'Reading card' : 'Output practice'}</span>
        <h1 id="output-builder-title">I’d like to say…</h1>
        <p>{lexicalLookup ? 'Single-word requests create a normal Reading card.' : 'Phrase output cards require a real situation or interaction context.'}</p>
      </header>
      <section className="output-builder-section output-builder-fields">
        <TextField label="Source word or intent" value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="curse / that's it for now" fullWidth />
        <TextField label="Context" value={context} onChange={event => { setContext(event.target.value); window.localStorage.setItem('mnemo-output-context', event.target.value) }} placeholder="Ordering at a restaurant, with a server" multiline minRows={2} fullWidth required={!lexicalLookup} />
      </section>
      <section className="output-builder-section output-builder-generation">
        <div className="output-builder-section-heading"><h2>Responses</h2></div>
        <ExampleGenerationControls difficulty={difficulty} count={count} loading={loading} hasExamples={examples.length > 0} shortcutId="lookupRegenerate" minCount={2} maxCount={3} countLabel="Ways to say it" onDifficultyChange={setDifficulty} onCountChange={setCount} onGenerate={() => void generate()} />
        {error && <p className="output-builder-error" role="alert">{error}</p>}
        <div className="output-candidates">
        {examples.map((example, index) => {
          const selectedIndex = selectedSentences.indexOf(example.sentence)
          return (
            <article className="output-candidate" data-selected={selectedIndex >= 0} key={`${example.sentence}-${index}`}>
              <div className="output-candidate-copy">
                {!lexicalLookup && example.tone && <Chip className="output-tone" label={example.tone} size="small" />}
                <p className="output-candidate-answer" lang={targetLanguages[targetLanguage].htmlLang}>{example.sentence}</p>
                {example.pinyin && <p>{example.pinyin}</p>}
                {example.zhuyin && <p lang="zh-Bopo">{example.zhuyin}</p>}
                {example.translation && <p className="output-candidate-translation">{example.translation}</p>}
                {example.nuance && <p className="output-candidate-nuance">{example.nuance}</p>}
              </div>
              <div className="output-candidate-actions">
                <IconButton onClick={() => void play(example.sentence, 'zh')} disabled={loadingText !== null} aria-label={`Listen to response ${index + 1}`}>
                  {loadingText === example.sentence ? '…' : <Volume2 size={18} />}
                </IconButton>
                <Button size="small" variant={selectedIndex >= 0 ? 'contained' : 'outlined'} onClick={() => toggleSelection(example.sentence)}>
                  {selectedIndex >= 0 ? <><Check size={15} /> {lexicalLookup ? 'Selected' : selectedIndex + 1}</> : 'Select'}
                </Button>
              </div>
            </article>
          )
          })}
        </div>
      </section>
      <footer className="output-builder-actions">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => void saveOutputCard()} disabled={saving || selectedSentences.length === 0 || (!lexicalLookup && !context.trim())}>
          {saving ? 'Saving…' : <>{lexicalLookup ? 'Save reading draft' : 'Save output draft'} <ShortcutHint id="lookupSave" /></>}
        </Button>
      </footer>
    </main>
  )
}
