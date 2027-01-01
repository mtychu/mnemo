import { lazy, Suspense, useState, useEffect, useMemo, useRef } from 'react'
import { ThemeProvider } from '@mui/material/styles'
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, LinearProgress, ListItemIcon, ListItemText, Menu, MenuItem, TextField } from '@mui/material'
import { ArrowRight, Database, Eye, Keyboard, Languages, ListChecks, MessageSquare, Moon, RefreshCw, Search, Settings, Sun, Upload } from 'lucide-react'
import { openMnemoDB, loadDictionary, search, isDictLoaded, countDictionaryEntries, filterKnownWords, importKnownWords, importMoeDictionary, importWiktionaryDictionary } from './db/dictionary'
import { clearReviewQueue, loadReviewQueue, mergeReviewQueue, pruneSyncedReviewQueue } from './db/reviewQueue'
import { backfillCardFrequencyRanks, syncReadyCardsToAnki, type CardSyncProgress } from './db/cards'
import { getAnkiOptions } from './api/anki'
import { getEnrichment } from './api/enrichment'
import { getChinesePronunciation } from './api/pronunciation'
import type { DictEntry } from './db/dictionary'
import type { IDBPDatabase } from 'idb'
import type { ImportedWord } from './components/ImportView'
import { readSourceLanguage, readTargetLanguage, sourceLanguageCodes, sourceLanguageNames, targetLanguageCodes, targetLanguages, type SourceLanguage, type TargetLanguage } from './languages'
import { createMnemoTheme } from './theme'
import { ShortcutHint, ShortcutProvider, shortcutDisplay, shortcutLabels, shortcutDefaults, type ShortcutId, useShortcuts, useShortcut } from './shortcuts'
import './App.css'

type View = 'lookup' | 'word' | 'output' | 'import' | 'dictionary-import' | 'anki-import' | 'anki-vocabulary' | 'review' | 'card-preview' | 'glyph-preview'
type Theme = 'light' | 'dark'
type NavigatePayload = { entry?: DictEntry; prompt?: string }
type Navigate = (view: View, payload?: NavigatePayload) => void

const viewPaths: Record<View, string> = {
  lookup: '/',
  word: '/word',
  output: '/output',
  import: '/vocabulary',
  'dictionary-import': '/dictionaries/import',
  'anki-import': '/anki/import',
  'anki-vocabulary': '/anki/vocabulary',
  review: '/review',
  'card-preview': '/cards',
  'glyph-preview': '/glyph-preview',
}

function viewFromLocation(): View {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/word' || path.startsWith('/word/')) return 'word'
  return (Object.entries(viewPaths).find(([, route]) => route === path)?.[0] as View | undefined) ?? 'lookup'
}

function routeForView(view: View, payload?: NavigatePayload): string {
  if (view === 'word' && payload?.entry) return `${viewPaths.word}/${encodeURIComponent(payload.entry.t)}`
  if (view === 'output' && payload?.prompt) return `${viewPaths.output}?prompt=${encodeURIComponent(payload.prompt)}`
  return viewPaths[view]
}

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
const OutputBuilder = lazy(() => import('./components/OutputBuilder').then(module => ({ default: module.OutputBuilder })))

function getInitialTheme(): Theme {
  const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
  if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// Module-level state to handle React StrictMode double-mount
let dbInstance: IDBPDatabase<any> | null = null;
let initPromise: Promise<void> | null = null;
const dictionaryInitPromises = new Map<TargetLanguage, Promise<void>>();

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
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>(readTargetLanguage)
  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguage>(readSourceLanguage)
  const [view, setViewState] = useState<View>(viewFromLocation)
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null)
  const [shortcutSettingsOpen, setShortcutSettingsOpen] = useState(false)

  const setView: Navigate = (nextView, payload) => {
    window.history.pushState({ mnemo: true, previousView: view, payload }, '', routeForView(nextView, payload))
    setViewState(nextView)
  }

  const goBack = () => {
    if (window.history.state?.mnemo && window.history.state?.previousView) {
      window.history.back()
      return
    }
    window.history.replaceState({ mnemo: true }, '', viewPaths.lookup)
    setViewState('lookup')
  }

  useEffect(() => {
    window.history.replaceState({ ...window.history.state, mnemo: true }, '', window.location.href)
    const handlePopState = () => setViewState(viewFromLocation())
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }, [theme])

  const nextTheme = theme === 'light' ? 'dark' : 'light'
  const nextSourceLanguage = sourceLanguageCodes[(sourceLanguageCodes.indexOf(sourceLanguage) + 1) % sourceLanguageCodes.length]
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
          <MenuItem onClick={() => {
            setSourceLanguage(nextSourceLanguage)
            window.localStorage.setItem('mnemo-source-language', nextSourceLanguage)
            setSettingsAnchor(null)
          }}>
            <ListItemIcon><Languages size={17} aria-hidden="true" /></ListItemIcon>
            <ListItemText primary={`Native: ${sourceLanguageNames[sourceLanguage]}`} secondary={`Switch to ${sourceLanguageNames[nextSourceLanguage]}`} />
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
        <AppContent
          view={view}
          setView={setView}
          goBack={goBack}
          targetLanguage={targetLanguage}
          sourceLanguage={sourceLanguage}
          onTargetLanguageChange={language => {
            setTargetLanguage(language)
            window.localStorage.setItem('mnemo-target-language', language)
            setView('lookup')
          }}
        />
      </Suspense>
    </ThemeProvider>
  )
}

function App() {
  return <ShortcutProvider><AppShell /></ShortcutProvider>
}

interface AppContentProps {
  view: View
  setView: Navigate
  goBack: () => void
  targetLanguage: TargetLanguage
  sourceLanguage: SourceLanguage
  onTargetLanguageChange: (language: TargetLanguage) => void
}

function AppContent({ view, setView, goBack, targetLanguage, sourceLanguage, onTargetLanguageChange }: AppContentProps) {
  const [importedWords, setImportedWords] = useState<ImportedWord[]>([])
  const [reviewCurrentIndex, setReviewCurrentIndex] = useState(0)
  const [alreadyKnownImportCount, setAlreadyKnownImportCount] = useState(0)
  const [query, setQuery] = useState('')
  const [homeMode, setHomeMode] = useState<'lookup' | 'output'>('lookup')
  const [modeDirection, setModeDirection] = useState<'up' | 'down'>('down')
  const [languageDirection, setLanguageDirection] = useState<'left' | 'right'>('right')
  const [motionAxis, setMotionAxis] = useState<'language' | 'mode'>('mode')
  const [transitionPhase, setTransitionPhase] = useState<'idle' | 'exit' | 'enter'>('idle')
  const [pendingLanguage, setPendingLanguage] = useState<TargetLanguage | null>(null)
  const [pendingMode, setPendingMode] = useState<'lookup' | 'output' | null>(null)
  const [results, setResults] = useState<DictEntry[]>([])
  const [reverseLookupLoading, setReverseLookupLoading] = useState(false)
  const [reverseLookupError, setReverseLookupError] = useState<string | null>(null)
  const [selectedEntry, setSelectedEntry] = useState<DictEntry | null>(() => window.history.state?.payload?.entry ?? null)
  const [loading, setLoading] = useState(true)
  const [switchingLanguage, setSwitchingLanguage] = useState(false)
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
  const nextTargetLanguage = targetLanguageCodes[(targetLanguageCodes.indexOf(targetLanguage) + 1) % targetLanguageCodes.length]

  const switchHomeMode = () => {
    if (transitionPhase !== 'idle') return
    const nextMode = homeMode === 'lookup' ? 'output' : 'lookup'
    setMotionAxis('mode')
    setModeDirection(nextMode === 'output' ? 'up' : 'down')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setHomeMode(nextMode)
      setSelectedEntry(null)
      setResults([])
      inputRef.current?.focus()
      return
    }
    setPendingMode(nextMode)
    setTransitionPhase('exit')
  }

  const switchTargetLanguage = (language: TargetLanguage) => {
    if (transitionPhase !== 'idle') return
    setMotionAxis('language')
    setLanguageDirection(language === 'ja' ? 'left' : 'right')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSwitchingLanguage(true)
      setResults([])
      onTargetLanguageChange(language)
      return
    }
    setPendingLanguage(language)
    setTransitionPhase('exit')
  }

  const completeTransition = () => {
    if (transitionPhase === 'exit') {
      if (pendingLanguage) {
        setSwitchingLanguage(true)
        setResults([])
        onTargetLanguageChange(pendingLanguage)
      }
      if (pendingMode) {
        setHomeMode(pendingMode)
        setSelectedEntry(null)
        setResults([])
      }
      setTransitionPhase('enter')
      return
    }
    if (transitionPhase === 'enter') {
      setTransitionPhase('idle')
      setPendingLanguage(null)
      setPendingMode(null)
      inputRef.current?.focus()
    }
  }

  useShortcut('homeVocabulary', () => setView('import'), view === 'lookup')
  useShortcut('homeOutput', switchHomeMode, view === 'lookup')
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
      let alternate = word
      if (targetLanguage === 'zh') {
        const OpenCC = await import('opencc-js/t2cn')
        alternate = OpenCC.Converter({ from: 'tw', to: 'cn' })(word) || word
      }
      const entry: DictEntry = {
        t: word,
        s: alternate,
        p: '',
        d: [],
        definitionLanguage: sourceLanguage,
        targetLanguage,
        source: 'AI fallback',
      }
      setSelectedEntry(entry)
      setView('word', { entry })
    } finally {
      setOpeningFallback(false)
    }
  }

  // Initialize the selected study dictionary.
  useEffect(() => {
    let active = true
    async function init() {
      setLoadProgress(0)
      setError(null)
      try {
        if (!initPromise) initPromise = openMnemoDB().then(db => { dbInstance = db; return undefined })
        await initPromise
        if (!dbInstance) throw new Error('Dictionary database is not available.')
        const needsInitialImport = !await isDictLoaded(dbInstance, targetLanguage)
        setLoading(needsInitialImport)
        setSwitchingLanguage(!needsInitialImport)
        await backfillCardFrequencyRanks(dbInstance)

        await pruneSyncedReviewQueue(dbInstance, targetLanguage)
        const savedQueue = await loadReviewQueue(dbInstance, targetLanguage)
        if (savedQueue && savedQueue.words.length > 0) {
          setImportedWords(savedQueue.words)
          setReviewCurrentIndex(savedQueue.currentIndex)
          setAlreadyKnownImportCount(savedQueue.alreadyKnownCount ?? 0)
        } else {
          setImportedWords([])
          setReviewCurrentIndex(0)
          setAlreadyKnownImportCount(0)
        }

        const profile = targetLanguages[targetLanguage]
        if (!await isDictLoaded(dbInstance, targetLanguage)) {
          let dictionaryInit = dictionaryInitPromises.get(targetLanguage)
          if (!dictionaryInit) {
            dictionaryInit = loadDictionary(dbInstance, profile.dictionaryUrl, targetLanguage, (current, total) => {
              if (active) setLoadProgress(Math.round((current / total) * 100))
            }).finally(() => dictionaryInitPromises.delete(targetLanguage))
            dictionaryInitPromises.set(targetLanguage, dictionaryInit)
          }
          await dictionaryInit
        }
        if (!active) return
        const cachedEntryCount = await dbInstance.get('meta', `dictEntryCount:${targetLanguage}`) as string | number | undefined
        if (Number.isFinite(Number(cachedEntryCount))) {
          setEntryCount(Number(cachedEntryCount))
        } else {
          const counted = await countDictionaryEntries(dbInstance, targetLanguage)
          await dbInstance.put('meta', String(counted), `dictEntryCount:${targetLanguage}`)
          setEntryCount(counted)
        }

        const cards = await dbInstance.getAll('cards')
        const selectedCards = cards.filter(card => card.language === targetLanguage)
        const synced = selectedCards.filter(card => (card.syncState ?? (card.anki ? 'synced' : 'ready')) === 'synced').length
        setSavedCardCount(selectedCards.length)
        setSyncedCardCount(synced)
        setReadyCardCount(selectedCards.length - synced)
        setSelectedEntry(null)
        setResults([])
        setLoading(false)
        setSwitchingLanguage(false)
        inputRef.current?.focus()
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load dictionary')
          setLoading(false)
          setSwitchingLanguage(false)
        }
      }
    }
    void init()
    return () => { active = false }
  }, [targetLanguage])

  useEffect(() => {
    if (view !== 'word') return
    const entry = window.history.state?.payload?.entry as DictEntry | undefined
    if (entry) setSelectedEntry(entry)
  }, [view])

  useEffect(() => {
    if (view !== 'word' || selectedEntry || loading || !dbInstance) return
    const routeWord = decodeURIComponent(window.location.pathname.split('/').filter(Boolean).at(-1) ?? '')
    if (!routeWord) return
    let active = true
    void search(dbInstance, routeWord, 20, targetLanguage).then(matches => {
      if (!active) return
      setSelectedEntry(matches.find(entry => entry.t === routeWord || entry.s === routeWord) ?? matches[0] ?? null)
    }).catch(() => undefined)
    return () => { active = false }
  }, [view, selectedEntry, loading, targetLanguage])

  // Search when query changes
  useEffect(() => {
    let active = true
    let timeout: number | undefined
    async function doSearch() {
      if (!dbInstance || !query.trim() || homeMode === 'output') {
        setResults([])
        setReverseLookupError(null)
        setReverseLookupLoading(false)
        return
      }
      const value = query.trim()
      const found = await search(dbInstance, value, 20, targetLanguage)
      if (!active) return
      setResults(found)
      setReverseLookupError(null)
      if (found.length > 0) return
      setReverseLookupLoading(true)
      timeout = window.setTimeout(async () => {
        try {
          const resolved = await getEnrichment(dbInstance as IDBPDatabase<any>, {
            word: value,
            task: 'word_lookup',
            language: targetLanguage,
            sourceLanguage,
          })
          if (!active) return
          const candidates = await Promise.all((resolved.wordLookup ?? []).map(async candidate => {
            const pronunciation = targetLanguage === 'zh' ? (await getChinesePronunciation(candidate.word)).pinyin : candidate.reading || candidate.simplified || candidate.word
            return {
              t: candidate.word,
              s: candidate.simplified || candidate.word,
              p: pronunciation,
              d: [candidate.definition],
              definitionLanguage: sourceLanguage,
              targetLanguage,
              source: 'AI source-language lookup',
            }
          }))
          setResults(candidates)
        } catch (requestError) {
          if (active) setReverseLookupError(requestError instanceof Error ? requestError.message : 'Could not resolve the source-language lookup.')
        } finally {
          if (active) setReverseLookupLoading(false)
        }
      }, 450)
    }
    void doSearch()
    return () => {
      active = false
      if (timeout !== undefined) window.clearTimeout(timeout)
    }
  }, [query, homeMode, targetLanguage, sourceLanguage, view])

  // Loading screen
  if (loading) {
    return (
      <div className="loading-screen">
        <h1>mnemo</h1>
        <p>{loadProgress > 0 ? 'Loading dictionary...' : `Preparing ${targetLanguages[targetLanguage].name} dictionary...`}</p>
        <LinearProgress
          className="loading-screen-progress"
          variant={loadProgress > 0 ? 'determinate' : 'indeterminate'}
          value={loadProgress}
        />
        <p className="progress-text">{loadProgress > 0 ? `${loadProgress}%` : 'This only happens on the first load.'}</p>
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
        targetLanguage={targetLanguage}
        onImportKnownWords={async (file) => {
          if (!dbInstance) return

          try {
            const payload = JSON.parse(await file.text())
            const words = Array.isArray(payload) ? payload : payload.words
            if (!Array.isArray(words)) throw new Error('JSON does not contain a words array')

            const added = await importKnownWords(dbInstance, words, targetLanguage)
            window.alert(`Imported ${added} new known words from Anki.`)
          } catch (err) {
            window.alert(err instanceof Error ? err.message : 'Could not import known words.')
          }
        }}
        onImportFromAnki={() => setView('anki-import')}
        onBuildVocabularyFromAnki={() => setView('anki-vocabulary')}
        onImport={async (words) => {
          if (!dbInstance) return

          const unknownWords = await filterKnownWords(dbInstance, words, targetLanguage)

          if (unknownWords.length === 0) {
            window.alert('All imported words are already in your vocabulary.')
            return
          }

          const queue = await mergeReviewQueue(dbInstance, unknownWords, words.length - unknownWords.length, targetLanguage)
          setImportedWords(queue.words)
          setReviewCurrentIndex(queue.currentIndex)
          setAlreadyKnownImportCount(queue.alreadyKnownCount ?? 0)
          setView('review')
        }}
        onBack={goBack}
      />
    )
  }

  if (view === 'dictionary-import' && dbInstance) {
    return (
      <DictionaryImportView
        targetLanguage={targetLanguage}
        onBack={goBack}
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
        onBack={goBack}
        onLearnedWords={async words => {
          const added = await importKnownWords(
            activeDb,
            words.map(word => ({
              word: word.word,
              simplified: word.word,
              traditional: word.word,
              source: 'anki',
            })),
            targetLanguage,
          )
          setView('anki-import')
          return added
        }}
        onSuspendedWords={async words => {
          const unknownWords = await filterKnownWords(activeDb, words, targetLanguage)
          if (unknownWords.length === 0) {
            window.alert('All selected suspended words are already in your vocabulary.')
            return
          }
          const queue = await mergeReviewQueue(activeDb, unknownWords.map(word => ({ ...word, importOrigin: 'anki' as const })), words.length - unknownWords.length, targetLanguage)
          setImportedWords(queue.words)
          setReviewCurrentIndex(queue.currentIndex)
          setAlreadyKnownImportCount(queue.alreadyKnownCount ?? 0)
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
        targetLanguage={targetLanguage}
        sourceLanguage={sourceLanguage}
        alreadyKnownCount={alreadyKnownImportCount}
        initialIndex={reviewCurrentIndex}
        onExit={() => {
          void refreshCardSummary()
          goBack()
        }}
        onDone={() => {
          if (dbInstance) void clearReviewQueue(dbInstance, targetLanguage)
          setImportedWords([])
          setReviewCurrentIndex(0)
          void refreshCardSummary()
          goBack()
        }}
      />
    )
  }

  if (view === 'anki-vocabulary' && dbInstance) {
    return <AnkiVocabularyBuilder db={dbInstance} targetLanguage={targetLanguage} onBack={goBack} />
  }

  if (view === 'card-preview' && dbInstance) {
    return <CardPreviewView
      db={dbInstance}
      syncProgress={syncProgress}
      syncMessage={syncMessage}
      onBack={() => {
        void refreshCardSummary()
        goBack()
      }}
    />
  }

  if (view === 'glyph-preview') {
    return <GlyphPreview onBack={goBack} />
  }

  if (view === 'word' && dbInstance) {
    if (!selectedEntry) return <div className="loading-screen"><h1>mnemo</h1><p>Loading word…</p></div>
    return <WordDetail entry={selectedEntry} db={dbInstance} targetLanguage={targetLanguage} sourceLanguage={sourceLanguage} onClose={goBack} onCardAdded={refreshCardSummary} />
  }

  if (view === 'output' && dbInstance) {
    const prompt = (window.history.state?.payload?.prompt as string | undefined)
      ?? new URLSearchParams(window.location.search).get('prompt')
      ?? query
    return <OutputBuilder db={dbInstance} initialPrompt={prompt.trim()} targetLanguage={targetLanguage} sourceLanguage={sourceLanguage} onClose={goBack} onCardAdded={refreshCardSummary} />
  }

  async function refreshCardSummary() {
    if (!dbInstance) return
    const cards = await dbInstance.getAll('cards')
    const queue = await pruneSyncedReviewQueue(dbInstance, targetLanguage)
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
        <div className="home-brand-row">
          <h1>mnemo</h1>
          <button
            type="button"
            className="home-language-switch"
            aria-label={`Study ${targetLanguages[targetLanguage].name}; switch to ${targetLanguages[nextTargetLanguage].name}`}
            title={`Study ${targetLanguages[targetLanguage].name}; switch to ${targetLanguages[nextTargetLanguage].name}`}
            onClick={() => switchTargetLanguage(nextTargetLanguage)}
          >
            <Languages size={14} aria-hidden="true" />
            <span>{targetLanguages[targetLanguage].shortName}</span>
          </button>
          <button
            type="button"
            className={`home-mode-switch ${homeMode === 'output' ? 'is-output' : ''}`}
            aria-label={homeMode === 'output' ? 'Switch to word lookup' : 'Switch to phrase output'}
            aria-pressed={homeMode === 'output'}
            title={homeMode === 'output' ? 'Switch to word lookup' : 'Switch to phrase output'}
            onClick={switchHomeMode}
          >
            <span className="home-mode-switch-track">
              <span className="home-mode-switch-thumb" />
              <span className="home-mode-switch-icon">{homeMode === 'output' ? <MessageSquare size={13} /> : <Search size={13} />}</span>
            </span>
          </button>
        </div>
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
                  <span lang={targetLanguages[targetLanguage].htmlLang}>{current.word}</span>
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
                  <span lang={targetLanguages[targetLanguage].htmlLang}>{item.word}</span>
                  <span>{item.state}{item.operation ? ` · ${item.operation}` : ''}</span>
                  {item.message && <small>{item.message}</small>}
                </div>
              ))}
            </div>
          </details>
        )}
      </header>
      
      <div
        className={`search-container home-search-shell is-${homeMode} transition-${transitionPhase} transition-${modeDirection} language-transition-${languageDirection}`}
        data-motion={motionAxis}
        onAnimationEnd={event => {
          if (event.target === event.currentTarget) completeTransition()
        }}
      >
        {switchingLanguage && (
          <div className="home-language-loading" role="status">
            <CircularProgress size={12} thickness={5} />
            Switching to {targetLanguages[targetLanguage].name}…
          </div>
        )}
        <TextField
          inputRef={inputRef}
          className="search-input"
          placeholder={homeMode === 'lookup' ? `Search ${targetLanguages[targetLanguage].name} or ${sourceLanguageNames[sourceLanguage]}...` : "I'd like to say..."}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={event => {
            if (homeMode === 'output' && event.key === 'Enter' && query.trim()) {
              event.preventDefault()
              setView('output', { prompt: query.trim() })
            }
          }}
          fullWidth
          slotProps={{
            htmlInput: {
              autoComplete: 'off',
              autoCorrect: 'off',
              autoCapitalize: 'off',
              spellCheck: false,
            },
            input: homeMode === 'output' ? {
              endAdornment: <InputAdornment position="end">
                <IconButton
                  size="small"
                  onClick={() => setView('output', { prompt: query.trim() })}
                  disabled={!query.trim()}
                  aria-label="Build output card"
                  title="Build output card"
                >
                  <ArrowRight size={17} aria-hidden="true" />
                </IconButton>
              </InputAdornment>,
            } : undefined,
          }}
        />
        {homeMode === 'lookup' ? (
          <p className="entry-count" role={reverseLookupLoading ? 'status' : undefined}>
            {switchingLanguage ? <><CircularProgress size={12} thickness={5} /> Switching dictionaries…</> : reverseLookupLoading ? <><CircularProgress size={12} thickness={5} /> Finding {targetLanguages[targetLanguage].name} matches…</> : `${entryCount.toLocaleString()} ${targetLanguages[targetLanguage].name} entries`}
          </p>
        ) : (
          <p className="entry-count">One word → Reading card · Phrase + context → Output practice</p>
        )}
        {reverseLookupError && <p className="reverse-lookup-error" role="alert">{reverseLookupError}</p>}
      </div>

      <nav
        className={`home-path-actions home-language-actions transition-${transitionPhase} language-transition-${languageDirection}`}
        data-motion={motionAxis}
        aria-label="Mnemo workflows"
      >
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
        {homeMode === 'lookup' && !reverseLookupLoading && results.length === 0 && query && (
          <div className="no-results-fallback">
            <p className="no-results">No dictionary result for "{query}"</p>
            <Button variant="outlined" onClick={() => void openFallbackEntry()} disabled={openingFallback}>
              {openingFallback ? 'Opening…' : <>Look up {query} with AI <ShortcutHint id="homeFallback" /></>}
            </Button>
          </div>
        )}
        
        {homeMode === 'lookup' && results.map((entry, i) => (
          <article
            key={`${entry.t}-${entry.p}-${i}`}
            className="result-card clickable"
            role="button"
            tabIndex={0}
            aria-label={`Open details for ${entry.t}: ${entry.d[0] ?? ''}`}
            onClick={() => {
              setSelectedEntry(entry)
              setView('word', { entry })
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                setSelectedEntry(entry)
                setView('word', { entry })
              }
            }}
          >
            <div className="characters">
              <span className="traditional" lang={targetLanguages[targetLanguage].htmlLang}>{entry.t}</span>
              {entry.t !== entry.s && (
                <span className="simplified" lang={targetLanguage === 'zh' ? 'zh-Hans' : 'ja'}>({entry.s})</span>
              )}
            </div>
            <div className="pinyin">{entry.p}</div>
            <ul className="definitions">
              {entry.d.map((def, j) => (
                <li key={j} lang={entry.definitionLanguage === targetLanguage ? targetLanguages[targetLanguage].htmlLang : undefined}>{def}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

    </div>
  )
}

export default App
