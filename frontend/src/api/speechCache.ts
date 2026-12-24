const CACHE_NAME = 'mnemo-speech-v1'
const MAX_MEMORY_ENTRIES = 50
const memoryCache = new Map<string, Blob>()
const pendingRequests = new Map<string, Promise<Blob>>()

function rememberAudio(text: string, audio: Blob): void {
  memoryCache.delete(text)
  memoryCache.set(text, audio)
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestText = memoryCache.keys().next().value
    if (oldestText !== undefined) memoryCache.delete(oldestText)
  }
}

async function storeAudio(cache: Cache, cacheKey: string, audio: Blob): Promise<void> {
  try {
    await cache.put(cacheKey, new Response(audio, {
      headers: { 'Content-Type': audio.type || 'audio/mpeg' },
    }))
  } catch {
    // Audio playback should work even when browser storage is unavailable.
  }
}

export async function getCachedSpeech(text: string, fetchAudio: () => Promise<Blob>): Promise<Blob> {
  const cached = memoryCache.get(text)
  if (cached) {
    rememberAudio(text, cached)
    return cached
  }

  const pending = pendingRequests.get(text)
  if (pending) return pending

  const request = (async () => {
    let cache: Cache | undefined
    let cacheKey: string | undefined
    try {
      if (typeof caches !== 'undefined') {
        cache = await caches.open(CACHE_NAME)
        const url = new URL('/__mnemo_speech_cache__', window.location.origin)
        url.searchParams.set('text', text)
        cacheKey = url.href
        const response = await cache.match(cacheKey)
        if (response) {
          const audio = await response.blob()
          rememberAudio(text, audio)
          return audio
        }
      }
    } catch {
      cache = undefined
    }

    const audio = await fetchAudio()
    rememberAudio(text, audio)
    if (cache && cacheKey) {
      await storeAudio(cache, cacheKey, audio)
    }
    return audio
  })()
  pendingRequests.set(text, request)
  try {
    return await request
  } finally {
    pendingRequests.delete(text)
  }
}