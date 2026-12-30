import { readFile } from 'node:fs/promises'
import OpenCC from 'opencc-js/t2cn'
import { convert, pinyin } from 'pinyin-pro'
import { p2z } from 'pinyin-to-zhuyin'

const ANKI_URL = 'http://localhost:8765'
const MODEL = 'glyph-zh'

async function invoke(action, params = {}) {
  const response = await fetch(ANKI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, version: 6, params }),
    signal: AbortSignal.timeout(15_000),
  })
  const payload = await response.json()
  if (payload.error) throw new Error(`AnkiConnect ${action} failed: ${payload.error}`)
  return payload.result
}

function cleanField(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function sentenceReadings(sentence, word, dictionaryReading) {
  const text = cleanField(sentence)
  if (!text || text === 'N/A') return { pinyin: 'N/A', zhuyin: 'N/A' }
  const tokens = pinyin(text, { type: 'all' })
  const syllables = dictionaryReading ? convert(dictionaryReading).trim().split(/\s+/).filter(Boolean) : []
  const characters = [...word]
  if (characters.length && syllables.length === characters.length) {
    for (let index = 0; index <= tokens.length - characters.length; index += 1) {
      if (characters.every((character, offset) => tokens[index + offset].origin === character)) {
        syllables.forEach((syllable, offset) => { tokens[index + offset].result = syllable })
        index += characters.length - 1
      }
    }
  }
  const reading = tokens.map(token => token.result).join(' ').replace(/\s+([，。！？；：,.:;!?])/g, '$1').trim()
  return { pinyin: reading, zhuyin: p2z(reading, { inputHasToneMarks: true }) }
}

const cedict = JSON.parse(await readFile(new URL('../public/cedict.json', import.meta.url), 'utf8'))
const simplifiedByTraditional = new Map()
for (const entry of cedict) {
  if (entry.t && entry.s && !simplifiedByTraditional.has(entry.t)) simplifiedByTraditional.set(entry.t, entry.s)
}
const toSimplified = OpenCC.Converter({ from: 'tw', to: 'cn' })

const noteIds = await invoke('findNotes', { query: `note:"${MODEL}"` })
let updated = 0
let skipped = 0
const failures = []
const concurrency = 8

for (let offset = 0; offset < noteIds.length; offset += 200) {
  const notes = await invoke('notesInfo', { notes: noteIds.slice(offset, offset + 200) })
  let nextIndex = 0
  const workers = Array.from({ length: concurrency }, async () => {
    while (nextIndex < notes.length) {
      const note = notes[nextIndex]
      nextIndex += 1
      const fields = Object.fromEntries(Object.entries(note.fields).map(([name, value]) => [name, String(value.value ?? '')]))
      const word = cleanField(fields.vocab)
      const converted = toSimplified(word)
      const simplified = converted && converted !== word
        ? converted
        : simplifiedByTraditional.get(word) ?? word
      const first = sentenceReadings(fields.example_sentence, word, fields.vocab_reading)
      const second = sentenceReadings(fields.example_sentence_2, word, fields.vocab_reading)
      const third = sentenceReadings(fields.example_sentence_3, word, fields.vocab_reading)
      const vocabZhuyin = fields.vocab_reading && fields.vocab_reading !== 'N/A'
        ? p2z(convert(fields.vocab_reading).trim(), { inputHasToneMarks: true })
        : 'N/A'
      const values = {
        vocab_simplified: simplified || word,
        vocab_zhuyin: vocabZhuyin,
        nuance_source_language: 'EN',
        nuance_target_language: 'ZH',
        example_sentence_pinyin: first.pinyin,
        example_sentence_zhuyin: first.zhuyin,
        example_sentence_pinyin_2: second.pinyin,
        example_sentence_zhuyin_2: second.zhuyin,
        example_sentence_pinyin_3: third.pinyin,
        example_sentence_zhuyin_3: third.zhuyin,
      }
      if (Object.entries(values).every(([name, value]) => fields[name] === value)) {
        skipped += 1
        continue
      }
      try {
        await invoke('updateNoteFields', { note: { id: note.noteId, fields: values } })
        updated += 1
      } catch (error) {
        failures.push({ noteId: note.noteId, word, error: error.message })
      }
    }
  })
  await Promise.all(workers)
}

console.log(JSON.stringify({ notes: noteIds.length, updated, skipped, failed: failures.length, failures: failures.slice(0, 20) }, null, 2))
