import type { DictEntry } from '../db/dictionary'
import type { ExampleResponse } from '../api/enrichment'

export interface SenseChoice {
  key: string
  entry: DictEntry | null
  definition: string
}

export function groupMeanings(choices: SenseChoice[], englishDefinitions: string[] | null) {
  const target = choices.filter(choice => !choice.entry || choice.entry.definitionLanguage === 'zh')
  const localEnglish = choices.filter(choice => choice.entry && choice.entry.definitionLanguage !== 'zh')
  const fetchedEnglish: SenseChoice[] = (englishDefinitions ?? []).map((definition, index) => ({
    key: `ai:en:${index}`,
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