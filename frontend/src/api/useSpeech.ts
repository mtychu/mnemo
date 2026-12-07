import { useRef, useState } from 'react'
import { speak, type Language, type SpeakOptions } from './enrichment'

export function useSpeech() {
  const [loadingText, setLoadingText] = useState<string | null>(null)
  const pending = useRef(false)

  const play = async (text: string, language: Language, options?: SpeakOptions) => {
    if (pending.current) return
    pending.current = true
    setLoadingText(text)
    try {
      await speak(text, language, options)
    } finally {
      pending.current = false
      setLoadingText(null)
    }
  }

  return { play, loadingText }
}