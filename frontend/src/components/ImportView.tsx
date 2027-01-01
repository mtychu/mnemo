import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Database, FileUp, ListChecks } from 'lucide-react'
import { Button, Checkbox, IconButton, Pagination, TextField } from '@mui/material'
import type { IDBPDatabase } from 'idb'
import { getAllKnownWords, importKnownWords, type KnownWord } from '../db/dictionary'
import type { TargetLanguage } from '../languages'
import { targetLanguages } from '../languages'
import type { Card } from '../db/cards'
import { analyzePastedText, type TextAnalysisResult } from '../api/textAnalysis'
import { ShortcutHint, useShortcut } from '../shortcuts'
import './ImportView.css'

interface ImportedWord {
  word: string
  context: string
  exampleSentence?: string
  importOrigin?: 'file' | 'component' | 'anki' | 'text-analysis'
}

interface ImportViewProps {
  db: IDBPDatabase<any>
  targetLanguage: TargetLanguage
  onImport: (words: ImportedWord[]) => void
  onImportKnownWords: (file: File) => void | Promise<void>
  onImportFromAnki: () => void
  onBuildVocabularyFromAnki: () => void
  onBack: () => void
}

/**
 * View for importing words from CSV or text files.
 * 
 * Supported formats:
 * - CSV: word in first column, optional context in second
 * - Plain text: one word per line
 */
export function ImportView({ db, targetLanguage, onImport, onImportKnownWords, onImportFromAnki, onBuildVocabularyFromAnki, onBack }: ImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const knownWordsInputRef = useRef<HTMLInputElement>(null)
  const [knownWords, setKnownWords] = useState<KnownWord[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [knownQuery, setKnownQuery] = useState('')
  const [knownPage, setKnownPage] = useState(1)
  const [pastedText, setPastedText] = useState('')
  const [pasteContext, setPasteContext] = useState(() => window.localStorage.getItem(`mnemo-text-import-context:${targetLanguage}`) ?? '')
  const [analysis, setAnalysis] = useState<TextAnalysisResult | null>(null)
  const [selectedTextWords, setSelectedTextWords] = useState<Set<string>>(new Set())
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const pageSize = 50

  const loadKnownWords = () => Promise.all([getAllKnownWords(db, targetLanguage), db.getAll('cards')]).then(([words, savedCards]) => {
    setKnownWords(words.sort((first, second) => second.addedDate.localeCompare(first.addedDate)))
    setCards(savedCards.filter(card => card.language === targetLanguage))
  })

  useEffect(() => {
    void loadKnownWords()
  }, [db, targetLanguage])

  useEffect(() => { setKnownPage(1) }, [knownQuery])

  const visibleKnownWords = useMemo(() => {
    const query = knownQuery.trim().toLocaleLowerCase('zh')
    if (!query) return knownWords
    return knownWords.filter(word =>
      word.word.toLocaleLowerCase('zh').includes(query)
      || word.traditional.toLocaleLowerCase('zh').includes(query)
      || word.simplified.toLocaleLowerCase('zh').includes(query)
      || word.source.toLocaleLowerCase().includes(query),
    )
  }, [knownWords, knownQuery])

  const knownPageCount = Math.max(1, Math.ceil(visibleKnownWords.length / pageSize))
  const safeKnownPage = Math.min(knownPage, knownPageCount)
  const pagedKnownWords = visibleKnownWords.slice((safeKnownPage - 1) * pageSize, safeKnownPage * pageSize)
  const cardsByWord = useMemo(() => {
    const index = new Map<string, Card>()
    for (const card of cards) {
      index.set(card.word, card)
      index.set(card.traditional, card)
      index.set(card.simplified, card)
    }
    return index
  }, [cards])

  const ankiStatus = (word: KnownWord) => {
    const card = cardsByWord.get(word.word) ?? cardsByWord.get(word.traditional) ?? cardsByWord.get(word.simplified)
    if (card?.anki) return `Synced · ${card.anki.deck}`
    if (card) return card.syncState === 'failed' ? 'Sync failed' : 'Draft'
    if (word.source === 'anki' || word.source === 'anki-vocabulary-builder') return 'Anki · unlinked'
    return 'Local only'
  }

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const text = await file.text()
    const words = parseFile(text, file.name)
    
    if (words.length > 0) {
      onImport(words)
    }
  }

  const handleAnalyzeText = async () => {
    if (!pastedText.trim()) return
    setAnalyzing(true)
    setAnalysisError(null)
    try {
      const result = await analyzePastedText(db, pastedText, targetLanguage)
      setAnalysis(result)
      setSelectedTextWords(new Set(result.words.map(word => word.word)))
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'Could not analyze this text.')
    } finally {
      setAnalyzing(false)
    }
  }

  const toggleTextWord = (word: string) => {
    setSelectedTextWords(previous => {
      const next = new Set(previous)
      if (next.has(word)) next.delete(word)
      else next.add(word)
      return next
    })
  }

  const handleMarkSelectedKnown = async () => {
    if (!analysis || selectedTextWords.size === 0) return
    const selected = analysis.words.filter(item => selectedTextWords.has(item.word))
    if (selected.length === 0) return
    await importKnownWords(db, selected.map(item => ({
      word: item.word,
      simplified: item.word,
      traditional: item.word,
      source: 'text-analysis',
    })), targetLanguage)
    setAnalysis(previous => previous ? {
      ...previous,
      words: previous.words.filter(item => !selected.some(selectedItem => selectedItem.word === item.word)),
      alreadyKnown: previous.alreadyKnown + selected.length,
    } : previous)
    setSelectedTextWords(new Set())
    await loadKnownWords()
  }

  const parseFile = (text: string, filename: string): ImportedWord[] => {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l)
    
    // Detect CSV by extension or content
    const isCSV = filename.endsWith('.csv') || lines.some(l => l.includes(','))
    
    if (isCSV) {
      return lines.map(line => {
        // Simple CSV parsing (handles most cases)
        const parts = line.split(',').map(p => p.trim().replace(/^["']|["']$/g, ''))
        return {
          word: parts[0] || '',
          context: parts[1] || '',
          importOrigin: 'file' as const,
        }
      }).filter(w => w.word)
    } else {
      // Plain text: one word per line
      return lines.map(word => ({ word, context: '', importOrigin: 'file' as const }))
    }
  }

  useShortcut('vocabularyBack', onBack, true)
  useShortcut('vocabularyAnalyze', () => void handleAnalyzeText(), !analyzing && Boolean(pastedText.trim()))
  useShortcut('vocabularyFromFile', () => fileInputRef.current?.click(), true)
  useShortcut('vocabularyFromAnki', onImportFromAnki, true)
  useShortcut('vocabularyBuildKnown', onBuildVocabularyFromAnki, true)
  useShortcut('vocabularySelectAll', () => analysis && setSelectedTextWords(new Set(analysis.words.map(word => word.word))), Boolean(analysis?.words.length))
  useShortcut('vocabularyClear', () => setSelectedTextWords(new Set()), Boolean(analysis?.words.length))
  useShortcut('vocabularyMarkKnown', () => void handleMarkSelectedKnown(), selectedTextWords.size > 0)
  useShortcut('vocabularyReviewSelected', () => {
    if (analysis) onImport(analysis.words.filter(item => selectedTextWords.has(item.word)).map(item => ({
      word: item.word,
      context: pasteContext.trim(),
      exampleSentence: item.exampleSentence,
      importOrigin: 'text-analysis' as const,
    })))
  }, selectedTextWords.size > 0)

  return (
    <div className="import-view">
      <header>
        <IconButton className="back-btn icon-back-btn" onClick={onBack} aria-label="Back" title="Back">
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
        <h1>{targetLanguages[targetLanguage].name} vocabulary</h1>
      </header>

      <div className="import-content">
        <p className="instructions">Paste {targetLanguages[targetLanguage].name} text to find unknown vocabulary, or import from a file or Anki.</p>

        <section className="text-analyzer" aria-labelledby="text-analyzer-title">
          <div className="text-analyzer-heading">
            <h2 id="text-analyzer-title">Find new words in text</h2>
            <span>Lyrics, articles, subtitles, messages</span>
          </div>
          <TextField
            className="text-analyzer-context"
            label="Context"
            value={pasteContext}
            onChange={event => {
              setPasteContext(event.target.value)
              window.localStorage.setItem(`mnemo-text-import-context:${targetLanguage}`, event.target.value)
            }}
            placeholder="Lyrics from 童話"
            fullWidth
            size="small"
          />
          <TextField
            aria-label={`${targetLanguages[targetLanguage].name} text to analyze`}
            className="text-analysis-input"
            value={pastedText}
            onChange={event => setPastedText(event.target.value)}
            placeholder={targetLanguage === 'ja' ? '日本語の文章を貼り付け…' : '貼上中文文字…'}
            aria-label="Chinese text to analyze"
            multiline
            minRows={7}
            fullWidth
          />
          <div className="text-analyzer-actions">
            <Button className="import-btn" variant="contained" onClick={handleAnalyzeText} disabled={analyzing || !pastedText.trim()}>
              {analyzing ? 'Analyzing…' : <>Analyze text <ShortcutHint id="vocabularyAnalyze" /></>}
            </Button>
            {analysis && <span>{analysis.words.length} shown · {analysis.alreadyKnown} already known</span>}
          </div>
          {analysisError && <p className="text-analyzer-error">{analysisError}</p>}
          {analysis && analysis.words.length === 0 && <p className="text-analyzer-empty">No new dictionary words found in this text.</p>}
          {analysis && analysis.words.length > 0 && (
            <div className="text-analysis-results">
              <div className="text-analysis-toolbar">
                <Button size="small" onClick={() => setSelectedTextWords(new Set(analysis.words.map(word => word.word)))}>Select all <ShortcutHint id="vocabularySelectAll" /></Button>
                <Button size="small" onClick={() => setSelectedTextWords(new Set())}>Clear <ShortcutHint id="vocabularyClear" /></Button>
              </div>
              <div className="text-analysis-list">
                {analysis.words.map(item => (
                  <label className="text-analysis-item" key={item.word}>
                    <Checkbox
                      size="small"
                      checked={selectedTextWords.has(item.word)}
                      onChange={() => toggleTextWord(item.word)}
                    />
                    <span className="text-analysis-word" lang="zh-Hant">{item.word}</span>
                    <span className="text-analysis-context" lang="zh-Hant">{item.context}</span>
                    <span className="text-analysis-count">×{item.occurrences}</span>
                  </label>
                ))}
              </div>
              <div className="text-analysis-final-actions">
                <Button
                  className="secondary-text-action"
                  variant="outlined"
                  disabled={selectedTextWords.size === 0}
                  onClick={() => void handleMarkSelectedKnown()}
                >
                  Mark {selectedTextWords.size} known <ShortcutHint id="vocabularyMarkKnown" />
                </Button>
                <Button
                  className="import-btn review-text-btn"
                  variant="contained"
                  disabled={selectedTextWords.size === 0}
                  onClick={() => onImport(analysis.words.filter(item => selectedTextWords.has(item.word)).map(item => ({
                    word: item.word,
                    context: pasteContext.trim(),
                    exampleSentence: item.exampleSentence,
                    importOrigin: 'text-analysis' as const,
                  })))}
                >
                  Review {selectedTextWords.size} selected <ShortcutHint id="vocabularyReviewSelected" />
                </Button>
              </div>
            </div>
          )}
        </section>

        <div className="import-divider"><span>Other import options</span></div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.txt"
          onChange={handleFileSelect}
          style={{ display: 'none' }}
        />

        <div className="import-source-actions" aria-label="Other vocabulary sources">
          <Button variant="outlined" onClick={() => fileInputRef.current?.click()} startIcon={<FileUp size={16} aria-hidden="true" />}>
            Import word file <ShortcutHint id="vocabularyFromFile" />
          </Button>
          <Button variant="outlined" onClick={onImportFromAnki} startIcon={<ListChecks size={16} aria-hidden="true" />}>
            Import from Anki <ShortcutHint id="vocabularyFromAnki" />
          </Button>
          <Button variant="outlined" onClick={onBuildVocabularyFromAnki} startIcon={<Database size={16} aria-hidden="true" />}>
            Build known vocabulary <ShortcutHint id="vocabularyBuildKnown" />
          </Button>
        </div>

        <div className="format-help">
          <h3>CSV format example:</h3>
          <pre>{targetLanguage === 'ja' ? '猫,pet story\n電車,commute\n勉強' : '便宜,from restaurant menu\n電腦,tech discussion\n學習'}</pre>
          
          <h3>Plain text example:</h3>
          <pre>{targetLanguage === 'ja' ? '猫\n電車\n勉強' : '便宜\n電腦\n學習'}</pre>
        </div>

        <input
          ref={knownWordsInputRef}
          type="file"
          accept=".json,application/json"
          onChange={async event => {
            const file = event.target.files?.[0]
            if (file) {
              await onImportKnownWords(file)
              await loadKnownWords()
            }
            event.target.value = ''
          }}
          style={{ display: 'none' }}
        />

        <Button
          className="backup-import-btn"
          onClick={() => knownWordsInputRef.current?.click()}
        >
          Import backup
        </Button>

        <section className="known-vocabulary">
          <div className="known-vocabulary-heading">
            <div>
              <h2>{targetLanguages[targetLanguage].name} known words</h2>
              <p>{knownWords.length.toLocaleString()} total · showing {visibleKnownWords.length.toLocaleString()} matching</p>
            </div>
            <TextField
              type="search"
              value={knownQuery}
              onChange={event => setKnownQuery(event.target.value)}
              placeholder="Search known words"
              aria-label="Search known words"
              size="small"
            />
          </div>
          <div className="known-vocabulary-list">
            <div className="known-vocabulary-columns" aria-hidden="true">
              <span>Word</span><span>Source</span><span>Anki</span><span>Added</span>
            </div>
            {pagedKnownWords.map(word => (
              <article className="known-vocabulary-item" key={word.word}>
                <span lang={targetLanguages[targetLanguage].htmlLang}>{word.word}</span>
                <span>{word.source}</span>
                <span data-status={ankiStatus(word).startsWith('Synced') ? 'synced' : 'local'}>{ankiStatus(word)}</span>
                <time dateTime={word.addedDate}>{new Date(word.addedDate).toLocaleDateString()}</time>
              </article>
            ))}
            {visibleKnownWords.length === 0 && <p className="known-vocabulary-empty">{knownQuery ? 'No matching known words.' : 'No known words yet.'}</p>}
          </div>
          {knownPageCount > 1 && (
            <Pagination
              className="known-vocabulary-pagination"
              count={knownPageCount}
              page={safeKnownPage}
              onChange={(_, page) => setKnownPage(page)}
              size="small"
              color="primary"
              aria-label="Known words pages"
            />
          )}
        </section>
      </div>
    </div>
  )
}

export type { ImportedWord }
