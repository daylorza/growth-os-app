import { useCallback, useEffect, useRef, useState } from 'react'
import { useMicrophone } from 'voice-glow'

interface Result {
  isFinal: boolean
  0: { transcript: string }
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
const recognizer = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}
const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked for this page. Allow it in the browser, or type instead.',
  'service-not-allowed': 'This browser does not allow speech to text here. Type instead.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech to text needs a connection. Type instead.',
}

/** The browser's own speech to text, plus the live microphone level for the glow. Nothing is recorded or stored. */
export function useDictation(onText: (text: string) => void) {
  const { stream, start: openMic, stop: closeMic } = useMicrophone()
  const [phase, setPhase] = useState<'idle' | 'listening' | 'finishing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const current = useRef<Recognition | null>(null)
  const textRef = useRef(onText)
  useEffect(() => { textRef.current = onText }, [onText])
  useEffect(() => () => current.current?.abort(), [])

  const start = useCallback(async () => {
    const Recognizer = recognizer()
    if (!Recognizer) return setError('This browser has no speech to text. Try Chrome, Edge or Safari, or type instead.')
    if (current.current) return
    setError(null)
    const r = new Recognizer()
    current.current = r
    r.lang = navigator.language || 'en-US'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => textRef.current(Array.from(e.results, (x) => x[0].transcript.trim()).filter(Boolean).join(' '))
    r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') setError(ERRORS[e.error] ?? 'Speech to text stopped. Try again, or type instead.') }
    r.onend = () => {
      if (current.current !== r) return
      current.current = null
      closeMic()
      setPhase('idle')
    }
    setPhase('listening')
    await openMic()
    if (current.current !== r) return
    try {
      r.start()
    } catch {
      r.onend()
    }
  }, [openMic, closeMic])

  const stop = useCallback(() => {
    if (!current.current) return
    setPhase('finishing')
    closeMic()
    current.current.stop()
  }, [closeMic])

  return { phase, error, stream, start, stop }
}
