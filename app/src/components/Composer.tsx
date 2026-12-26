'use client'

import { ArrowUp, Mic, Square } from 'lucide-react'
import { MetalFx, useMetalBend } from 'metal-fx'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceBeam } from 'voice-glow'
import { useDictation } from '../lib/dictation'
import { PLATFORM, PLATFORMS } from '../lib/labels'
import { startFromText } from '../lib/pipeline'
import { useMounted, useReducedMotion, useTheme } from '../lib/theme'
import type { Platform } from '../lib/types'
import { Segmented } from './fx'

export function Composer() {
  const router = useRouter()
  const [text, setText] = useState('')
  const [platform, setPlatform] = useState<Platform>('tiktok')
  const before = useRef('')
  const mic = useDictation((said) => setText([before.current, said].filter(Boolean).join(' ')))
  const live = mic.phase === 'listening'
  const theme = useTheme()
  const chips = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const ready = !!text.trim() && mic.phase === 'idle'

  useEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text])

  const submit = () => { if (ready) router.push(`/studio?run=${encodeURIComponent(startFromText(text, platform))}`) }

  return (
    <div className="mx-auto w-full max-w-[44rem]">
      <VoiceBeam stream={mic.stream} active={live} theme={theme}>
        <form className="edge glass rounded-3xl p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <textarea
            ref={field}
            rows={2}
            value={text}
            aria-label="New post idea"
            placeholder={live ? 'Listening. Say the idea in one sentence.' : 'What is the next post about?'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              submit()
            }}
            className="relative z-5 block w-full resize-none bg-transparent px-2.5 pt-2 pb-4 text-base leading-relaxed text-fg outline-none placeholder:text-muted"
          />
          <div className="relative z-5 flex items-center gap-2">
            <div ref={chips} className="min-w-0"><Segmented size="sm" label="Platform for this idea" options={PLATFORMS.map((p) => [p, PLATFORM[p]] as const)} value={platform} onChange={setPlatform} /></div>
            <button
              type="button"
              className="orb ml-auto size-10 shrink-0"
              aria-pressed={live}
              aria-label={live ? 'Stop dictating' : 'Dictate the idea'}
              disabled={mic.phase === 'finishing'}
              onClick={() => {
                if (live) return mic.stop()
                before.current = text.trim()
                void mic.start()
              }}
            >
              {live ? <Square size={13} fill="currentColor" aria-hidden /> : <Mic size={17} aria-hidden />}
            </button>
            <MetalSend disabled={!ready} chips={chips} />
          </div>
        </form>
      </VoiceBeam>
      <p role="status" className="mt-2 min-h-5 px-3 text-center text-xs text-muted">
        {mic.error ?? (live ? 'Listening. Your browser turns speech into text and may use its maker’s servers to do it.' : mic.phase === 'finishing' ? 'Writing down the last words' : '')}
      </p>
    </div>
  )
}

/** The one metal control in the app: turning a sentence into a brief. */
function MetalSend({ disabled, chips }: { disabled: boolean; chips: React.RefObject<HTMLDivElement | null> }) {
  const button = (
    <button type="submit" aria-label="Start the brief" aria-disabled={disabled} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-fg/10">
      <ArrowUp size={18} className={disabled ? 'opacity-60' : undefined} aria-hidden />
    </button>
  )
  return useMounted() ? <Metal chips={chips}>{button}</Metal> : button
}

function Metal({ chips, children }: { chips: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const theme = useTheme()
  const still = useReducedMotion()
  useMetalBend(ref)
  const targets = useMemo(() => [chips], [chips])
  return <MetalFx ref={ref} variant="circle" preset="chromatic" theme={theme} innerShadow strength={0.9} paused={still} disableGlow={still} reflectionTargets={targets} className="shrink-0">{children}</MetalFx>
}
