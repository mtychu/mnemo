import assert from 'node:assert/strict'
import test from 'node:test'
import { getChinesePronunciation, getDictionaryPronunciations, getSentencePronunciations } from '../src/api/pronunciation.ts'

test('dictionary pronunciation resolves 特徵 and deduplicates equivalent formats', async () => {
  const readings = await getDictionaryPronunciations(['te4 zheng1', 'tè zhēng', ''])
  assert.deepEqual(readings, [{ pinyin: 'tè zhēng', zhuyin: 'ㄊㄜˋ ㄓㄥ' }])
})

test('distinct dictionary readings are preserved rather than guessing', async () => {
  const readings = await getDictionaryPronunciations(['bian4 yi2', 'pian2 yi5'])
  assert.deepEqual(readings.map(reading => reading.pinyin), ['biàn yí', 'pián yi'])
})

test('words without a dictionary reading still use local inference', async () => {
  const reading = await getChinesePronunciation('貓')
  assert.equal(reading.pinyin, 'māo')
  assert.equal(reading.zhuyin, 'ㄇㄠ')
})

test('sentence readings use the selected dictionary pronunciation for the target word', async () => {
  const reading = await getChinesePronunciation('這是他的特徵。', undefined, { word: '特徵', reading: 'te4 zheng1' })
  assert.equal(reading.pinyin, 'zhè shì tā de tè zhēng 。')
  assert.equal(reading.zhuyin, 'ㄓㄜˋ ㄕˋ ㄊㄚ ˙ㄉㄜ ㄊㄜˋ ㄓㄥ 。')
})

test('misaligned word readings do not alter sentence inference', async () => {
  const text = '這是他的特徵。'
  assert.deepEqual(
    await getChinesePronunciation(text, undefined, { word: '特徵', reading: 'zheng1' }),
    await getChinesePronunciation(text),
  )
})

test('example pronunciations retain multiple dictionary readings when ambiguous', async () => {
  const readings = await getSentencePronunciations('這個很便宜。', '便宜', ['bian4 yi2', 'pian2 yi5'])
  assert.equal(readings.length, 2)
  assert.ok(readings.some(reading => reading.pinyin.includes('biàn yí')))
  assert.ok(readings.some(reading => reading.pinyin.includes('pián yi')))
})

test('example pronunciation uses the unambiguous 特徵 dictionary reading', async () => {
  const readings = await getSentencePronunciations('這是他的特徵。', '特徵', ['te4 zheng1'])
  assert.equal(readings.length, 1)
  assert.ok(readings[0].pinyin.includes('tè zhēng'))
  assert.ok(readings[0].zhuyin.includes('ㄊㄜˋ ㄓㄥ'))
})