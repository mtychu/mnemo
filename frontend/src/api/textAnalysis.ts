import type { IDBPDatabase } from 'idb'
import { sentencePhraseCandidates } from './anki'
import { isDictionaryWord } from '../db/dictionary'

export interface AnalyzedTextWord {
  word: string
  context: string
  exampleSentence: string
  occurrences: number
  known: boolean
  forceReview?: boolean
}

export interface TextAnalysisResult {
  words: AnalyzedTextWord[]
  alreadyKnown: number
  rejectedCandidates: number
}

function contextFor(line: string, word: string): string {
  const index = line.indexOf(word)
  if (index === -1) return line.slice(0, 240).trim()
  const start = Math.max(0, index - 70)
  const end = Math.min(line.length, index + word.length + 120)
  return `${start > 0 ? '...' : ''}${line.slice(start, end).trim()}${end < line.length ? '...' : ''}`
}

export async function analyzePastedText(
  db: IDBPDatabase<any>,
  text: string,
  includeKnown = false,
): Promise<TextAnalysisResult> {
  const candidates = new Map<string, { context: string; exampleSentence: string; occurrences: number }>()
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

  for (const line of lines) {
    for (const word of sentencePhraseCandidates(line, 12)) {
      const existing = candidates.get(word)
      if (existing) {
        existing.occurrences += 1
      } else {
        candidates.set(word, { context: contextFor(line, word), exampleSentence: line, occurrences: 1 })
      }
    }
  }

  const allKnown = await db.getAll('knownWords')
  const knownForms = new Set<string>()
  for (const entry of allKnown) {
    knownForms.add(entry.word)
    knownForms.add(entry.traditional)
    knownForms.add(entry.simplified)
  }

  const words: AnalyzedTextWord[] = []
  let alreadyKnown = 0
  let rejectedCandidates = 0
  const pending = [...candidates.entries()]

  for (let index = 0; index < pending.length; index += 250) {
    const batch = pending.slice(index, index + 250)
    const accepted = await Promise.all(batch.map(async ([word, details]) => {
      const known = knownForms.has(word)
      if (known) alreadyKnown += 1
      if (known && !includeKnown) return null
      if (!await isDictionaryWord(db, word)) {
        rejectedCandidates += 1
        return null
      }
      return { word, ...details, known, ...(known ? { forceReview: true } : {}) }
    }))
    words.push(...accepted.filter(word => word !== null))
  }

  words.sort((first, second) => second.occurrences - first.occurrences || first.word.localeCompare(second.word, 'zh'))
  return { words, alreadyKnown, rejectedCandidates }
}
