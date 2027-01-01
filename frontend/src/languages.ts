export type TargetLanguage = 'zh' | 'ja'
export type SourceLanguage = 'en' | 'zh' | 'ja'

export interface LanguageProfile {
  code: TargetLanguage
  name: string
  shortName: string
  htmlLang: string
  locale: string
  noteType: string
  outputNoteType: string | null
  dictionaryUrl: string
  readingLabel: string
}

export const targetLanguages: Record<TargetLanguage, LanguageProfile> = {
  zh: {
    code: 'zh',
    name: 'Chinese',
    shortName: 'ZH',
    htmlLang: 'zh-Hant',
    locale: 'zh',
    noteType: 'glyph-zh',
    outputNoteType: 'glyph-zh-output',
    dictionaryUrl: '/cedict.json',
    readingLabel: 'Pinyin and Zhuyin',
  },
  ja: {
    code: 'ja',
    name: 'Japanese',
    shortName: 'JA',
    htmlLang: 'ja',
    locale: 'ja',
    noteType: 'glyph-ja',
    outputNoteType: 'glyph-ja-output',
    dictionaryUrl: '/jmdict.json.gzip',
    readingLabel: 'Kana reading',
  },
}

export const sourceLanguageNames: Record<SourceLanguage, string> = {
  en: 'English',
  zh: 'Chinese',
  ja: 'Japanese',
}

export const targetLanguageCodes = Object.keys(targetLanguages) as TargetLanguage[]
export const sourceLanguageCodes = Object.keys(sourceLanguageNames) as SourceLanguage[]

export function readTargetLanguage(): TargetLanguage {
  const stored = window.localStorage.getItem('mnemo-target-language')
  return stored === 'ja' || stored === 'zh' ? stored : 'zh'
}

export function readSourceLanguage(): SourceLanguage {
  const stored = window.localStorage.getItem('mnemo-source-language')
  return stored === 'en' || stored === 'zh' || stored === 'ja' ? stored : 'en'
}
