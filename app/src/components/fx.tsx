'use client'

import { BorderBeam } from 'border-beam'
import { BotAvatar } from 'bot-avatars'
import { Liquid } from 'liquid-gooey'
import { ThinkingOrb, type OrbState } from 'thinking-orbs'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { useReducedMotion, useTheme } from '../lib/theme'
import { useLongWait } from '../lib/useLongWait'

/** What a slow request is doing. Appears after two seconds, disappears with the request. */
export function Wait({ active, state = 'working', children }: { active: boolean; state?: OrbState; children: ReactNode }) {
  const long = useLongWait(active)
  const theme = useTheme()
  return (
    <span role="status" className={long ? 'inline-flex items-center gap-2 text-xs text-muted' : 'sr-only'}>
      {long && <><ThinkingOrb state={state} size={20} theme={theme} aria-hidden /> {children}</>}
    </span>
  )
}

/** Inline orb for something another system is doing right now. The text beside it says what. */
export function StatusOrb({ state }: { state: OrbState }) {
  return <ThinkingOrb state={state} size={20} theme={useTheme()} aria-hidden className="shrink-0" />
}

/** The one thing that needs a yes. Use once per screen. */
export function NeedsYou({ active = true, children }: { active?: boolean; children: ReactNode }) {
  const theme = useTheme()
  const still = useReducedMotion()
  return <BorderBeam size="pulse-inner" colorVariant="ocean" staticColors theme={theme} active={active && !still} strength={0.8}>{children}</BorderBeam>
}

/** A beam round the surface whose save or request is still running after three seconds. */
export function BusyBeam({ busy, children }: { busy: boolean; children: ReactNode }) {
  const active = useLongWait(busy, 3000)
  return <BorderBeam size="md" theme={useTheme()} active={active}>{children}</BorderBeam>
}

const BODY = { analyst: 'hexagon', creative: 'star' } as const
/** Each agent's face. It only works when the agent just wrote something, and stays still when it never has. */
export function AgentBot({ role, at, now, size = 32 }: { role: keyof typeof BODY; at: string | null; now: number | null; size?: 32 | 64 | 96 }) {
  const working = !!at && now != null && now - Date.parse(at) < 10 * 60_000
  return <BotAvatar type={BODY[role]} state={working ? 'working' : 'default'} paused={!at} size={size} aria-hidden />
}

/** A segmented control whose selection moves like liquid. Wraps onto more rows when it has to. */
export function Segmented<T extends string>({ label, options, value, onChange, size = 'md', className }: { label: string; options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'md'; className?: string }) {
  const theme = useTheme()
  const still = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const count = options.length
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!on?.offsetWidth) return setBox(null)
      const next = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight }
      setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    el.querySelectorAll('button').forEach((b) => ro.observe(b))
    ro.observe(el)
    return () => ro.disconnect()
  }, [value, count])

  return (
    <div ref={root} role="group" aria-label={label} className={cx('relative w-fit max-w-full rounded-[1.375rem] bg-fg/6 p-1', className)}>
      <Liquid fill={theme === 'dark' ? '#3a3a3a' : '#ffffff'} shadow={theme === 'dark' ? undefined : '0 1px 3px rgba(0,0,0,.16)'} blur={4} style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 2 }}>
        {box && (
          // The library positions its own wrapper in flow, so this box takes the pill out of the row.
          <div aria-hidden className="pointer-events-none absolute top-0 left-0">
            <Liquid.Item effect="move" move={{ stretch: 0.5, trail: 0.3 }}>
              <div style={{ width: box.w, height: box.h, borderRadius: 18, transform: `translate(${box.x}px, ${box.y}px)`, transition: still ? undefined : 'transform 320ms cubic-bezier(0.3, 0.9, 0.3, 1), width 320ms' }} />
            </Liquid.Item>
          </div>
        )}
        {options.map(([k, text]) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onChange(k)}
            className={cx('flex items-center gap-1.5 rounded-[1.125rem] font-medium whitespace-nowrap transition-colors', size === 'sm' ? 'min-h-8 px-3 text-xs' : 'min-h-9 px-3.5 text-[0.8125rem]', value === k ? 'text-fg' : 'text-muted hover:text-fg', value === k && !box && 'bg-fg/12')}
          >
            {text}
          </button>
        ))}
      </Liquid>
    </div>
  )
}
