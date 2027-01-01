import type { IDBPDatabase } from 'idb'
import { sentencePhraseCandidates } from './anki'
import { isDictionaryWord } from '../db/dictionary'
import type { TargetLanguage } from '../languages'

export interface AnalyzedTextWord {
  word: string
  context: string
  exampleSentence: string
  occurrences: number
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
  targetLanguage: TargetLanguage = 'zh',
): Promise<TextAnalysisResult> {
  const candidates = new Map<string, { context: string; exampleSentence: string; occurrences: number }>()
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

  for (const line of lines) {
    const candidatesForLine = targetLanguage === 'ja' && 'Segmenter' in Intl
      ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(line)]
          .filter(segment => segment.isWordLike)
          .map(segment => segment.segment.trim())
          .filter(word => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word))
      : sentencePhraseCandidates(line, 12)
    for (const word of candidatesForLine) {
      const existing = candidates.get(word)
      if (existing) {
        existing.occurrences += 1
      } else {
        candidates.set(word, { context: contextFor(line, word), exampleSentence: line, occurrences: 1 })
      }
    }
  }

  const allKnown = await db.getAllFromIndex('knownWordsV2', 'targetLanguage', targetLanguage)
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
      if (knownForms.has(word)) {
        alreadyKnown += 1
        return null
      }
      if (!await isDictionaryWord(db, word, targetLanguage)) {
        rejectedCandidates += 1
        return null
      }
      return { word, ...details }
    }))
    words.push(...accepted.filter(word => word !== null))
  }

  words.sort((first, second) => second.occurrences - first.occurrences || first.word.localeCompare(second.word, targetLanguage === 'ja' ? 'ja' : 'zh'))
  return { words, alreadyKnown, rejectedCandidates }
}
