import type { DictEntry } from '../db/dictionary'
import type { ExampleResponse } from '../api/enrichment'
import type { SourceLanguage, TargetLanguage } from '../languages'

export interface SenseChoice {
  key: string
  entry: DictEntry | null
  definition: string
  partOfSpeech?: string
  wiktionarySenseId?: string
}

function glossTokens(value: string): Set<string> {
  return new Set(value.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter(word => word.length > 2))
}

function glossSimilarity(left: string, right: string): number {
  const leftTokens = glossTokens(left)
  const rightTokens = glossTokens(right)
  if (!leftTokens.size || !rightTokens.size) return 0
  let shared = 0
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1
  return shared / Math.min(leftTokens.size, rightTokens.size)
}

export function createSenseChoices(entries: DictEntry[]): SenseChoice[] {
  const wiktionary = entries.filter(entry => entry.source === 'Wiktionary (Kaikki)')
  const primary = entries.filter(entry => entry.source !== 'Wiktionary (Kaikki)')
  const choices = primary.map((entry, entryIndex) => {
    const definition = entry.d.filter(Boolean).join('; ')
    const ranked = wiktionary
      .map(candidate => ({ candidate, score: glossSimilarity(definition, candidate.d[0] ?? '') }))
      .sort((first, second) => second.score - first.score)
    const best = ranked[0]
    const confident = best && best.score >= 0.67 && (ranked.length < 2 || best.score > ranked[1].score + 0.15)
    return {
      key: `${entry.t}|${entry.s}|${entryIndex}`,
      entry,
      definition,
      ...(confident ? { partOfSpeech: best.candidate.pos, wiktionarySenseId: best.candidate.senseId } : {}),
    }
  })
  if (primary.length === 0) {
    for (const entry of wiktionary) {
      const identity = entry.senseId ?? JSON.stringify(entry)
      choices.push({
        key: `wiktionary:${identity}`,
        entry,
        definition: entry.d[0] ?? '',
        partOfSpeech: entry.pos,
        wiktionarySenseId: entry.senseId,
      })
    }
  }
  return choices
}

export function groupMeanings(
  choices: SenseChoice[],
  englishDefinitions: string[] | null,
  targetLanguage: TargetLanguage = 'zh',
  sourceLanguage: SourceLanguage = 'en',
) {
  const target = choices.filter(choice => !choice.entry || choice.entry.definitionLanguage === targetLanguage)
  const localEnglish = choices.filter(choice => choice.entry && choice.entry.definitionLanguage !== targetLanguage)
  const fetchedEnglish: SenseChoice[] = (englishDefinitions ?? []).map((definition, index) => ({
    key: `ai:${sourceLanguage}:${index}`,
    entry: null,
    definition,
  }))
  return {
    target,
    localEnglish,
    english: localEnglish.length ? localEnglish : fetchedEnglish,
    selectable: localEnglish.length ? choices : [...choices, ...fetchedEnglish],
  }
}

export function defaultExample(examples: ExampleResponse[]): number | null {
  return examples.length === 2 ? 0 : null
}