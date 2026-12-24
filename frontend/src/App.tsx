import { useState, useEffect, useRef } from 'react'
import { Database, Eye, ListChecks, Moon, RefreshCw, Settings, Sun, Upload } from 'lucide-react'
import { openMnemoDB, loadDictionary, search, isDictLoaded, filterKnownWords, importKnownWords, importMoeDictionary, importWiktionaryDictionary } from './db/dictionary'
import { clearReviewQueue, loadReviewQueue, saveReviewQueue } from './db/reviewQueue'
import { backfillCardFrequencyRanks, syncReadyCardsToAnki, type CardSyncProgress } from './db/cards'
import { getAnkiOptions } from './api/anki'
import type { DictEntry } from './db/dictionary'
import type { IDBPDatabase } from 'idb'
import { ImportView, type ImportedWord } from './components/ImportView'
import { ReviewView } from './components/ReviewView'
import { WordDetail } from './components/WordDetail'
import { AnkiImportView } from './components/AnkiImportView'
import { CardPreviewView } from './components/CardPreviewView'
import { AnkiVocabularyBuilder } from './components/AnkiVocabularyBuilder'
import { DictionaryImportView } from './components/DictionaryImportView'
import { GlyphPreview } from './components/GlyphPreview'
import './App.css'

type View = 'lookup' | 'import' | 'dictionary-import' | 'anki-import' | 'anki-vocabulary' | 'review' | 'card-preview' | 'glyph-preview'
type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'mnemo-theme'
const DECK_STORAGE_KEY = 'mnemo-anki-output-deck'

function getInitialTheme(): Theme {
  const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
  if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// Module-level state to handle React StrictMode double-mount
let dbInstance: IDBPDatabase<any> | null = null;
let initPromise: Promise<void> | null = null;

function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const [view, setView] = useState<View>('lookup')
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }, [theme])

  const nextTheme = theme === 'light' ? 'dark' : 'light'

  return (
    <>
      <div className="app-settings">
        <button
          className="app-settings-toggle"
          type="button"
          aria-label="Open settings"
          aria-expanded={settingsOpen}
          title="Settings"
          onClick={() => setSettingsOpen(open => !open)}
        >
          <Settings size={18} aria-hidden="true" />
        </button>
        {settingsOpen && (
          <div className="app-settings-popover">
            <p>Settings</p>
            <button type="button" onClick={() => setTheme(nextTheme)}>
              {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
              <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
            </button>
            <button type="button" onClick={() => {
              setView('glyph-preview')
              setSettingsOpen(false)
            }}>
              <Eye size={17} aria-hidden="true" />
              <span>Preview Glyph cards</span>
            </button>
          </div>
        )}
      </div>
      <AppContent view={view} setView={setView} />
    </>
  )
}

interface AppContentProps {
  view: View
  setView: (view: View) => void
}

function AppContent({ view, setView }: AppContentProps) {
  const [importedWords, setImportedWords] = useState<ImportedWord[]>([])
  const [reviewCurrentIndex, setReviewCurrentIndex] = useState(0)
  const [alreadyKnownImportCount, setAlreadyKnownImportCount] = useState(0)
  const [reviewReturnView, setReviewReturnView] = useState<'lookup' | 'anki-import'>('lookup')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<DictEntry[]>([])
  const [selectedEntry, setSelectedEntry] = useState<DictEntry | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadProgress, setLoadProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [entryCount, setEntryCount] = useState(0)
  const [readyCardCount, setReadyCardCount] = useState(0)
  const [syncingCards, setSyncingCards] = useState(false)
  const [syncProgress, setSyncProgress] = useState<CardSyncProgress[]>([])
  const [syncMessage, setSyncMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Initialize database on mount
  useEffect(() => {
    async function init() {
      // If already initializing, wait for it
      if (initPromise) {
        await initPromise;
        if (dbInstance) {
          const tx = dbInstance.transaction('entries', 'readonly');
          const count = await tx.store.count();
          setEntryCount(count);
          setLoading(false);
        }
        return;
      }
      
      // Start initialization
      initPromise = (async () => {
        try {
          dbInstance = await openMnemoDB()
          await backfillCardFrequencyRanks(dbInstance)

          const savedQueue = await loadReviewQueue(dbInstance)
          if (savedQueue && savedQueue.words.length > 0) {
            setImportedWords(savedQueue.words)
            setReviewCurrentIndex(savedQueue.currentIndex)
            setAlreadyKnownImportCount(savedQueue.alreadyKnownCount ?? 0)
          }
          
          const loaded = await isDictLoaded(dbInstance)
          
          if (!loaded) {
            await loadDictionary(dbInstance, '/cedict.json', (current, total) => {
              setLoadProgress(Math.round((current / total) * 100))
            })
          }
          
          const tx = dbInstance.transaction('entries', 'readonly')
          const count = await tx.store.count()
          setEntryCount(count)
          
          // Count cards
          const cards = await dbInstance.getAll('cards')
          setReadyCardCount(cards.filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) !== 'synced').length)
          
          setLoading(false)
          inputRef.current?.focus()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load dictionary')
          setLoading(false)
        }
      })();
      
      await initPromise;
    }
    
    init()
  }, [])

  // Search when query changes
  useEffect(() => {
    async function doSearch() {
      if (!dbInstance || !query.trim()) {
        setResults([])
        return
      }
      
      const found = await search(dbInstance, query.trim())
      setResults(found)
    }
    
    doSearch()
  }, [query])

  // Loading screen
  if (loading) {
    return (
      <div className="loading-screen">
        <h1>mnemo</h1>
        <p>Loading dictionary...</p>
        {loadProgress > 0 && (
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${loadProgress}%` }} />
          </div>
        )}
        <p className="progress-text">{loadProgress}%</p>
      </div>
    )
  }

  // Error screen
  if (error) {
    return (
      <div className="error-screen">
        <h1>Error</h1>
        <p>{error}</p>
        <button onClick={() => window.location.reload()}>Retry</button>
      </div>
    )
  }

  // Import view
  if (view === 'import' && dbInstance) {
    return (
      <ImportView
        db={dbInstance}
        onImportKnownWords={async (file) => {
          if (!dbInstance) return

          try {
            const payload = JSON.parse(await file.text())
            const words = Array.isArray(payload) ? payload : payload.words
            if (!Array.isArray(words)) throw new Error('JSON does not contain a words array')

            const added = await importKnownWords(dbInstance, words)
            window.alert(`Imported ${added} new known words from Anki.`)
          } catch (err) {
            window.alert(err instanceof Error ? err.message : 'Could not import known words.')
          }
        }}
        onImportFromAnki={() => setView('anki-import')}
        onBuildVocabularyFromAnki={() => setView('anki-vocabulary')}
        onImport={async (words) => {
          if (!dbInstance) return

          const unknownWords = await filterKnownWords(dbInstance, words)

          if (unknownWords.length === 0) {
            window.alert('All imported words are already in your vocabulary.')
            return
          }

          await saveReviewQueue(dbInstance, { words: unknownWords, currentIndex: 0, alreadyKnownCount: words.length - unknownWords.length })
          setImportedWords(unknownWords)
          setReviewCurrentIndex(0)
          setAlreadyKnownImportCount(words.length - unknownWords.length)
          setReviewReturnView('lookup')
          setView('review')
        }}
        onBack={() => setView('lookup')}
      />
    )
  }

  if (view === 'dictionary-import' && dbInstance) {
    return (
      <DictionaryImportView
        onBack={() => setView('lookup')}
        onImportDictionary={async file => {
          if (!dbInstance) throw new Error('Dictionary database is not available.')
          const count = await importMoeDictionary(dbInstance, JSON.parse(await file.text()))
          setEntryCount(await dbInstance.count('entries'))
          return count
        }}
        onImportWiktionaryDictionary={async file => {
          if (!dbInstance) throw new Error('Dictionary database is not available.')
          const count = await importWiktionaryDictionary(dbInstance, JSON.parse(await file.text()))
          setEntryCount(await dbInstance.count('entries'))
          return count
        }}
      />
    )
  }

  if (view === 'anki-import' && dbInstance) {
    const activeDb = dbInstance

    return (
      <AnkiImportView
        db={activeDb}
        onBack={() => setView('import')}
        onLearnedWords={async words => {
          const added = await importKnownWords(
            activeDb,
            words.map(word => ({
              word: word.word,
              simplified: word.word,
              traditional: word.word,
              source: 'anki',
            })),
          )
          setView('anki-import')
          return added
        }}
        onSuspendedWords={async words => {
          const unknownWords = await filterKnownWords(activeDb, words)
          if (unknownWords.length === 0) {
            window.alert('All selected suspended words are already in your vocabulary.')
            return
          }
          await saveReviewQueue(activeDb, { words: unknownWords, currentIndex: 0, alreadyKnownCount: words.length - unknownWords.length })
          setImportedWords(unknownWords)
          setReviewCurrentIndex(0)
          setAlreadyKnownImportCount(words.length - unknownWords.length)
          setReviewReturnView('anki-import')
          setView('review')
        }}
      />
    )
  }

  // Review view
  if (view === 'review' && dbInstance) {
    return (
      <ReviewView
        words={importedWords}
        db={dbInstance}
        alreadyKnownCount={alreadyKnownImportCount}
        initialIndex={reviewCurrentIndex}
        onExit={() => {
          void refreshCardSummary()
          setView(reviewReturnView)
        }}
        onDone={() => {
          if (dbInstance) void clearReviewQueue(dbInstance)
          setImportedWords([])
          setReviewCurrentIndex(0)
          void refreshCardSummary()
          setView(reviewReturnView)
        }}
      />
    )
  }

  if (view === 'anki-vocabulary' && dbInstance) {
    return <AnkiVocabularyBuilder db={dbInstance} onBack={() => setView('import')} />
  }

  if (view === 'card-preview' && dbInstance) {
    return <CardPreviewView db={dbInstance} onBack={() => setView('lookup')} />
  }

  if (view === 'glyph-preview') {
    return <GlyphPreview onBack={() => setView('lookup')} />
  }

  async function refreshCardSummary() {
    if (!dbInstance) return
    const cards = await dbInstance.getAll('cards')
    setReadyCardCount(cards.filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) !== 'synced').length)
  }

  async function handleHomepageSync() {
    if (!dbInstance || syncingCards || readyCardCount === 0) return
    setSyncingCards(true)
    setSyncMessage(null)
    setSyncProgress([])
    try {
      const options = await getAnkiOptions()
      const savedDeck = window.localStorage.getItem(DECK_STORAGE_KEY)
      const deck = savedDeck && options.decks.includes(savedDeck)
        ? savedDeck
        : options.decks.includes('TEST')
          ? 'TEST'
          : options.decks[0]
      if (!deck) throw new Error('No Anki decks are available.')
      window.localStorage.setItem(DECK_STORAGE_KEY, deck)
      const result = await syncReadyCardsToAnki(dbInstance, deck, progress => {
        setSyncProgress(previous => {
          const next = previous.filter(item => item.id !== progress.id)
          return [...next, progress].sort((first, second) => first.index - second.index)
        })
      })
      await refreshCardSummary()
      if (result.attempted === 0) {
        setSyncMessage({ kind: 'error', text: 'There are no unsynced local drafts. Open Card Preview or save a card first.' })
      } else if (result.failed > 0) {
        setSyncMessage({ kind: 'error', text: `${result.succeeded} synced to ${deck}; ${result.failed} failed. ${result.errors.join(' | ')}` })
      } else {
        setSyncMessage({ kind: 'success', text: `${result.succeeded} card${result.succeeded === 1 ? '' : 's'} synced to ${deck}.` })
      }
    } catch (syncError) {
      setSyncMessage({ kind: 'error', text: syncError instanceof Error ? syncError.message : 'Could not sync cards to Anki.' })
    } finally {
      setSyncingCards(false)
    }
  }

  // Lookup view (default)
  return (
    <div className={`app ${results.length > 0 ? 'has-results' : 'is-empty'}`}>
      <header>
        <h1>mnemo</h1>
        {readyCardCount > 0 && (
          <div className="card-sync-status-link">
            <button type="button" className="card-sync-preview-link" onClick={() => setView('card-preview')}>
              {readyCardCount} card{readyCardCount === 1 ? '' : 's'} ready to sync
            </button>
            <button type="button" className="card-sync-icon-btn" onClick={() => void handleHomepageSync()} disabled={syncingCards} aria-label={`Sync ${readyCardCount} card${readyCardCount === 1 ? '' : 's'} to Anki`} title="Sync cards to Anki">
              <RefreshCw className={syncingCards ? 'sync-spinner' : undefined} size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {syncProgress.find(item => item.state === 'syncing') && (
          <div className="home-sync-progress-current" role="status" aria-live="polite">
            {(() => {
              const current = syncProgress.find(item => item.state === 'syncing')
              return current ? (
                <>
                  <span lang="zh-Hant">{current.word}</span>
                  <span>Syncing {current.index}/{current.total}…</span>
                </>
              ) : null
            })()}
          </div>
        )}
        {syncProgress.some(item => item.state !== 'syncing') && (
          <details className="home-sync-history">
            <summary>Sync history ({syncProgress.filter(item => item.state !== 'syncing').length})</summary>
            <div>
              {syncProgress.filter(item => item.state !== 'syncing').map(item => (
                <div className={`home-sync-progress-item is-${item.state}`} key={item.id}>
                  <span lang="zh-Hant">{item.word}</span>
                  <span>{item.state}</span>
                  {item.message && <small>{item.message}</small>}
                </div>
              ))}
            </div>
          </details>
        )}
        {syncMessage && <p className={`home-sync-message is-${syncMessage.kind}`} role={syncMessage.kind === 'error' ? 'alert' : 'status'}>{syncMessage.text}</p>}
      </header>
      
      <div className="search-container">
        <input
          ref={inputRef}
          type="text"
          className="search-input"
          placeholder="輸入中文..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <p className="entry-count">{entryCount.toLocaleString()} dictionary entries</p>
      </div>

      <nav className="home-path-actions" aria-label="Mnemo workflows">
        <button type="button" onClick={() => setView('import')}>
          <Upload size={17} aria-hidden="true" />
          Vocabulary
        </button>
        <button type="button" onClick={() => setView('dictionary-import')}>
          <Database size={17} aria-hidden="true" />
          Import dictionaries
        </button>
        {importedWords.length > 0 && (
          <button type="button" onClick={() => setView('review')}>
            <ListChecks size={17} aria-hidden="true" />
            Resume review queue ({importedWords.length})
          </button>
        )}
      </nav>

      <div className="results">
        {results.length === 0 && query && (
          <p className="no-results">No results for "{query}"</p>
        )}
        
        {results.map((entry, i) => (
          <article
            key={`${entry.t}-${entry.p}-${i}`}
            className="result-card clickable"
            role="button"
            tabIndex={0}
            aria-label={`Open details for ${entry.t}: ${entry.d[0] ?? ''}`}
            onClick={() => setSelectedEntry(entry)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                setSelectedEntry(entry)
              }
            }}
          >
            <div className="characters">
              <span className="traditional">{entry.t}</span>
              {entry.t !== entry.s && (
                <span className="simplified">({entry.s})</span>
              )}
            </div>
            <div className="pinyin">{entry.p}</div>
            <ul className="definitions">
              {entry.d.map((def, j) => (
                <li key={j} lang={entry.definitionLanguage === 'zh' ? 'zh-Hant' : undefined}>{def}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {/* Word detail modal */}
      {selectedEntry && dbInstance && (
        <WordDetail
          entry={selectedEntry}
          db={dbInstance}
          onClose={() => setSelectedEntry(null)}
          onCardAdded={refreshCardSummary}
        />
      )}
    </div>
  )
}

export default App
