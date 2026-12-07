import assert from 'node:assert/strict'
import test from 'node:test'

test('speech cache reuses stored audio and deduplicates pending requests', async () => {
  const entries = new Map()
  globalThis.window = { location: { origin: 'http://localhost:5173' } }
  globalThis.caches = {
    open: async () => ({
      match: async key => entries.get(key)?.clone(),
      put: async (key, response) => entries.set(key, response.clone()),
      delete: async key => entries.delete(key),
      keys: async () => [...entries.keys()],
    }),
  }
  const { getCachedSpeech } = await import('../src/api/speechCache.ts?first')
  let requests = 0
  let complete
  const fetchAudio = () => {
    requests += 1
    return new Promise(resolve => { complete = resolve })
  }
  const first = getCachedSpeech('急診', fetchAudio)
  const second = getCachedSpeech('急診', fetchAudio)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(requests, 1)
  complete(new Blob(['audio'], { type: 'audio/wav' }))
  assert.equal(await (await first).text(), 'audio')
  assert.equal(await (await second).text(), 'audio')
  assert.equal(await (await getCachedSpeech('急診', fetchAudio)).text(), 'audio')
  const reloaded = await import('../src/api/speechCache.ts?reloaded')
  assert.equal(await (await reloaded.getCachedSpeech('急診', fetchAudio)).text(), 'audio')
  assert.equal(requests, 1)
})

test('failed speech requests can be retried', async () => {
  globalThis.caches = undefined
  const { getCachedSpeech } = await import('../src/api/speechCache.ts?failure')
  let requests = 0
  const fetchAudio = async () => {
    requests += 1
    if (requests === 1) throw new Error('offline')
    return new Blob(['retry'])
  }
  await assert.rejects(getCachedSpeech('急診室', fetchAudio), /offline/)
  assert.equal(await (await getCachedSpeech('急診室', fetchAudio)).text(), 'retry')
  assert.equal(requests, 2)
})

test('audio remains cached in memory when browser storage is unavailable', async () => {
  globalThis.caches = { open: async () => { throw new Error('storage unavailable') } }
  const { getCachedSpeech } = await import('../src/api/speechCache.ts?storage-error')
  let requests = 0
  const fetchAudio = async () => {
    requests += 1
    return new Blob(['audio'])
  }
  await getCachedSpeech('急診', fetchAudio)
  await getCachedSpeech('急診', fetchAudio)
  await getCachedSpeech('急診室', fetchAudio)
  assert.equal(requests, 2)
})

test('persistent audio survives memory eviction without deleting old clips', async () => {
  const entries = new Map()
  globalThis.window = { location: { origin: 'http://localhost:5173' } }
  globalThis.caches = {
    open: async () => ({
      match: async key => entries.get(key)?.clone(),
      put: async (key, response) => entries.set(key, response.clone()),
    }),
  }
  const { getCachedSpeech } = await import('../src/api/speechCache.ts?retention')
  let requests = 0
  for (let index = 0; index < 260; index += 1) {
    await getCachedSpeech(`clip-${index}`, async () => {
      requests += 1
      return new Blob([String(index)])
    })
  }
  assert.equal(entries.size, 260)
  const oldest = await getCachedSpeech('clip-0', async () => {
    requests += 1
    return new Blob(['unexpected'])
  })
  assert.equal(await oldest.text(), '0')
  assert.equal(requests, 260)
})