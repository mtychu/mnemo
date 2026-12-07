import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { create } from 'react-test-renderer'
import { createServer } from 'vite'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.window = {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  alert: () => undefined,
  location: { origin: 'http://localhost:5173' },
}
globalThis.caches = undefined
globalThis.Audio = class {
  play() { return Promise.resolve() }
  pause() {}
}

let server
let ReviewView

test.before(async () => {
  server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  ;({ ReviewView } = await server.ssrLoadModule('/src/components/ReviewView.tsx'))
})

test.after(async () => {
  await server?.close()
})

function makeDb(lookup) {
  const known = new Map()
  return {
    known,
    transaction: name => ({
      store: name === 'knownWords' ? {
        get: async key => known.get(key),
        put: async value => known.set(value.word, value),
        delete: async key => known.delete(key),
      } : {
        index: () => ({ getAll: lookup }),
      },
      done: Promise.resolve(),
    }),
    get: async () => undefined,
  }
}

function makeReviewDb(existingCard, dictionaryEntry = { t: '貓', s: '猫', p: 'mao1', d: ['貓科動物'], definitionLanguage: 'zh' }) {
  const cards = new Map([[existingCard.id, existingCard]])
  const metadata = new Map()
  const dictionaryEntries = Array.isArray(dictionaryEntry) ? dictionaryEntry : [dictionaryEntry]
  let resolveWrite
  const written = new Promise(resolve => { resolveWrite = resolve })
  return {
    cards,
    written,
    get: async (_store, key) => metadata.get(key),
    put: async (_store, value, key) => metadata.set(key, value),
    transaction: name => ({
      store: name === 'entries' ? {
        index: () => ({ getAll: async word => dictionaryEntries.filter(entry => word === entry.t || word === entry.s) }),
      } : {
        index: () => ({ get: async word => [...cards.values()].find(card => card.word === word) }),
        get: async key => cards.get(key),
        put: async card => { cards.set(card.id, card); resolveWrite() },
        delete: async key => cards.delete(key),
      },
      done: Promise.resolve(),
    }),
  }
}

function button(renderer, label) {
  return renderer.root.findAllByType('button').find(element =>
    element.props['aria-label'] === label || element.props.children === label || element.props['aria-label']?.endsWith(`: ${label}`))
}

async function click(element) {
  await act(async () => {
    element.props.onClick()
    await new Promise(resolve => setImmediate(resolve))
  })
}

test('word pronunciation opens locally and resets for the next word', async () => {
  const db = makeDb(async () => [])
  let requests = 0
  globalThis.fetch = async () => { requests += 1; throw new Error('Unexpected network request') }
  const pronunciation = await server.ssrLoadModule('/src/api/pronunciation.ts')
  await pronunciation.getChinesePronunciation('貓')
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }, { word: '狗', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  let wordReading = renderer.root.findByProps({ className: 'review-word-pronunciation' }).findByType('details')
  assert.equal(wordReading.props.open, false)
  await act(async () => {
    wordReading.findByType('summary').props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  wordReading = renderer.root.findByProps({ className: 'review-word-pronunciation' }).findByType('details')
  assert.equal(wordReading.props.open, true)
  assert.ok(wordReading.findAllByType('p').some(element => element.children.includes('māo')))
  assert.ok(wordReading.findAllByType('p').some(element => element.children.includes('ㄇㄠ')))
  assert.equal(requests, 0)
  await click(button(renderer, 'I know this'))
  assert.equal(renderer.root.findByType('h1').children.join(''), '狗')
  assert.equal(renderer.root.findByProps({ className: 'review-word-pronunciation' }).findByType('details').props.open, false)
  await act(async () => renderer.unmount())
})

test('word and saved example use the dictionary reading for 特徵', async () => {
  const entry = { t: '特徵', s: '特征', p: 'te4 zheng1', d: ['characteristic'] }
  const existing = {
    id: 8, word: '特徵', traditional: '特徵', simplified: '特征', pinyin: 'old',
    definitions: ['old definition'], language: 'zh', createdAt: '2020', reviewCount: 0,
  }
  const db = makeReviewDb(existing, entry)
  const requests = []
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    requests.push(request)
    return Response.json({ examples: [
      { sentence: '這是他的特徵。', translation: '' },
      { sentence: '這個特徵很明顯。', translation: '' },
    ] })
  }
  const pronunciation = await server.ssrLoadModule('/src/api/pronunciation.ts')
  await pronunciation.getDictionaryPronunciations([entry.p])
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '特徵', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  const wordReading = renderer.root.findByProps({ className: 'review-word-pronunciation' }).findByType('details')
  await act(async () => {
    wordReading.findByType('summary').props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(wordReading.findAllByType('p').some(element => element.children.includes('tè zhēng')))
  assert.equal(requests.length, 0)
  await click(button(renderer, 'I don’t know this'))
  const exampleCard = renderer.root.findAllByProps({ className: 'generated-example' })[0]
  const exampleReading = exampleCard.findByProps({ className: 'reveal-details reading-reveal' })
  await act(async () => {
    exampleReading.findAllByType('summary').find(element => element.props['aria-label'] === 'Show Pinyin and Zhuyin').props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(exampleReading.findAllByType('p').some(element => element.children.includes('zhè shì tā de tè zhēng 。')))
  await act(async () => {
    button(renderer, 'Save card draft & next').props.onClick()
    await db.written
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.equal(db.cards.get(8).pinyin, 'tè zhēng')
  assert.ok(db.cards.get(8).exampleReading.includes('tè zhēng'))
  assert.ok(db.cards.get(8).exampleZhuyin.includes('ㄊㄜˋ ㄓㄥ'))
  await act(async () => renderer.unmount())
})

test('ambiguous words show all dictionary readings without choosing one', async () => {
  const entries = [
    { t: '便宜', s: '便宜', p: 'bian4 yi2', d: ['convenient'] },
    { t: '便宜', s: '便宜', p: 'pian2 yi5', d: ['cheap'] },
  ]
  const db = makeReviewDb({ id: 8, word: 'other' }, entries)
  const pronunciation = await server.ssrLoadModule('/src/api/pronunciation.ts')
  await pronunciation.getDictionaryPronunciations(entries.map(entry => entry.p))
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '便宜', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  const wordReading = renderer.root.findByProps({ className: 'review-word-pronunciation' }).findByType('details')
  await act(async () => {
    wordReading.findByType('summary').props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  const lines = wordReading.findAllByType('p').flatMap(element => element.children)
  assert.ok(lines.includes('Possible readings'))
  assert.ok(lines.includes('biàn yí'))
  assert.ok(lines.includes('pián yi'))
  await act(async () => renderer.unmount())
})

test('saving meanings with different readings requires an unambiguous selection', async () => {
  const entries = [
    { t: '便宜', s: '便宜', p: 'bian4 yi2', d: ['convenient'] },
    { t: '便宜', s: '便宜', p: 'pian2 yi5', d: ['cheap'] },
  ]
  const existing = {
    id: 8, word: '便宜', traditional: '便宜', simplified: '便宜', pinyin: 'old',
    definitions: ['old definition'], language: 'zh', createdAt: '2020', reviewCount: 0,
  }
  const db = makeReviewDb(existing, entries)
  globalThis.fetch = async url => url === '/api/enrich'
    ? Response.json({ examples: [
      { sentence: '這個很便宜。', translation: '' },
      { sentence: '那個也很便宜。', translation: '' },
    ] })
    : new Response(new Blob(['audio'], { type: 'audio/wav' }))
  const pronunciation = await server.ssrLoadModule('/src/api/pronunciation.ts')
  await pronunciation.getDictionaryPronunciations(entries.map(entry => entry.p))
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '便宜', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  const choices = renderer.root.findAllByProps({ className: 'sense-choice' })
  assert.equal(choices[0].props['aria-pressed'], true)
  assert.equal(choices[1].props['aria-pressed'], false)
  await click(choices[1])
  const exampleCard = renderer.root.findAllByProps({ className: 'generated-example' })[0]
  const exampleReading = exampleCard.findByProps({ className: 'reveal-details reading-reveal' })
  await act(async () => {
    exampleReading.findAllByType('summary').find(element => element.props['aria-label'] === 'Show Pinyin and Zhuyin').props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(exampleReading.findAllByType('p').some(element => element.children.includes('Possible readings')))
  await click(button(renderer, 'Save card draft & next'))
  assert.ok(renderer.root.findAllByType('p').some(element =>
    element.children.some(child => typeof child === 'string' && child.includes('different pronunciations'))))
  assert.deepEqual(db.cards.get(8), existing)
  await click(choices[0])
  const exampleLines = exampleReading.findAllByType('p').flatMap(element => element.children)
  assert.ok(exampleLines.some(line => typeof line === 'string' && line.includes('pián yi')))
  assert.ok(!exampleLines.some(line => typeof line === 'string' && line.includes('biàn yí')))
  await act(async () => {
    button(renderer, 'Save card draft & next').props.onClick()
    await db.written
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.equal(db.cards.get(8).pinyin, 'pián yi')
  assert.ok(db.cards.get(8).exampleReading.includes('pián yi'))
  await act(async () => renderer.unmount())
})

test('undo returns to the previous word and removes an accidental known mark', async () => {
  const db = makeDb(async () => [])
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }, { word: '狗', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I know this'))
  assert.equal(db.known.has('貓'), true)
  assert.equal(renderer.root.findByType('h1').children.join(''), '狗')
  await click(button(renderer, 'Undo last review action'))
  assert.equal(db.known.has('貓'), false)
  assert.equal(renderer.root.findByType('h1').children.join(''), '貓')
  assert.ok(button(renderer, 'I know this'))
  await act(async () => renderer.unmount())
})

test('undo is available on the done screen for the final word', async () => {
  const db = makeDb(async () => [])
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I know this'))
  assert.equal(renderer.root.findByType('h1').children.join(''), 'Done!')
  await click(button(renderer, 'Undo last review action'))
  assert.equal(db.known.has('貓'), false)
  assert.equal(renderer.root.findByType('h1').children.join(''), '貓')
  await act(async () => renderer.unmount())
})

test('undo cancels an in-flight lookup without requesting definitions', async () => {
  let finishLookup
  const pendingLookup = new Promise(resolve => { finishLookup = resolve })
  const db = makeDb(() => pendingLookup)
  let enrichmentCalls = 0
  globalThis.fetch = async url => {
    if (url === '/api/enrich') enrichmentCalls += 1
    return new Response(new Blob(['audio'], { type: 'audio/wav' }))
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  assert.ok(button(renderer, 'Undo last review action'))
  await click(button(renderer, 'Undo last review action'))
  assert.ok(button(renderer, 'I know this'))
  await act(async () => {
    finishLookup([])
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(button(renderer, 'I know this'))
  assert.equal(enrichmentCalls, 0)
  await act(async () => renderer.unmount())
})

test('undo restores an overwritten card and the previous review selections', async () => {
  const existing = {
    id: 8, word: '貓', traditional: '貓', simplified: '猫', pinyin: 'mao1',
    definitions: ['old definition'], language: 'zh', createdAt: '2020', reviewCount: 2, userNotes: 'keep',
  }
  const db = makeReviewDb(existing)
  globalThis.fetch = async url => url === '/api/enrich'
    ? Response.json({ examples: [
      { sentence: '這隻貓很可愛。', translation: '' },
      { sentence: '那隻貓正在睡覺。', translation: '' },
    ] })
    : new Response(new Blob(['audio'], { type: 'audio/wav' }))
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }, { word: '狗', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  const secondExample = button(renderer, '那隻貓正在睡覺。')
  assert.ok(secondExample)
  await click(secondExample)
  await act(async () => {
    button(renderer, 'Save card draft & next').props.onClick()
    await db.written
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.equal(renderer.root.findByType('h1').children.join(''), '狗')
  assert.equal(db.cards.get(8).exampleSentence, '那隻貓正在睡覺。')
  await click(button(renderer, 'Undo last review action'))
  assert.deepEqual(db.cards.get(8), existing)
  assert.equal(renderer.root.findByType('h1').children.join(''), '貓')
  assert.equal(button(renderer, '那隻貓正在睡覺。').props['aria-pressed'], true)
  assert.equal(button(renderer, 'Save card draft & next').props.disabled, false)
  await act(async () => renderer.unmount())
})

test('English-only dictionary meanings are shown without an AI definition request and pronunciation expands', async () => {
  const entry = { t: '顯微鏡', s: '显微镜', p: 'xian3 wei1 jing4', d: ['microscope', 'CL:臺|台[tai2]'] }
  const db = makeReviewDb({ id: 8, word: 'other' }, entry)
  const requests = []
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    requests.push(request)
    return Response.json({ examples: [
      { sentence: '這是顯微鏡。', translation: '' },
      { sentence: '她使用顯微鏡。', translation: '' },
    ] })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  assert.equal(requests.filter(request => request.task === 'definitions').length, 0)
  assert.equal(requests.filter(request => request.task === 'examples').length, 1)
  assert.ok(renderer.root.findAllByType('span').some(element => element.children.includes('microscope')))
  assert.equal(renderer.root.findAllByType('summary').some(element => element.props['aria-label'] === 'Show English definitions'), false)
  const definitionCards = renderer.root.findAllByProps({ className: 'sense-option' })
  assert.equal(definitionCards.length, 2)
  assert.equal(definitionCards[0].props['data-selected'], true)
  assert.equal(definitionCards[1].props['data-selected'], false)
  assert.ok(definitionCards.every(card => card.findAllByProps({ className: 'reveal-details reading-reveal' }).length === 1))
  assert.equal(renderer.root.findAllByProps({ className: 'example-text' })[0].props.lang, 'zh-Hant')

  const pronunciation = await server.ssrLoadModule('/src/api/pronunciation.ts')
  await pronunciation.getChinesePronunciation(entry.t, entry.p)
  const summary = definitionCards[0].findByType('summary')
  assert.ok(summary.parent.findAllByProps({ className: 'reveal-content' }).length > 0)
  await act(async () => {
    summary.props.onClick({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('xiǎn wēi jìng')))
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('ㄒㄧㄢˇ ㄨㄟ ㄐㄧㄥˋ')))
  await act(async () => renderer.unmount())
})

test('selecting card text does not toggle the meaning or preferred example', async () => {
  const entry = { t: '顯微鏡', s: '显微镜', p: 'xian3 wei1 jing4', d: ['microscope', 'optical instrument'] }
  const db = makeReviewDb({ id: 8, word: 'other' }, entry)
  globalThis.fetch = async url => url === '/api/enrich'
    ? Response.json({ examples: [
      { sentence: '這是顯微鏡。', translation: '' },
      { sentence: '她使用顯微鏡。', translation: '' },
    ] })
    : new Response(new Blob(['audio'], { type: 'audio/wav' }))
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  const meaning = renderer.root.findAllByProps({ className: 'sense-option' })[1]
  const example = renderer.root.findAllByProps({ className: 'generated-example' })[1]
  const cardEvent = { target: { closest: () => null }, currentTarget: {} }
  globalThis.window.getSelection = () => ({
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ intersectsNode: () => true }),
  })
  await act(async () => {
    meaning.props.onClick(cardEvent)
    example.props.onClick(cardEvent)
  })
  assert.equal(meaning.props['data-selected'], false)
  assert.equal(example.props['data-selected'], false)
  globalThis.window.getSelection = () => ({ isCollapsed: true })
  await act(async () => {
    meaning.props.onClick(cardEvent)
    example.props.onClick(cardEvent)
  })
  assert.equal(meaning.props['data-selected'], true)
  assert.equal(example.props['data-selected'], true)
  delete globalThis.window.getSelection
  await act(async () => renderer.unmount())
})

test('nuance expanders request each language only when opened and reuse their result', async () => {
  const entry = { t: '顯微鏡', s: '显微镜', p: 'xian3 wei1 jing4', d: ['microscope', 'optical instrument'] }
  const db = makeReviewDb({ id: 8, word: 'other' }, entry)
  const requests = []
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    requests.push(request)
    return Response.json(request.task === 'nuance'
      ? { nuance: request.language === 'en' ? 'Used for instruments that magnify small objects.' : '用來觀察微小的物體。' }
      : { examples: [{ sentence: '這是顯微鏡。', translation: '' }, { sentence: '她使用顯微鏡。', translation: '' }] })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  assert.equal(button(renderer, 'English nuance'), undefined)
  assert.equal(button(renderer, 'Target-language nuance'), undefined)
  assert.equal(requests.length, 0)
  await click(button(renderer, 'I don’t know this'))
  assert.equal(button(renderer, 'English nuance').props['aria-expanded'], false)
  assert.equal(button(renderer, 'Target-language nuance').props['aria-expanded'], false)
  assert.equal(requests.filter(request => request.task === 'nuance').length, 0)
  await click(button(renderer, 'English nuance'))
  assert.equal(requests.filter(request => request.task === 'nuance').length, 1)
  assert.equal(requests.find(request => request.task === 'nuance').definition, 'microscope')
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('Used for instruments that magnify small objects.')))
  await click(button(renderer, 'English nuance'))
  await click(button(renderer, 'English nuance'))
  assert.equal(requests.filter(request => request.task === 'nuance').length, 1)
  await click(button(renderer, 'Target-language nuance'))
  assert.equal(requests.filter(request => request.task === 'nuance').length, 2)
  assert.equal(requests.filter(request => request.task === 'nuance')[1].language, 'zh')
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('用來觀察微小的物體。')))
  assert.equal(button(renderer, 'English nuance').props['aria-expanded'], true)
  assert.equal(button(renderer, 'Target-language nuance').props['aria-expanded'], true)
  await act(async () => renderer.unmount())
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  assert.equal(button(renderer, 'English nuance'), undefined)
  assert.equal(button(renderer, 'Target-language nuance'), undefined)
  await click(button(renderer, 'I don’t know this'))
  await click(button(renderer, 'English nuance'))
  await click(button(renderer, 'Target-language nuance'))
  assert.equal(requests.filter(request => request.task === 'nuance').length, 2)
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('Used for instruments that magnify small objects.')))
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('用來觀察微小的物體。')))
  await act(async () => renderer.unmount())
})

test('both nuance versions are saved and restored on undo', async () => {
  const existing = {
    id: 8, word: '貓', traditional: '貓', simplified: '猫', pinyin: 'mao1',
    definitions: ['old definition'], language: 'zh', createdAt: '2020', reviewCount: 0,
  }
  const db = makeReviewDb(existing)
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    return Response.json(request.task === 'nuance'
      ? { nuance: request.language === 'en' ? 'English note' : '中文說明' }
      : { examples: [{ sentence: '這隻貓很可愛。', translation: '' }, { sentence: '那隻貓正在睡覺。', translation: '' }] })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }, { word: '狗', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  await click(button(renderer, 'English nuance'))
  await click(button(renderer, 'Target-language nuance'))
  await act(async () => {
    button(renderer, 'Save card draft & next').props.onClick()
    await db.written
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.deepEqual(db.cards.get(8).nuanceTranslations, { en: 'English note', zh: '中文說明' })
  await click(button(renderer, 'Undo last review action'))
  assert.deepEqual(db.cards.get(8), existing)
  assert.equal(button(renderer, 'English nuance').props['aria-expanded'], true)
  assert.equal(button(renderer, 'Target-language nuance').props['aria-expanded'], true)
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('English note')))
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('中文說明')))
  await act(async () => renderer.unmount())
})

test('a failed nuance lookup can be retried without opening the other language', async () => {
  const db = makeReviewDb({ id: 8, word: 'other' })
  let nuanceRequests = 0
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    if (request.task !== 'nuance') return Response.json({ examples: [
      { sentence: '這隻貓很可愛。', translation: '' },
      { sentence: '那隻貓正在睡覺。', translation: '' },
    ] })
    nuanceRequests += 1
    return nuanceRequests === 1
      ? Response.json({ error: 'Service unavailable' }, { status: 502 })
      : Response.json({ nuance: 'A useful note.' })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '貓', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  await click(button(renderer, 'English nuance'))
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('Service unavailable')))
  assert.equal(button(renderer, 'Target-language nuance').props['aria-expanded'], false)
  await click(button(renderer, 'Retry'))
  assert.equal(nuanceRequests, 2)
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('A useful note.')))
  await act(async () => renderer.unmount())
})

test('missing dictionary definitions trigger a Chinese AI definition request', async () => {
  const entry = { t: '顯微鏡', s: '显微镜', p: 'xian3 wei1 jing4', d: [] }
  const db = makeReviewDb({ id: 8, word: 'other' }, entry)
  const requests = []
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    requests.push(request)
    return Response.json(request.task === 'definitions'
      ? { definitions: ['用來觀察微小物體的儀器。', '放大物體的光學儀器。'] }
      : { examples: [{ sentence: '這是顯微鏡。', translation: '' }, { sentence: '她使用顯微鏡。', translation: '' }] })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  assert.equal(requests.filter(request => request.task === 'definitions' && request.language === 'zh').length, 1)
  const definition = renderer.root.findAllByType('span').find(element => element.children.includes('用來觀察微小物體的儀器。'))
  assert.equal(definition.props.lang, 'zh-Hant')
  const aiCards = renderer.root.findAllByProps({ className: 'sense-option' })
  assert.equal(aiCards[0].props['data-selected'], true)
  assert.equal(aiCards[1].props['data-selected'], false)
  const aiCard = aiCards[0]
  assert.equal(aiCard.findAllByProps({ className: 'reveal-details reading-reveal' }).length, 1)
  assert.ok(renderer.root.findAllByType('span').some(element => element.children.includes('Not found in dictionary')))
  await act(async () => renderer.unmount())
})

test('first displayed Chinese meaning is selected and other meanings remain selectable', async () => {
  const entries = [
    { t: '顯微鏡', s: '显微镜', p: 'xian3 wei1 jing4', d: ['microscope'] },
    { t: '顯微鏡', s: '顯微鏡', p: 'xian3 wei1 jing4', d: ['觀察細小物體的儀器', '放大影像的儀器'], definitionLanguage: 'zh' },
  ]
  const db = makeReviewDb({ id: 8, word: 'other' }, entries)
  globalThis.fetch = async url => url === '/api/enrich'
    ? Response.json({ examples: [{ sentence: '這是顯微鏡。', translation: '' }, { sentence: '她使用顯微鏡。', translation: '' }] })
    : new Response(new Blob(['audio'], { type: 'audio/wav' }))
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  const first = button(renderer, 'Select meaning: 觀察細小物體的儀器') ?? button(renderer, 'Deselect meaning: 觀察細小物體的儀器')
  const second = button(renderer, 'Select meaning: 放大影像的儀器')
  assert.equal(first.props['aria-pressed'], true)
  assert.equal(second.props['aria-pressed'], false)
  await click(second)
  assert.equal(first.props['aria-pressed'], true)
  assert.equal(second.props['aria-pressed'], true)
  await click(first)
  assert.equal(first.props['aria-pressed'], false)
  assert.equal(second.props['aria-pressed'], true)
  await act(async () => renderer.unmount())
})

test('English fallback does not request AI when a Chinese dictionary definition exists', async () => {
  const entry = { t: '顯微鏡', s: '顯微鏡', p: 'xian3 wei1 jing4', d: ['用來觀察微小物體的儀器。'], definitionLanguage: 'zh' }
  const db = makeReviewDb({ id: 8, word: 'other' }, entry)
  const requests = []
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/enrich') return new Response(new Blob(['audio'], { type: 'audio/wav' }))
    const request = JSON.parse(options.body)
    requests.push(request)
    return Response.json({ examples: [
      { sentence: '這是顯微鏡。', translation: '' },
      { sentence: '她使用顯微鏡。', translation: '' },
    ] })
  }
  let renderer
  await act(async () => {
    renderer = create(React.createElement(ReviewView, {
      words: [{ word: '顯微鏡', context: '' }], db, alreadyKnownCount: 0, onDone: () => {},
    }))
  })
  await click(button(renderer, 'I don’t know this'))
  const fallback = renderer.root.findAllByType('details').find(element => element.props.className?.includes('definition-fallback'))
  await act(async () => {
    fallback.props.onToggle({ currentTarget: { open: true } })
    await new Promise(resolve => setImmediate(resolve))
  })
  assert.equal(requests.filter(request => request.task === 'definitions').length, 0)
  assert.ok(renderer.root.findAllByType('p').some(element => element.children.includes('No English definition found in the dictionary.')))
  await act(async () => renderer.unmount())
})