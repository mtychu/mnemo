import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Search } from 'lucide-react'
import { Button, Checkbox, FormControl, FormControlLabel, IconButton, InputLabel, ListItemText, MenuItem, Select } from '@mui/material'
import type { SelectChangeEvent } from '@mui/material'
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
import { getAllKnownWords, importKnownWords, isDictionaryWord } from '../db/dictionary'
import type { TargetLanguage } from '../languages'
import './AnkiImportView.css'

interface AnkiVocabularyBuilderProps {
  db: IDBPDatabase<any>
  targetLanguage: TargetLanguage
  onBack: () => void
}

type Phase = 'scope' | 'preview'

export function AnkiVocabularyBuilder({ db, targetLanguage, onBack }: AnkiVocabularyBuilderProps) {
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
        const accepted = await Promise.all(batch.map(async word => await isDictionaryWord(db, word.word, targetLanguage) ? word : null))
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
      const existing = await getAllKnownWords(db, targetLanguage)
      const removable = existing.filter(item =>
        (item.source === 'anki' || item.source === 'anki-vocabulary-builder')
        && leechWords.has(item.word)
        && !reviewedWords.has(item.word),
      )
      if (removable.length) {
        const transaction = db.transaction('knownWordsV2', 'readwrite')
        for (const item of removable) await transaction.store.delete(item.storageKey)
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
      })), targetLanguage)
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
        <IconButton className="back-btn" onClick={phase === 'preview' ? () => setPhase('scope') : onBack} aria-label={phase === 'preview' ? 'Back to scope' : 'Back'}>
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
        <h1>Build vocabulary from Anki</h1>
      </header>

      <div className="anki-import-content">
        {loading && <p className="anki-status">Connecting to AnkiConnect…</p>}
        {error && <p className="anki-error" role="alert">{error}</p>}
        {message && <p className="anki-success" role="status">{message}</p>}

        {!loading && phase === 'scope' && (
          <>
            <p className="anki-intro">Choose which cards represent vocabulary you already understand. Mnemo will read the selected vocabulary field and validated words from the chosen sentence fields.</p>

            <FormControl fullWidth size="small">
              <InputLabel id="anki-deck-scope-label">Deck scope</InputLabel>
              <Select
                labelId="anki-deck-scope-label"
                value={allDecks ? 'all' : 'selected'}
                label="Deck scope"
                onChange={event => setAllDecks(event.target.value === 'all')}
              >
                <MenuItem value="all">All decks</MenuItem>
                <MenuItem value="selected">Selected decks</MenuItem>
              </Select>
            </FormControl>

            {!allDecks && (
              <fieldset className="anki-scope-options">
                <legend>Decks</legend>
                {decks.map(deck => (
                  <FormControlLabel
                    key={deck}
                    control={
                      <Checkbox
                        size="small"
                        checked={selectedDecks.includes(deck)}
                        onChange={() => setSelectedDecks(previous => previous.includes(deck) ? previous.filter(item => item !== deck) : [...previous, deck])}
                      />
                    }
                    label={deck}
                  />
                ))}
              </fieldset>
            )}

            <p className="anki-mode-help">
              Known vocabulary includes only reviewed, unsuspended cards without the Anki <code>leech</code> tag.
            </p>

            <FormControl fullWidth size="small">
              <InputLabel id="anki-note-type-label">Note type</InputLabel>
              <Select labelId="anki-note-type-label" value={modelName} label="Note type" onChange={event => setModelName(event.target.value)} disabled={!models.length || working}>
                {models.map(model => <MenuItem key={model.name} value={model.name}>{model.name}</MenuItem>)}
              </Select>
            </FormControl>

            <FormControl fullWidth size="small">
              <InputLabel id="anki-card-type-label">Card type</InputLabel>
              <Select labelId="anki-card-type-label" value={templateOrd === undefined ? 'all' : String(templateOrd)} label="Card type" onChange={event => setTemplateOrd(event.target.value === 'all' ? undefined : Number(event.target.value))}>
                <MenuItem value="all">All card types</MenuItem>
                {templates.map(template => <MenuItem key={template.ord} value={String(template.ord)}>{template.name}</MenuItem>)}
              </Select>
            </FormControl>

            <FormControl fullWidth size="small">
              <InputLabel id="anki-vocabulary-field-label">Vocabulary field</InputLabel>
              <Select labelId="anki-vocabulary-field-label" value={vocabField} label="Vocabulary field" onChange={event => setVocabField(event.target.value)}>
                {selectedModel?.fields.map(field => <MenuItem key={field} value={field}>{field}</MenuItem>)}
              </Select>
            </FormControl>

            <FormControl fullWidth size="small">
              <InputLabel id="anki-sentence-fields-label">Sentence fields</InputLabel>
              <Select<string[]>
                multiple
                labelId="anki-sentence-fields-label"
                value={sentenceFields}
                label="Sentence fields"
                onChange={(event: SelectChangeEvent<string[]>) => {
                  const value = event.target.value
                  setSentenceFields(typeof value === 'string' ? value.split(',') : value)
                }}
                renderValue={selected => selected.join(', ')}
              >
                {selectedModel?.fields.map(field => (
                  <MenuItem key={field} value={field}>
                    <Checkbox checked={sentenceFields.includes(field)} size="small" />
                    <ListItemText primary={field} />
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <Button className="anki-preview-btn" variant="contained" onClick={() => void handlePreview()} disabled={working || !activeDecks.length || !modelName || !vocabField} startIcon={<Search size={17} aria-hidden="true" />}>
              {working ? 'Previewing…' : 'Preview vocabulary'}
            </Button>
            <Button className="anki-repair-btn" variant="outlined" onClick={() => void handleRepairLeechVocabulary()} disabled={working || !activeDecks.length || !modelName || !vocabField}>
              Remove leech-only Anki words from known vocabulary
            </Button>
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
                <Button size="small" onClick={() => setSelectedWords(new Set(preview.words.map(word => word.word)))}>Select all</Button>
              </div>
              <div className="anki-word-list">
                {vocabularyWords.map(word => (
                  <label className="anki-word-item" key={word.word}>
                    <Checkbox size="small" checked={selectedWords.has(word.word)} onChange={() => toggleWord(word.word)} />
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
                    <Checkbox size="small" checked={selectedWords.has(word.word)} onChange={() => toggleWord(word.word)} />
                    <span>{word.word}</span><small>example</small>
                  </label>
                ))}
              </div>
            </section>

            <Button className="anki-import-btn" variant="contained" onClick={() => void handleImport()} disabled={working || selectedWords.size === 0} startIcon={<Check size={17} aria-hidden="true" />}>
              {working ? 'Importing…' : `Add ${selectedWords.size} words to vocabulary`}
            </Button>
          </>
        )}
      </div>
    </main>
  )
}
