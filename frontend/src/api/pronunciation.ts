import type { TargetLanguage } from '../languages'

export interface ChinesePronunciation {
  pinyin: string
  zhuyin: string
}

export async function getPronunciation(
  text: string,
  language: TargetLanguage,
  dictionaryReading?: string,
): Promise<ChinesePronunciation> {
  if (language === 'ja') return { pinyin: dictionaryReading || '', zhuyin: '' }
  return getChinesePronunciation(text, dictionaryReading)
}

export interface WordReadingOverride {
  word: string
  reading: string
}

export async function getChinesePronunciation(
  text: string,
  dictionaryReading?: string,
  wordOverride?: WordReadingOverride,
): Promise<ChinesePronunciation> {
  const [{ pinyin, convert }, { p2z }] = await Promise.all([
    import('pinyin-pro'),
    import('pinyin-to-zhuyin'),
  ])
  const normalizeReading = (reading: string) => convert(reading.replace(/5(?=\s|$)/g, ''))
  if (!dictionaryReading && wordOverride?.word && text.includes(wordOverride.word)) {
    const syllables = normalizeReading(wordOverride.reading).trim().split(/\s+/)
    const characters = Array.from(wordOverride.word)
    if (syllables.length === characters.length) {
      const tokens = pinyin(text, { type: 'all' })
      let matched = false
      for (let index = 0; index <= tokens.length - characters.length; index += 1) {
        if (characters.every((character, offset) => tokens[index + offset].origin === character)) {
          syllables.forEach((syllable, offset) => { tokens[index + offset].result = syllable })
          matched = true
          index += characters.length - 1
        }
      }
      if (matched) {
        return {
          pinyin: tokens.map(token => token.result).join(' '),
          zhuyin: tokens.map(token => token.isZh
            ? p2z(token.result, { inputHasToneMarks: true }).replace(/^˙\s+/, '˙')
            : token.result).join(' '),
        }
      }
    }
  }
  const pinyinText = dictionaryReading ? normalizeReading(dictionaryReading) : pinyin(text)
  return {
    pinyin: pinyinText,
    zhuyin: p2z(pinyinText, { inputHasToneMarks: true }),
  }
}

export async function getDictionaryPronunciations(readings: string[]): Promise<ChinesePronunciation[]> {
  const pronunciations = await Promise.all(readings.filter(reading => reading.trim()).map(reading =>
    getChinesePronunciation('', reading.trim().replace(/\s+/g, ' ')),
  ))
  const seen = new Set<string>()
  return pronunciations.filter(pronunciation => {
    const key = pronunciation.pinyin.normalize('NFC').toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function getSentencePronunciations(
  text: string,
  word: string,
  dictionaryReadings: string[],
): Promise<ChinesePronunciation[]> {
  if (!word || !text.includes(word)) return [await getChinesePronunciation(text)]
  const readings = await getDictionaryPronunciations(dictionaryReadings)
  if (!readings.length) return [await getChinesePronunciation(text)]
  const results = await Promise.all(readings.map(reading =>
    getChinesePronunciation(text, undefined, { word, reading: reading.pinyin }),
  ))
  const seen = new Set<string>()
  return results.filter(reading => {
    if (seen.has(reading.pinyin)) return false
    seen.add(reading.pinyin)
    return true
  })
}