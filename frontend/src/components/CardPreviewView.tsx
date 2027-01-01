import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronDown, RefreshCw, Volume2 } from 'lucide-react'
import { Accordion, AccordionDetails, AccordionSummary, Button, FormControl, IconButton, InputLabel, MenuItem, Select } from '@mui/material'
import type { IDBPDatabase } from 'idb'
import { getAnkiOptions } from '../api/anki'
import type { ExampleResponse } from '../api/enrichment'
import { completeCardForSync, getAllCards, syncCardToAnki, syncReadyCardsToAnki, type Card, type CardSyncProgress, type CardSyncState } from '../db/cards'
import { useSpeech } from '../api/useSpeech'
import { ShortcutHint, useShortcut } from '../shortcuts'
import { targetLanguages } from '../languages'
import './CardPreviewView.css'

interface CardPreviewViewProps {
  db: IDBPDatabase<any>
  syncProgress?: CardSyncProgress[]
  syncMessage?: { kind: 'success' | 'error'; text: string } | null
  onBack: () => void
}

const DECK_STORAGE_KEY = 'mnemo-anki-output-deck'

function syncState(card: Card): CardSyncState {
  return card.syncState ?? (card.anki ? 'synced' : 'ready')
}

function sortedCards(cards: Card[]): Card[] {
  const priority: Record<CardSyncState, number> = { failed: 0, ready: 1, syncing: 2, synced: 3 }
  return [...cards].sort((first, second) => priority[syncState(first)] - priority[syncState(second)] || second.createdAt.localeCompare(first.createdAt))
}

function DraftCardPreview({ card }: { card: Card }) {
  const { play, loadingText } = useSpeech()
  const examples: ExampleResponse[] = card.examples?.length
    ? [...card.examples].sort((first, second) => {
        const firstOrder = first.syncOrder ?? Number.MAX_SAFE_INTEGER
        const secondOrder = second.syncOrder ?? Number.MAX_SAFE_INTEGER
        return firstOrder - secondOrder
      })
    : card.exampleSentence
      ? [{
          sentence: card.exampleSentence,
          translation: card.exampleTranslation ?? '',
          pinyin: card.exampleReading,
          zhuyin: card.exampleZhuyin,
        }]
      : []
  const targetDefinitions = card.targetDefinitions?.length ? card.targetDefinitions : card.definitions
  const sourceDefinitions = card.sourceDefinitions ?? []
  const sourceNuance = card.nuanceTranslations?.en ?? card.nuance
  const targetNuance = card.nuanceTranslations?.[card.language]
  const targetLanguage = card.language.toUpperCase()
  const htmlLang = targetLanguages[card.language].htmlLang

  return (
    <div className="card-sync-preview">
      <div className="card-sync-preview-topline">
        <span>#{card.frequencyRank ?? 'N/A'}</span>
        <span>{card.language.toUpperCase()} · {card.cardMode === 'output' ? 'OUTPUT' : 'GLYPH'}</span>
      </div>
      {card.cardMode === 'output' ? (
        <div className="card-sync-output-prompt">
          <span>I'D LIKE TO SAY...</span>
          <p>{card.outputPrompt || card.word}</p>
          {card.context && <small>{card.context}</small>}
        </div>
      ) : <div className="card-sync-preview-vocab">
        <span lang={htmlLang}>{card.word}</span>
        {card.simplified !== card.traditional && <small lang="zh-Hans">{card.simplified}</small>}
        <IconButton
          size="small"
          onClick={() => void play(card.word, 'zh')}
          disabled={loadingText !== null}
          aria-label={`Listen to ${card.word}`}
          title="Play vocabulary audio"
        >
          {loadingText === card.word ? '…' : <Volume2 size={18} aria-hidden="true" />}
        </IconButton>
      </div>}
      {card.cardMode !== 'output' && <div className="card-sync-preview-reading">
        <span>{card.pinyin || 'No reading'}</span>
        {card.zhuyin && <span lang="zh-Bopo">{card.zhuyin}</span>}
      </div>}
      {card.cardMode !== 'output' && <div className="card-sync-preview-definitions">
        {sourceDefinitions.length > 0 && (
          <section>
            <span>Source language</span>
            <p>{sourceDefinitions.join('; ')}</p>
          </section>
        )}
        {targetDefinitions.length > 0 && (
          <section>
            <span>Target language</span>
            <p lang={htmlLang}>{targetDefinitions.join('; ')}</p>
          </section>
        )}
      </div>}
      {examples.length > 0 && (
        <div className="card-sync-preview-examples">
          {examples.slice(0, 6).map((example, index) => (
            <section key={`${example.sentence}-${index}`}>
              <div className="card-sync-preview-example-heading">
                <span>{card.cardMode === 'output' ? 'Response' : 'Example'} {index + 1}</span>
                {index === 0 && (
                  <IconButton
                    size="small"
                    onClick={() => void play(example.sentence, 'zh')}
                    disabled={loadingText !== null}
                    aria-label={`Listen to first example for ${card.word}`}
                    title="Play example audio"
                  >
                    {loadingText === example.sentence ? '…' : <Volume2 size={16} aria-hidden="true" />}
                  </IconButton>
                )}
              </div>
              <p lang={htmlLang}>{example.sentence}</p>
              <Accordion className="card-sync-example-pronunciation" disableGutters elevation={0}>
                <AccordionSummary expandIcon={<ChevronDown size={15} aria-hidden="true" />} aria-label={`Pronunciation and translation for ${example.sentence}`}>
                  ㄅ
                </AccordionSummary>
                <AccordionDetails>
                  <div className="card-sync-pronunciation-values">
                    {example.pinyin && <p>{example.pinyin}</p>}
                    {example.zhuyin && <p lang="zh-Bopo">{example.zhuyin}</p>}
                  </div>
                  {example.translation && (
                    <Accordion className="card-sync-example-translation" disableGutters elevation={0}>
                      <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>EN</AccordionSummary>
                      <AccordionDetails><p>{example.translation}</p></AccordionDetails>
                    </Accordion>
                  )}
                </AccordionDetails>
              </Accordion>
            </section>
          ))}
        </div>
      )}
      {sourceNuance && (
        <Accordion className="card-sync-preview-note card-sync-language-nuance" disableGutters elevation={0}>
          <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>Nuance · EN</AccordionSummary>
          <AccordionDetails><p>{sourceNuance}</p></AccordionDetails>
        </Accordion>
      )}
      {targetNuance && (
        <Accordion className="card-sync-preview-note card-sync-language-nuance" disableGutters elevation={0}>
          <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>Nuance · {targetLanguage}</AccordionSummary>
          <AccordionDetails><p lang={htmlLang}>{targetNuance}</p></AccordionDetails>
        </Accordion>
      )}
      <section className="card-sync-preview-context"><span>Notes</span><p>{card.userNotes || 'No notes yet.'}</p></section>
      {card.context && <section className="card-sync-preview-context"><span>Context</span><p>{card.context}</p></section>}
    </div>
  )
}

export function CardPreviewView({ db, syncProgress = [], syncMessage, onBack }: CardPreviewViewProps) {
  const [cards, setCards] = useState<Card[]>([])
  const [decks, setDecks] = useState<string[]>([])
  const [deck, setDeck] = useState(() => window.localStorage.getItem(DECK_STORAGE_KEY) ?? 'TEST')
  const [loading, setLoading] = useState(true)
  const [completingIds, setCompletingIds] = useState<Set<number>>(new Set())
  const [retryingIds, setRetryingIds] = useState<Set<number>>(new Set())
  const [batchSyncing, setBatchSyncing] = useState(false)
  const [batchProgress, setBatchProgress] = useState<CardSyncProgress[]>([])
  const [batchMessage, setBatchMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const enrichPendingCards = async (loaded: Card[], active: () => boolean = () => true) => {
    for (const card of loaded) {
      if (!active() || card.id === undefined || syncState(card) === 'synced') continue
      setCompletingIds(previous => new Set(previous).add(card.id as number))
      try {
        const completed = await completeCardForSync(db, card)
        await db.put('cards', completed)
        if (active()) {
          setCards(previous => previous.map(item => item.id === completed.id ? completed : item))
        }
      } catch (requestError) {
        if (active()) setError(requestError instanceof Error ? requestError.message : 'Could not complete saved card.')
      } finally {
        if (active()) {
          setCompletingIds(previous => {
            const next = new Set(previous)
            next.delete(card.id as number)
            return next
          })
        }
      }
    }
  }

  const loadCards = async () => {
    const loaded = sortedCards(await getAllCards(db))
    setCards(loaded)
    void enrichPendingCards(loaded)
    return loaded
  }

  useEffect(() => {
    let active = true
    Promise.allSettled([getAllCards(db), getAnkiOptions()])
      .then(([cardsResult, ankiResult]) => {
        if (!active) return
        if (cardsResult.status === 'fulfilled') {
          const loaded = sortedCards(cardsResult.value)
          setCards(loaded)
          void enrichPendingCards(loaded, () => active)
        } else {
          setError(cardsResult.reason instanceof Error ? cardsResult.reason.message : 'Could not load saved cards.')
        }
        if (ankiResult.status === 'fulfilled') {
          const options = ankiResult.value
          setDecks(options.decks)
          setDeck(previous => options.decks.includes(previous)
            ? previous
            : options.decks.includes('TEST')
              ? 'TEST'
              : options.decks[0] ?? '')
        } else if (!error) {
          setError(ankiResult.reason instanceof Error ? ankiResult.reason.message : 'Could not connect to Anki.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [db])

  const pendingCards = cards.filter(card => syncState(card) !== 'synced' && card.id !== undefined)
  const pendingNewCount = pendingCards.filter(card => !card.anki).length
  const pendingUpdateCount = pendingCards.length - pendingNewCount
  const [visibleState, setVisibleState] = useState<'pending' | 'all' | 'synced'>('pending')
  const visibleCards = visibleState === 'pending'
    ? pendingCards
    : visibleState === 'synced'
      ? cards.filter(card => syncState(card) === 'synced')
      : cards

  const handleBatchSync = async () => {
    if (!deck || batchSyncing || pendingCards.length === 0) return
    setBatchSyncing(true)
    setBatchMessage(null)
    setBatchProgress([])
    setError(null)
    try {
      window.localStorage.setItem(DECK_STORAGE_KEY, deck)
      const result = await syncReadyCardsToAnki(db, deck, progress => {
        setBatchProgress(previous => {
          const next = previous.filter(item => item.id !== progress.id)
          return [...next, progress].sort((first, second) => first.index - second.index)
        })
      })
      setBatchMessage(result.failed > 0
        ? { kind: 'error', text: `${result.succeeded} synced to ${deck}; ${result.failed} failed.` }
        : { kind: 'success', text: `${result.succeeded} card${result.succeeded === 1 ? '' : 's'} synced to ${deck}.` })
      await loadCards()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not sync pending cards.')
    } finally {
      setBatchSyncing(false)
    }
  }

  const handleRetrySync = async (id: number) => {
    if (!deck || retryingIds.has(id)) return
    setRetryingIds(previous => new Set(previous).add(id))
    setCards(previous => previous.map(card => card.id === id ? { ...card, syncState: 'syncing', syncError: undefined } : card))
    setError(null)
    try {
      const synced = await syncCardToAnki(db, id, deck)
      setCards(previous => previous.map(card => card.id === id ? synced : card))
    } catch (requestError) {
      const failed = await db.get('cards', id) as Card | undefined
      if (failed) setCards(previous => previous.map(card => card.id === id ? failed : card))
      setError(requestError instanceof Error ? requestError.message : 'Could not retry sync.')
    } finally {
      setRetryingIds(previous => {
        const next = new Set(previous)
        next.delete(id)
        return next
      })
    }
  }

  useShortcut('cardPreviewBack', onBack, true)
  useShortcut('cardPreviewSync', () => void handleBatchSync(), !loading && !batchSyncing && Boolean(deck) && pendingCards.length > 0)
  useShortcut('cardPreviewPending', () => setVisibleState('pending'), !loading)
  useShortcut('cardPreviewSynced', () => setVisibleState('synced'), !loading)
  useShortcut('cardPreviewAll', () => setVisibleState('all'), !loading)

  return (
    <main className="card-sync-view">
      <header className="card-sync-header">
        <IconButton className="card-sync-back" onClick={onBack} aria-label="Back to search" title="Back">
          <ArrowLeft size={18} aria-hidden="true" />
        </IconButton>
        <div>
          <h1>Card preview</h1>
          <p>Inspect pending and synced local cards before or after synchronization.</p>
        </div>
        <IconButton
          className="card-sync-refresh"
          onClick={() => void handleBatchSync()}
          disabled={loading || batchSyncing || !deck || pendingCards.length === 0}
          aria-label={`Sync ${pendingCards.length} pending card${pendingCards.length === 1 ? '' : 's'} to Anki`}
          title={`Sync ${pendingCards.length} pending card${pendingCards.length === 1 ? '' : 's'} to Anki`}
        >
          <RefreshCw className={batchSyncing ? 'sync-spinner' : undefined} size={18} aria-hidden="true" />
        </IconButton>
      </header>

      <section className="card-sync-content">
        {loading && <p className="card-sync-status">Loading saved cards and Anki decks…</p>}
        {error && <p className="card-sync-error" role="alert">{error}</p>}

        {!loading && (
          <>
            <FormControl className="card-sync-deck-label" fullWidth size="small">
              <InputLabel id="card-preview-deck-label">Destination deck</InputLabel>
              <Select
                labelId="card-preview-deck-label"
                label="Destination deck"
                value={deck}
                onChange={event => {
                  setDeck(event.target.value)
                  window.localStorage.setItem(DECK_STORAGE_KEY, event.target.value)
                }}
                disabled={decks.length === 0}
              >
                {decks.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>)}
              </Select>
            </FormControl>

            <div className="card-sync-list-heading">
              <div>
                <strong>
                  {pendingNewCount} new · {pendingUpdateCount} update{pendingUpdateCount === 1 ? '' : 's'} waiting to sync
                </strong>
                <span>{cards.length - pendingCards.length} synced · {cards.length} saved cards</span>
              </div>
              <div className="card-sync-view-toggle" role="group" aria-label="Card visibility">
                <Button size="small" variant={visibleState === 'pending' ? 'contained' : 'text'} onClick={() => setVisibleState('pending')}>Pending <ShortcutHint id="cardPreviewPending" /></Button>
                <Button size="small" variant={visibleState === 'synced' ? 'contained' : 'text'} onClick={() => setVisibleState('synced')}>Synced <ShortcutHint id="cardPreviewSynced" /></Button>
                <Button size="small" variant={visibleState === 'all' ? 'contained' : 'text'} onClick={() => setVisibleState('all')}>All <ShortcutHint id="cardPreviewAll" /></Button>
              </div>
            </div>

            {(batchMessage || syncMessage || batchProgress.length > 0 || syncProgress.length > 0) && (
              <section className="card-sync-history" aria-labelledby="card-sync-history-title">
                <div>
                  <h2 id="card-sync-history-title">Latest sync</h2>
                  {batchMessage && <span className={`is-${batchMessage.kind}`}>{batchMessage.text}</span>}
                  {!batchMessage && syncMessage && <span className={`is-${syncMessage.kind}`}>{syncMessage.text}</span>}
                </div>
                <div className="card-sync-history-list">
                  {(batchProgress.length ? batchProgress : syncProgress).map(item => (
                    <div className={`card-sync-history-item is-${item.state}`} key={item.id}>
                      <span>{item.word}</span>
                      <span>{item.state}{item.operation ? ` · ${item.operation}` : ''}</span>
                      {item.message && <small>{item.message}</small>}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="card-sync-list">
              {visibleCards.map(card => {
                const id = card.id as number
                const state = syncState(card)
                return (
                  <article className="card-sync-item" data-state={state} key={id}>
                    <div className="card-sync-item-toolbar">
                      <span className="card-sync-preview-label">
                        {completingIds.has(id) ? 'Completing definitions & examples…' : card.anki ? 'Update existing Anki note' : 'New card'}
                      </span>
                      <div className="card-sync-state">
                        {state !== 'failed' && <span>{completingIds.has(id) ? 'working' : state}</span>}
                        {card.anki && <small>Previously: {card.anki.deck}</small>}
                        <div className="card-sync-toolbar-actions">
                          {state === 'failed' && (
                            <IconButton
                              className="card-sync-retry-icon"
                              size="small"
                              onClick={() => void handleRetrySync(id)}
                              disabled={retryingIds.has(id) || !deck}
                              aria-label={`Retry sync for ${card.word}`}
                              title="Retry sync"
                            >
                              <RefreshCw className={retryingIds.has(id) ? 'sync-spinner' : undefined} size={16} aria-hidden="true" />
                            </IconButton>
                          )}
                        </div>
                      </div>
                    </div>
                    <DraftCardPreview card={card} />
                    {card.syncError && (
                      <div className="card-sync-item-failure">
                        <p className="card-sync-item-error">
                          {card.syncError === 'Could not generate card audio.'
                            ? 'The previous sync could not generate audio, usually because the local speech service was unavailable. The service can be retried now.'
                            : card.syncError}
                        </p>

                      </div>
                    )}
                  </article>
                )
              })}
              {visibleCards.length === 0 && (
                <p className="card-sync-empty">
                  {cards.length === 0
                    ? 'No saved cards yet. Save a reviewed word or single lookup, then return here.'
                    : visibleState === 'pending'
                      ? 'No cards are waiting to sync. Select Synced or All to inspect saved cards.'
                      : 'No cards match this view.'}
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </main>
  )
}
