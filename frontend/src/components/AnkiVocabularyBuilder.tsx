import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Search } from 'lucide-react'
import type { IDBPDatabase } from 'idb'
import {
  getAnkiModelsForScope,
  getAnkiOptions,
  getAnkiTemplates,
  previewAnkiVocabulary,
  type AnkiModel,
  type AnkiPreview,
  type VocabularyBuildOptions,
} from '../api/anki'
import { importKnownWords, isDictionaryWord } from '../db/dictionary'
import './AnkiImportView.css'

interface AnkiVocabularyBuilderProps {
  db: IDBPDatabase<any>
  onBack: () => void
}

type Phase = 'scope' | 'preview'

export function AnkiVocabularyBuilder({ db, onBack }: AnkiVocabularyBuilderProps) {
  const [phase, setPhase] = useState<Phase>('scope')
  const [decks, setDecks] = useState<string[]>([])
  const [selectedDecks, setSelectedDecks] = useState<string[]>([])
  const [allDecks, setAllDecks] = useState(true)
  const [models, setModels] = useState<AnkiModel[]>([])
  const [modelName, setModelName] = useState('')
  const [templates, setTemplates] = useState<Array<{ name: string; ord: number }>>([])
  const [templateOrd, setTemplateOrd] = useState<number | undefined>()
  const [cardState] = useState<VocabularyBuildOptions['cardState']>('reviewed')
  const [vocabField, setVocabField] = useState('')
  const [sentenceFields, setSentenceFields] = useState<string[]>([])
  const [preview, setPreview] = useState<AnkiPreview | null>(null)
  const [selectedWords, setSelectedWords] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const activeDecks = useMemo(() => allDecks ? decks : selectedDecks, [allDecks, decks, selectedDecks])
  const selectedModel = models.find(model => model.name === modelName)
  const vocabularyWords = preview?.words.filter(word => word.kind === 'vocabulary') ?? []
  const sentenceWords = preview?.words.filter(word => word.kind === 'example') ?? []

  useEffect(() => {
    getAnkiOptions()
      .then(options => {
        setDecks(options.decks)
        setSelectedDecks(options.decks.filter(deck => deck === '中文'))
      })
      .catch(requestError => setError(requestError instanceof Error ? requestError.message : 'Could not load Anki decks.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!activeDecks.length) {
      setModels([])
      setModelName('')
      return
    }
    setWorking(true)
    setError(null)
    getAnkiModelsForScope(activeDecks, allDecks)
      .then(scopeModels => {
        setModels(scopeModels)
        const preferred = scopeModels.find(model => model.name === 'Chinese Sentence')
        setModelName(preferred?.name ?? scopeModels[0]?.name ?? '')
      })
      .catch(requestError => setError(requestError instanceof Error ? requestError.message : 'Could not load note types.'))
      .finally(() => setWorking(false))
  }, [activeDecks.join('\n')])

  useEffect(() => {
    const fields = selectedModel?.fields ?? []
    setVocabField(fields.find(field => /^(word|vocab|term|expression)$/i.test(field)) ?? fields[0] ?? '')
    setSentenceFields(fields.filter(field => /sentence|example/i.test(field) && !/english|translation|audio/i.test(field)))
    setPreview(null)
    setMessage(null)
  }, [modelName])

  useEffect(() => {
    if (!modelName) {
      setTemplates([])
      setTemplateOrd(undefined)
      return
    }
    getAnkiTemplates(modelName)
      .then(cardTemplates => {
        setTemplates(cardTemplates)
        setTemplateOrd(undefined)
      })
      .catch(requestError => setError(requestError instanceof Error ? requestError.message : 'Could not load card types.'))
  }, [modelName])

  const handlePreview = async () => {
    if (!activeDecks.length || !modelName || !vocabField) return
    if (cardState === 'suspended') {
      setError('Suspended cards are learning candidates, not known vocabulary. Use “Import from Anki” and choose Suspended cards instead.')
      return
    }
    setWorking(true)
    setError(null)
    setMessage(null)
    try {
      const result = await previewAnkiVocabulary({
        decks: activeDecks,
        noteType: modelName,
        vocabField,
        sentenceFields,
        cardState,
        templateOrd,
      })
      const validated: Array<typeof result.words[number]> = []
      const direct = result.words.filter(word => word.kind === 'vocabulary')
      const sentenceCandidates = result.words.filter(word => word.kind === 'example')
      validated.push(...direct)
      for (let index = 0; index < sentenceCandidates.length; index += 250) {
        const batch = sentenceCandidates.slice(index, index + 250)
        const accepted = await Promise.all(batch.map(async word => await isDictionaryWord(db, word.word) ? word : null))
        validated.push(...accepted.filter(word => word !== null))
        await new Promise(resolve => window.setTimeout(resolve, 0))
      }
      const words = validated
      setPreview({ learnedNotes: result.learnedNotes, words })
      setSelectedWords(new Set(words.map(word => word.word)))
      setPhase('preview')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not preview vocabulary.')
    } finally {
      setWorking(false)
    }
  }

  const toggleWord = (word: string) => {
    setSelectedWords(previous => {
      const next = new Set(previous)
      if (next.has(word)) next.delete(word)
      else next.add(word)
      return next
    })
  }

  const handleRepairLeechVocabulary = async () => {
    if (!activeDecks.length || !modelName || !vocabField) return
    setWorking(true)
    setError(null)
    try {
      const [leechPreview, reviewedPreview] = await Promise.all([
        previewAnkiVocabulary({ decks: activeDecks, noteType: modelName, vocabField, sentenceFields, cardState: 'leeches', templateOrd }),
        previewAnkiVocabulary({ decks: activeDecks, noteType: modelName, vocabField, sentenceFields, cardState: 'reviewed', templateOrd }),
      ])
      const leechWords = new Set(leechPreview.words.map(item => item.word))
      const reviewedWords = new Set(reviewedPreview.words.map(item => item.word))
      const existing = await db.getAll('knownWords')
      const removable = existing.filter(item =>
        (item.source === 'anki' || item.source === 'anki-vocabulary-builder')
        && leechWords.has(item.word)
        && !reviewedWords.has(item.word),
      )
      if (removable.length) {
        const transaction = db.transaction('knownWords', 'readwrite')
        for (const item of removable) await transaction.store.delete(item.word)
        await transaction.done
      }
      setMessage(`Removed ${removable.length} leech-only word${removable.length === 1 ? '' : 's'} from known vocabulary. ${existing.length - removable.length} known word${existing.length - removable.length === 1 ? ' was' : 's were'} preserved.`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not repair known vocabulary from Anki leeches.')
    } finally {
      setWorking(false)
    }
  }

  const handleImport = async () => {
    if (cardState === 'suspended') {
      setError('Suspended cards cannot be added to known vocabulary. Use “Import from Anki” to review them instead.')
      return
    }
    const words = [...selectedWords]
    if (!words.length) return
    setWorking(true)
    setError(null)
    try {
      const added = await importKnownWords(db, words.map(word => ({
        word,
        simplified: word,
        traditional: word,
        source: 'anki-vocabulary-builder',
      })))
      setMessage(`Added ${added} words to your vocabulary. ${words.length - added} were already known.`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not import vocabulary.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <main className="anki-import-view">
      <header>
        <button className="back-btn" type="button" onClick={phase === 'preview' ? () => setPhase('scope') : onBack} aria-label={phase === 'preview' ? 'Back to scope' : 'Back'}>
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1>Build vocabulary from Anki</h1>
      </header>

      <div className="anki-import-content">
        {loading && <p className="anki-status">Connecting to AnkiConnect…</p>}
        {error && <p className="anki-error" role="alert">{error}</p>}
        {message && <p className="anki-success" role="status">{message}</p>}

        {!loading && phase === 'scope' && (
          <>
            <p className="anki-intro">Choose which cards represent vocabulary you already understand. Mnemo will read the selected vocabulary field and validated words from the chosen sentence fields.</p>

            <label>
              Deck scope
              <select value={allDecks ? 'all' : 'selected'} onChange={event => setAllDecks(event.target.value === 'all')}>
                <option value="all">All decks</option>
                <option value="selected">Selected decks</option>
              </select>
            </label>

            {!allDecks && (
              <fieldset className="anki-scope-options">
                <legend>Decks</legend>
                {decks.map(deck => (
                  <label key={deck}>
                    <input
                      type="checkbox"
                      checked={selectedDecks.includes(deck)}
                      onChange={() => setSelectedDecks(previous => previous.includes(deck) ? previous.filter(item => item !== deck) : [...previous, deck])}
                    />
                    <span>{deck}</span>
                  </label>
                ))}
              </fieldset>
            )}

            <p className="anki-mode-help">
              Known vocabulary includes only reviewed, unsuspended cards without the Anki <code>leech</code> tag.
            </p>

            <label>
              Note type
              <select value={modelName} onChange={event => setModelName(event.target.value)} disabled={!models.length || working}>
                {models.map(model => <option key={model.name} value={model.name}>{model.name}</option>)}
              </select>
            </label>

            <label>
              Card type
              <select value={templateOrd === undefined ? '' : templateOrd} onChange={event => setTemplateOrd(event.target.value === '' ? undefined : Number(event.target.value))}>
                <option value="">All card types</option>
                {templates.map(template => <option key={template.ord} value={template.ord}>{template.name}</option>)}
              </select>
            </label>

            <label>
              Vocabulary field
              <select value={vocabField} onChange={event => setVocabField(event.target.value)}>
                {selectedModel?.fields.map(field => <option key={field} value={field}>{field}</option>)}
              </select>
            </label>

            <div className="anki-multi-select-control">
              <span className="anki-multi-select-label">Sentence fields</span>
              <details className="anki-multi-select">
                <summary>
                  <span>{sentenceFields.length ? `${sentenceFields.length} selected` : 'Select sentence fields'}</span>
                  <span aria-hidden="true">⌄</span>
                </summary>
                <div className="anki-multi-select-menu" role="listbox" aria-multiselectable="true" aria-label="Sentence fields">
                  {selectedModel?.fields.map(field => {
                    const selected = sentenceFields.includes(field)
                    return (
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        key={field}
                        onClick={() => setSentenceFields(previous => previous.includes(field)
                          ? previous.filter(item => item !== field)
                          : [...previous, field])}
                      >
                        <span className="anki-multi-select-check" aria-hidden="true">{selected && <Check size={15} />}</span>
                        <span>{field}</span>
                      </button>
                    )
                  })}
                </div>
              </details>
              {sentenceFields.length > 0 && (
                <p className="anki-multi-select-summary">{sentenceFields.join(', ')}</p>
              )}
            </div>

            <button className="anki-preview-btn" type="button" onClick={() => void handlePreview()} disabled={working || !activeDecks.length || !modelName || !vocabField}>
              <Search size={17} aria-hidden="true" /> {working ? 'Previewing…' : 'Preview vocabulary'}
            </button>
            <button className="anki-repair-btn" type="button" onClick={() => void handleRepairLeechVocabulary()} disabled={working || !activeDecks.length || !modelName || !vocabField}>
              Remove leech-only Anki words from known vocabulary
            </button>
          </>
        )}

        {!loading && phase === 'preview' && preview && (
          <>
            <div className="anki-preview-header">
              <div>
                <strong>{preview.words.length} unique words</strong>
                <span>{preview.learnedNotes} notes read · {activeDecks.length} decks</span>
              </div>
            </div>

            <section className="anki-preview">
              <div className="anki-preview-header">
                <strong>{vocabularyWords.length} vocabulary-field words</strong>
                <button type="button" onClick={() => setSelectedWords(new Set(preview.words.map(word => word.word)))}>Select all</button>
              </div>
              <div className="anki-word-list">
                {vocabularyWords.map(word => (
                  <label className="anki-word-item" key={word.word}>
                    <input type="checkbox" checked={selectedWords.has(word.word)} onChange={() => toggleWord(word.word)} />
                    <span>{word.word}</span><small>vocabulary</small>
                  </label>
                ))}
              </div>
            </section>

            <section className="anki-preview">
              <div className="anki-preview-header">
                <strong>{sentenceWords.length} validated sentence words</strong>
                <span>Known dictionary entries only</span>
              </div>
              <div className="anki-word-list">
                {sentenceWords.map(word => (
                  <label className="anki-word-item" key={word.word}>
                    <input type="checkbox" checked={selectedWords.has(word.word)} onChange={() => toggleWord(word.word)} />
                    <span>{word.word}</span><small>example</small>
                  </label>
                ))}
              </div>
            </section>

            <button className="anki-import-btn" type="button" onClick={() => void handleImport()} disabled={working || selectedWords.size === 0}>
              <Check size={17} aria-hidden="true" /> {working ? 'Importing…' : `Add ${selectedWords.size} words to vocabulary`}
            </button>
          </>
        )}
      </div>
    </main>
  )
}
