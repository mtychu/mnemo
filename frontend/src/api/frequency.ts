export interface FrequencyEntry {
  rank: number
  lemma: string
  perMillion: number
}

let frequencyEntriesPromise: Promise<Map<string, FrequencyEntry>> | null = null

async function loadFrequencyEntries(): Promise<Map<string, FrequencyEntry>> {
  const response = await fetch('/zh-hant-frequency.tsv')
  if (!response.ok) {
    throw new Error(`Could not load the Chinese frequency list (${response.status}).`)
  }

  const entries = new Map<string, FrequencyEntry>()
  const lines = (await response.text()).split(/\r?\n/)
  for (const line of lines.slice(1)) {
    if (!line) continue
    const [rankValue, lemma, perMillionValue] = line.split('\t')
    const rank = Number(rankValue)
    const perMillion = Number(perMillionValue)
    if (!lemma || !Number.isFinite(rank) || !Number.isFinite(perMillion)) continue
    entries.set(lemma, { rank, lemma, perMillion })
  }
  return entries
}

export async function getChineseFrequencyRank(traditional: string, simplified?: string): Promise<number | undefined> {
  frequencyEntriesPromise ??= loadFrequencyEntries()
  try {
    const entries = await frequencyEntriesPromise
    return entries.get(traditional)?.rank ?? (simplified ? entries.get(simplified)?.rank : undefined)
  } catch {
    frequencyEntriesPromise = null
    return undefined
  }
}
