'use client'

import { Mic, Play, Square } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { briefing } from '../lib/briefing'
import { cx } from '../lib/cx'
import { useDictation } from '../lib/dictation'
import { startFromText } from '../lib/pipeline'
import { sinceYesterday } from '../lib/since'
import { useAppState, useToday } from '../lib/store'
import { useReducedMotion, useTheme } from '../lib/theme'
import { useTikTok } from '../lib/tiktokData'
import { useNow } from '../lib/useNow'
import { Button, Drawer } from './ui'

const VoiceRing = dynamic(() => import('voice-ring').then((m) => m.VoiceRing), { ssr: false })

export function BriefingDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Drawer open={open} onClose={onClose} title="Daily briefing"><Briefing onClose={onClose} /></Drawer>
}

/** Hear what needs you, then say the next idea. Reading aloud uses the voice built into this device. */
function Briefing({ onClose }: { onClose: () => void }) {
  const s = useAppState()
  const tk = useTikTok()
  const now = useNow() ?? 0
  const today = useToday()
  const router = useRouter()
  const theme = useTheme()
  const still = useReducedMotion()
  const lines = briefing(s, now ? sinceYesterday(s, tk, now, 'all') : [], now, today)
  const [line, setLine] = useState<number | null>(null)
  const [idea, setIdea] = useState('')
  const [error, setError] = useState<string | null>(null)
  const pulse = useRef(0)
  const mic = useDictation(setIdea)
  const run = useRef(0)

  const hush = () => {
    run.current++
    window.speechSynthesis?.cancel()
    setLine(null)
  }
  useEffect(() => () => {
    run.current++
    window.speechSynthesis?.cancel()
  }, [])

  const read = () => {
    if (!window.speechSynthesis) return setError('This browser cannot read aloud. The briefing is written below.')
    setError(null)
    window.speechSynthesis.cancel()
    const mine = ++run.current
    const say = (i: number) => {
      if (mine !== run.current) return
      if (i >= lines.length) return setLine(null)
      const u = new SpeechSynthesisUtterance(lines[i])
      u.onstart = () => { if (mine === run.current) setLine(i) }
      u.onboundary = () => { pulse.current = performance.now() }
      u.onend = () => say(i + 1)
      u.onerror = () => { if (mine === run.current) setLine(null) }
      window.speechSynthesis.speak(u)
    }
    say(0)
  }

  const speaking = line != null
  const listening = mic.phase === 'listening'
  const state = speaking ? 'speaking' : listening ? 'listening' : mic.phase === 'finishing' ? 'processing' : 'idle'
  // The browser gives no audio for its own voice, so the ring follows the words as they are spoken.
  const level = () => Math.max(0.18, 0.75 * Math.exp(-(performance.now() - pulse.current) / 220))

  return (
    <div className="flex min-h-full flex-col items-center">
      <div className="flex h-72 items-center justify-center" aria-hidden>
        <VoiceRing size={240} state={state} stream={listening ? mic.stream : null} level={speaking ? level : 0} theme={theme} paused={still && state === 'idle'} />
      </div>
      <p role="status" className="min-h-6 text-center text-sm text-muted">
        {error ?? mic.error ?? { speaking: 'Reading', listening: 'Listening', processing: 'Writing down the last words', idle: '' }[state]}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {speaking ? <Button onClick={hush}><Square size={12} fill="currentColor" aria-hidden /> Stop reading</Button> : <Button variant="primary" disabled={mic.phase !== 'idle'} onClick={read}><Play size={14} aria-hidden /> Read it to me</Button>}
        {listening ? <Button onClick={mic.stop}><Square size={12} fill="currentColor" aria-hidden /> Done</Button> : <Button disabled={mic.phase !== 'idle'} onClick={() => { hush(); setIdea(''); void mic.start() }}><Mic size={15} aria-hidden /> Say an idea</Button>}
      </div>
      {listening && <p className="mt-3 max-w-md text-center text-xs text-muted">Your browser turns speech into text and may use its maker’s servers to do it.</p>}
      {idea && (
        <section aria-label="Your idea" className="well mt-6 w-full rounded-2xl p-4">
          <p className="text-base leading-relaxed">{idea}</p>
          <Button variant="primary" className="mt-3" disabled={mic.phase !== 'idle'} onClick={() => { const id = startFromText(idea, 'tiktok'); onClose(); router.push(`/studio?run=${encodeURIComponent(id)}`) }}>Start this brief</Button>
        </section>
      )}
      <ol aria-label="Briefing" className="mt-8 w-full max-w-lg space-y-3 text-[0.9375rem] leading-relaxed">
        {lines.map((x, i) => <li key={x} className={cx('transition-colors', speaking && line !== i ? 'text-muted' : 'text-fg')}>{x}</li>)}
      </ol>
    </div>
  )
}
