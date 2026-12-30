import { lazy, Suspense, useState, useEffect, useMemo, useRef } from 'react'
import { ThemeProvider } from '@mui/material/styles'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, TextField } from '@mui/material'
import { Database, Eye, Keyboard, ListChecks, Moon, RefreshCw, Settings, Sun, Upload } from 'lucide-react'
import { openMnemoDB, loadDictionary, search, isDictLoaded, filterKnownWords, importKnownWords, importMoeDictionary, importWiktionaryDictionary } from './db/dictionary'
import { clearReviewQueue, loadReviewQueue, mergeReviewQueue, pruneSyncedReviewQueue } from './db/reviewQueue'
import { backfillCardFrequencyRanks, syncReadyCardsToAnki, type CardSyncProgress } from './db/cards'
import { getAnkiOptions } from './api/anki'
import type { DictEntry } from './db/dictionary'
import type { IDBPDatabase } from 'idb'
import type { ImportedWord } from './components/ImportView'
import { createMnemoTheme } from './theme'
import { ShortcutHint, ShortcutProvider, shortcutDisplay, shortcutLabels, shortcutDefaults, type ShortcutId, useShortcuts, useShortcut } from './shortcuts'
import './App.css'

type View = 'lookup' | 'import' | 'dictionary-import' | 'anki-import' | 'anki-vocabulary' | 'review' | 'card-preview' | 'glyph-preview'
type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'mnemo-theme'
const DECK_STORAGE_KEY = 'mnemo-anki-output-deck'

const ImportView = lazy(() => import('./components/ImportView').then(module => ({ default: module.ImportView })))
const ReviewView = lazy(() => import('./components/ReviewView').then(module => ({ default: module.ReviewView })))
const WordDetail = lazy(() => import('./components/WordDetail').then(module => ({ default: module.WordDetail })))
const AnkiImportView = lazy(() => import('./components/AnkiImportView').then(module => ({ default: module.AnkiImportView })))
const CardPreviewView = lazy(() => import('./components/CardPreviewView').then(module => ({ default: module.CardPreviewView })))
const AnkiVocabularyBuilder = lazy(() => import('./components/AnkiVocabularyBuilder').then(module => ({ default: module.AnkiVocabularyBuilder })))
const DictionaryImportView = lazy(() => import('./components/DictionaryImportView').then(module => ({ default: module.DictionaryImportView })))
const GlyphPreview = lazy(() => import('./components/GlyphPreview').then(module => ({ default: module.GlyphPreview })))

function getInitialTheme(): Theme {
  const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
  if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// Module-level state to handle React StrictMode double-mount
let dbInstance: IDBPDatabase<any> | null = null;
let initPromise: Promise<void> | null = null;

function ShortcutSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { shortcuts, setShortcut, resetShortcuts } = useShortcuts()
  const ids = Object.keys(shortcutDefaults) as ShortcutId[]
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="shortcut-settings-title">
      <DialogTitle id="shortcut-settings-title">Keyboard shortcuts</DialogTitle>
      <DialogContent className="shortcut-settings-list">
        <p>Shortcuts work only in the active view and never while you are typing in a field.</p>
        {ids.map(id => (
          <div className="shortcut-setting-row" key={id}>
            <label htmlFor={`shortcut-${id}`}>{shortcutLabels[id]}</label>
            <TextField
              id={`shortcut-${id}`}
              value={shortcutDisplay(shortcuts[id])}
              size="small"
              slotProps={{ htmlInput: { maxLength: 6, 'aria-label': `${shortcutLabels[id]} shortcut` } }}
              onChange={event => setShortcut(id, event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Tab' || event.key === 'Shift') return
                event.preventDefault()
                setShortcut(id, event.key)
              }}
            />
          </div>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={resetShortcuts}>Reset defaults</Button>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  )
}

function AppShell() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const [view, setView] = useState<View>('lookup')
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null)
  const [shortcutSettingsOpen, setShortcutSettingsOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }, [theme])

  const nextTheme = theme === 'light' ? 'dark' : 'light'
  const muiTheme = useMemo(() => createMnemoTheme(theme), [theme])

  return (
    <ThemeProvider theme={muiTheme}>
      <div className="app-settings">
        <IconButton
          className="app-settings-toggle"
          aria-label="Open settings"
          aria-expanded={Boolean(settingsAnchor)}
          title="Settings"
          onClick={event => setSettingsAnchor(event.currentTarget)}
        >
          <Settings size={18} aria-hidden="true" />
        </IconButton>
        <Menu anchorEl={settingsAnchor} open={Boolean(settingsAnchor)} onClose={() => setSettingsAnchor(null)}>
          <MenuItem onClick={() => { setTheme(nextTheme); setSettingsAnchor(null) }}>
            <ListItemIcon>{theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}</ListItemIcon>
            <ListItemText>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</ListItemText>
          </MenuItem>
          <MenuItem onClick={() => { setShortcutSettingsOpen(true); setSettingsAnchor(null) }}>
            <ListItemIcon><Keyboard size={17} aria-hidden="true" /></ListItemIcon>
            <ListItemText>Keyboard shortcuts</ListItemText>
          </MenuItem>
          <MenuItem onClick={() => {
            setView('glyph-preview')
            setSettingsAnchor(null)
          }}>
            <ListItemIcon><Eye size={17} aria-hidden="true" /></ListItemIcon>
            <ListItemText>Preview Glyph cards</ListItemText>
          </MenuItem>
        </Menu>
        <ShortcutSettingsDialog open={shortcutSettingsOpen} onClose={() => setShortcutSettingsOpen(false)} />
      </div>
      <Suspense fallback={<div className="loading-screen"><h1>mnemo</h1><p>Loading view…</p></div>}>
        <AppContent view={view} setView={setView} />
      </Suspense>
    </ThemeProvider>
  )
}

function App() {
  return <ShortcutProvider><AppShell /></ShortcutProvider>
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
  const [savedCardCount, setSavedCardCount] = useState(0)
  const [syncedCardCount, setSyncedCardCount] = useState(0)
  const [syncingCards, setSyncingCards] = useState(false)
  const [syncProgress, setSyncProgress] = useState<CardSyncProgress[]>([])
  const [syncMessage, setSyncMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [openingFallback, setOpeningFallback] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useShortcut('homeVocabulary', () => setView('import'), view === 'lookup')
  useShortcut('homeDictionaryImport', () => setView('dictionary-import'), view === 'lookup')
  useShortcut('homeResume', () => setView('review'), view === 'lookup' && importedWords.length > 0)
  useShortcut('homeCardPreview', () => setView('card-preview'), view === 'lookup' && savedCardCount > 0)
  useShortcut('homeSync', () => void handleHomepageSync(), view === 'lookup' && readyCardCount > 0 && !syncingCards)
  useShortcut('homeFallback', () => void openFallbackEntry(), view === 'lookup' && results.length === 0 && Boolean(query.trim()))

  const openFallbackEntry = async () => {
    const word = query.trim()
    if (!word || openingFallback) return
    setOpeningFallback(true)
    try {
      const OpenCC = await import('opencc-js/t2cn')
      const simplified = OpenCC.Converter({ from: 'tw', to: 'cn' })(word)
      setSelectedEntry({
        t: word,
        s: simplified || word,
        p: '',
        d: [],
        definitionLanguage: 'en',
        source: 'AI fallback',
      })
    } finally {
      setOpeningFallback(false)
    }
  }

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

          await pruneSyncedReviewQueue(dbInstance)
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
          const synced = cards.filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) === 'synced').length
          setSavedCardCount(cards.length)
          setSyncedCardCount(synced)
          setReadyCardCount(cards.length - synced)
          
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
        <Button variant="contained" onClick={() => window.location.reload()}>Retry</Button>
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

          const queue = await mergeReviewQueue(dbInstance, unknownWords, words.length - unknownWords.length)
          setImportedWords(queue.words)
          setReviewCurrentIndex(queue.currentIndex)
          setAlreadyKnownImportCount(queue.alreadyKnownCount ?? 0)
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
          const queue = await mergeReviewQueue(activeDb, unknownWords.map(word => ({ ...word, importOrigin: 'anki' as const })), words.length - unknownWords.length)
          setImportedWords(queue.words)
          setReviewCurrentIndex(queue.currentIndex)
          setAlreadyKnownImportCount(queue.alreadyKnownCount ?? 0)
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
    return <CardPreviewView
      db={dbInstance}
      syncProgress={syncProgress}
      syncMessage={syncMessage}
      onBack={() => {
        void refreshCardSummary()
        setView('lookup')
      }}
    />
  }

  if (view === 'glyph-preview') {
    return <GlyphPreview onBack={() => setView('lookup')} />
  }

  async function refreshCardSummary() {
    if (!dbInstance) return
    const cards = await dbInstance.getAll('cards')
    const queue = await pruneSyncedReviewQueue(dbInstance)
    setImportedWords(queue?.words ?? [])
    setReviewCurrentIndex(queue?.currentIndex ?? 0)
    setAlreadyKnownImportCount(queue?.alreadyKnownCount ?? 0)
    const synced = cards.filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) === 'synced').length
    setSavedCardCount(cards.length)
    setSyncedCardCount(synced)
    setReadyCardCount(cards.length - synced)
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
        {savedCardCount > 0 && (
          <div className="card-sync-status-link">
            <Button className="card-sync-preview-link" size="small" onClick={() => setView('card-preview')}>
              {readyCardCount > 0
                ? <>{readyCardCount} ready · {syncedCardCount} synced <ShortcutHint id="homeCardPreview" /></>
                : <>{syncedCardCount} card{syncedCardCount === 1 ? '' : 's'} synced <ShortcutHint id="homeCardPreview" /></>}
            </Button>
            {readyCardCount > 0 && (
              <Button
                className="card-sync-action-btn"
                size="small"
                variant="contained"
                onClick={() => void handleHomepageSync()}
                disabled={syncingCards}
                startIcon={<RefreshCw className={syncingCards ? 'sync-spinner' : undefined} size={15} aria-hidden="true" />}
              >
                {syncingCards ? 'Syncing…' : <>Sync {readyCardCount} to Anki <ShortcutHint id="homeSync" /></>}
              </Button>
            )}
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
        {syncMessage && <p className={`home-sync-message is-${syncMessage.kind}`} role={syncMessage.kind === 'error' ? 'alert' : 'status'}>{syncMessage.text}</p>}
        {!syncingCards && syncProgress.length > 0 && (
          <details className="home-sync-history">
            <summary>Sync results · {syncProgress.length}</summary>
            <div>
              {syncProgress.map(item => (
                <div className={`home-sync-progress-item is-${item.state}`} key={item.id}>
                  <span lang="zh-Hant">{item.word}</span>
                  <span>{item.state}{item.operation ? ` · ${item.operation}` : ''}</span>
                  {item.message && <small>{item.message}</small>}
                </div>
              ))}
            </div>
          </details>
        )}
      </header>
      
      <div className="search-container">
        <TextField
          inputRef={inputRef}
          className="search-input"
          placeholder="輸入中文..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          fullWidth
          slotProps={{
            htmlInput: {
              autoComplete: 'off',
              autoCorrect: 'off',
              autoCapitalize: 'off',
              spellCheck: false,
            },
          }}
        />
        <p className="entry-count">{entryCount.toLocaleString()} dictionary entries</p>
      </div>

      <nav className="home-path-actions" aria-label="Mnemo workflows">
        <Button variant="outlined" onClick={() => setView('import')} startIcon={<Upload size={17} aria-hidden="true" />}>
          Vocabulary <ShortcutHint id="homeVocabulary" />
        </Button>
        <Button variant="outlined" onClick={() => setView('dictionary-import')} startIcon={<Database size={17} aria-hidden="true" />}>
          Import dictionaries <ShortcutHint id="homeDictionaryImport" />
        </Button>
        {importedWords.length > 0 && (
          <Button variant="outlined" onClick={() => setView('review')} startIcon={<ListChecks size={17} aria-hidden="true" />}>
            Resume review queue ({importedWords.length}) <ShortcutHint id="homeResume" />
          </Button>
        )}
      </nav>

      <div className="results">
        {results.length === 0 && query && (
          <div className="no-results-fallback">
            <p className="no-results">No dictionary result for "{query}"</p>
            <Button variant="outlined" onClick={() => void openFallbackEntry()} disabled={openingFallback}>
              {openingFallback ? 'Opening…' : <>Look up {query} with AI <ShortcutHint id="homeFallback" /></>}
            </Button>
          </div>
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
