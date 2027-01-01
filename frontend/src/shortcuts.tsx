import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type ShortcutId = keyof typeof shortcutDefaults

export const shortcutDefaults = {
  reviewKnown: 'k',
  reviewLookup: 'l',
  reviewDiscard: 'd',
  reviewSave: 'Enter',
  reviewRegenerate: 'r',
  reviewUndo: 'u',
  reviewExit: 'Escape',
  reviewComponents: 'c',
  lookupClose: 'Escape',
  lookupKnown: 'k',
  lookupDefinition: 'c',
  lookupRegenerate: 'r',
  lookupSave: 'Enter',
  lookupEnglishNuance: 'e',
  lookupChineseNuance: 'z',
  homeVocabulary: 'v',
  homeDictionaryImport: 'i',
  homeResume: 'r',
  homeCardPreview: 'c',
  homeSync: 's',
  homeFallback: 'f',
  homeOutput: 'o',
  cardPreviewBack: 'Escape',
  cardPreviewSync: 's',
  cardPreviewPending: 'p',
  cardPreviewSynced: 'v',
  cardPreviewAll: 'a',
  vocabularyAnalyze: 'Enter',
  vocabularyBack: 'Escape',
  vocabularyFromAnki: 'i',
  vocabularyBuildKnown: 'b',
  vocabularyFromFile: 'f',
  vocabularySelectAll: 'a',
  vocabularyClear: 'x',
  vocabularyMarkKnown: 'k',
  vocabularyReviewSelected: 'q',
} as const

export const shortcutLabels: Record<ShortcutId, string> = {
  reviewKnown: 'Review: know this word',
  reviewLookup: 'Review: look up word',
  reviewDiscard: 'Review: discard word',
  reviewSave: 'Review: save card and next',
  reviewRegenerate: 'Review: regenerate examples',
  reviewUndo: 'Review: undo',
  reviewExit: 'Review: exit',
  reviewComponents: 'Review: show component words',
  lookupClose: 'Lookup: close',
  lookupKnown: 'Lookup: mark word known',
  lookupDefinition: 'Lookup: generate Chinese definition',
  lookupRegenerate: 'Lookup: generate/regenerate examples',
  lookupSave: 'Lookup: save card draft',
  lookupEnglishNuance: 'Lookup: English nuance',
  lookupChineseNuance: 'Lookup: Chinese nuance',
  homeVocabulary: 'Home: vocabulary import',
  homeDictionaryImport: 'Home: import dictionaries',
  homeResume: 'Home: resume review queue',
  homeCardPreview: 'Home: card preview',
  homeSync: 'Home: sync to Anki',
  homeFallback: 'Home: AI fallback lookup',
  homeOutput: 'Home: toggle lookup/output mode',
  cardPreviewBack: 'Card Preview: back',
  cardPreviewSync: 'Card Preview: sync pending cards',
  cardPreviewPending: 'Card Preview: pending tab',
  cardPreviewSynced: 'Card Preview: synced tab',
  cardPreviewAll: 'Card Preview: all tab',
  vocabularyAnalyze: 'Vocabulary: analyze text',
  vocabularyBack: 'Vocabulary: back',
  vocabularyFromAnki: 'Vocabulary: import from Anki',
  vocabularyBuildKnown: 'Vocabulary: build known words',
  vocabularyFromFile: 'Vocabulary: import file',
  vocabularySelectAll: 'Vocabulary: select all results',
  vocabularyClear: 'Vocabulary: clear selection',
  vocabularyMarkKnown: 'Vocabulary: mark selected known',
  vocabularyReviewSelected: 'Vocabulary: review selected words',
}

const STORAGE_KEY = 'mnemo-shortcuts'

type ShortcutMap = Record<ShortcutId, string>

interface ShortcutContextValue {
  shortcuts: ShortcutMap
  setShortcut: (id: ShortcutId, value: string) => boolean
  resetShortcuts: () => void
  getShortcut: (id: ShortcutId) => string
  invoke: (id: ShortcutId, event?: KeyboardEvent) => void
  register: (id: ShortcutId, handler: () => void, enabled?: boolean) => () => void
}

const ShortcutContext = createContext<ShortcutContextValue | null>(null)

export function normalizeShortcut(value: string): string {
  const trimmed = value.trim()
  if (trimmed.toLowerCase() === 'enter') return 'Enter'
  if (trimmed.toLowerCase() === 'esc' || trimmed.toLowerCase() === 'escape') return 'Escape'
  return trimmed.toLowerCase().slice(0, 1)
}

export function shortcutDisplay(value: string): string {
  if (value === 'Enter') return 'Enter'
  if (value === 'Escape') return 'Esc'
  return value.toUpperCase()
}

function loadShortcuts(): ShortcutMap {
  const defaults = { ...shortcutDefaults } as ShortcutMap
  if (typeof window === 'undefined' || !window.localStorage) return defaults
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ShortcutMap>
    for (const id of Object.keys(defaults) as ShortcutId[]) {
      if (stored[id]) defaults[id] = normalizeShortcut(String(stored[id]))
    }
  } catch {
    // Keep defaults when persisted data is malformed.
  }
  return defaults
}

export function ShortcutProvider({ children }: { children: ReactNode }) {
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(loadShortcuts)
  const handlers = useRef(new Map<ShortcutId, { handler: () => void; enabled: boolean }>())

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts))
  }, [shortcuts])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT'
        || target?.tagName === 'TEXTAREA'
        || target?.tagName === 'SELECT'
        || target?.isContentEditable
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key === 'Enter' || event.key === 'Escape' ? event.key : event.key.toLowerCase()
      const match = [...handlers.current.entries()].reverse().find(([id, value]) => shortcuts[id] === key && value.enabled)
      if (!match) return
      event.preventDefault()
      match[1].handler()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcuts])

  const register = useCallback((id: ShortcutId, handler: () => void, enabled = true) => {
    handlers.current.set(id, { handler, enabled })
    return () => {
      if (handlers.current.get(id)?.handler === handler) handlers.current.delete(id)
    }
  }, [])

  const value = useMemo<ShortcutContextValue>(() => ({
    shortcuts,
    getShortcut: id => shortcuts[id],
    setShortcut: (id, raw) => {
      const key = normalizeShortcut(raw)
      if (!key) return false
      setShortcuts(previous => ({ ...previous, [id]: key }))
      return true
    },
    resetShortcuts: () => setShortcuts({ ...shortcutDefaults } as ShortcutMap),
    invoke: (id, event) => {
      event?.preventDefault()
      const registration = handlers.current.get(id)
      if (registration?.enabled) registration.handler()
    },
    register,
  }), [register, shortcuts])

  return <ShortcutContext.Provider value={value}>{children}</ShortcutContext.Provider>
}

export function useShortcuts(): ShortcutContextValue {
  const context = useContext(ShortcutContext)
  if (!context) throw new Error('useShortcuts must be used inside ShortcutProvider.')
  return context
}

export function useShortcut(id: ShortcutId, handler: () => void, enabled = true): void {
  const { register } = useShortcuts()
  useEffect(() => register(id, handler, enabled), [id, register, handler, enabled])
}

export function ShortcutHint({ id }: { id: ShortcutId }) {
  const { getShortcut } = useShortcuts()
  return <span className="shortcut-hint" aria-hidden="true">[{shortcutDisplay(getShortcut(id))}]</span>
}
