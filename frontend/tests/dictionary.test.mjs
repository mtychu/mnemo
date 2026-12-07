import assert from 'node:assert/strict'
import test from 'node:test'
import { importMoeDictionary, lookupExact, lookupWithVariants, parseMoeDictionary } from '../src/db/dictionary.ts'

test('exact lookup retains homographs and removes duplicate index hits', async () => {
  const convenient = { t: '便宜', s: '便宜', p: 'bian4 yi2', d: ['convenient'] }
  const cheap = { t: '便宜', s: '便宜', p: 'pian2 yi5', d: ['cheap; inexpensive'] }
  const db = {
    transaction: () => ({
      store: {
        index: name => ({
          getAll: async word => {
            assert.equal(word, '便宜')
            return name === 'traditional' ? [convenient, cheap] : [convenient, cheap]
          },
        }),
      },
    }),
  }

  assert.deepEqual(await lookupExact(db, '便宜'), [convenient, cheap])
})

test('variant fallback finds 發霉 for 發黴', async () => {
  const entry = { t: '發霉', s: '发霉', p: 'fa1 mei2', d: ['to become moldy'] }
  const db = {
    transaction: () => ({
      store: {
        index: name => ({
          getAll: async word => name === 'simplified' && word === '发霉' ? [entry] : [],
        }),
      },
    }),
  }
  assert.deepEqual(await lookupWithVariants(db, '發黴'), [entry])
})

test('MOE import preserves original Chinese definitions and source', () => {
  const input = [{
    title: '黴',
    heteronyms: [{ pinyin: 'méi', definitions: [{ def: '真菌的一類。' }, { def: '受潮而生菌。' }] }],
  }]
  assert.deepEqual(parseMoeDictionary(input), [{
    t: '黴', s: '黴', p: 'méi', d: ['真菌的一類。', '受潮而生菌。'],
    source: 'MOE Revised Mandarin Chinese Dictionary', definitionLanguage: 'zh',
  }])
  assert.throws(() => parseMoeDictionary({}), /JSON array/)
})

test('MOE import appends entries without touching cards or known words', async () => {
  const added = []
  const metadata = new Map()
  const db = {
    transaction: (names, mode) => {
      assert.deepEqual(names, ['entries', 'meta'])
      assert.equal(mode, 'readwrite')
      return {
        objectStore: name => {
          if (name === 'entries') return { add: async value => added.push(value) }
          if (name === 'meta') return {
            get: async key => metadata.get(key),
            put: async (value, key) => metadata.set(key, value),
          }
          throw new Error(`Unexpected store ${name}`)
        },
        done: Promise.resolve(),
      }
    },
  }
  const data = [{ title: '黴', heteronyms: [{ definitions: [{ def: '真菌的一類。' }] }] }]
  assert.equal(await importMoeDictionary(db, data), 1)
  assert.equal(added[0].d[0], '真菌的一類。')
  assert.equal(metadata.get('moeDictionaryImported'), 'true')
  await assert.rejects(importMoeDictionary(db, data), /already been imported/)
  assert.equal(added.length, 1)
})