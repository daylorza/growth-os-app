'use client'

import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from '../lib/cx'

export interface Point {
  label: string
  /** null: not observed. Drawn as a gap, never as zero. */
  value: number | null
}

/** Data as light: one thin glowing line per day, on a square-root scale so a single spike does not flatten the rest (say so in the label). Screen readers get the summary; the exact values sit in the details list. */
export function Waveform({ points, summary, className }: { points: Point[]; summary: string; className?: string }) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0))
  if (!points.some((p) => p.value != null))
    return (
      <div role="img" aria-label={summary} className={cx('flex items-end', className)}>
        <div className="w-full border-b border-dashed border-fg/50" />
      </div>
    )
  return (
    <div role="img" aria-label={summary} className={cx('relative', className)}>
      <div className="flex h-full items-end justify-between" aria-hidden>
        {points.map((p) => (
          <span key={p.label} title={`${p.label}: ${p.value == null ? 'UNKNOWN' : p.value.toLocaleString('en-US')}`} className="group flex h-full flex-1 items-end justify-center">
            {p.value != null && (
              <span
                className="w-[2px] rounded-full bg-gradient-to-t from-fg/0 via-fg to-fg shadow-[0_0_8px_rgb(255_240_230/0.55)] group-hover:w-[3px]"
                style={{ height: `${Math.max(3, Math.sqrt(p.value / max) * 100)}%` }}
              />
            )}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A thin luminous line, e.g. followers over time. */
export function LightLine({ points, className }: { points: number[]; className?: string }) {
  if (points.length < 2) return null
  const [w, h] = [300, 48]
  const min = Math.min(...points)
  const span = Math.max(...points) - min || 1
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((v - min) / span) * (h - 6) - 3).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx('w-full overflow-visible', className)} preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" style={{ filter: 'drop-shadow(0 0 4px rgb(255 236 226 / 0.7))' }} />
    </svg>
  )
}

export function Orb({ size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { size?: 'sm' | 'md' | 'lg' }) {
  return <button type="button" {...p} className={cx('orb shrink-0', { sm: 'size-11', md: 'size-16 sm:size-20', lg: 'size-20 sm:size-26' }[size], className)} />
}

/** Milestone dial: the light on the ring is how far along you are. Unknown progress shows no light. */
export function Dial({ pct, label, children }: { pct: number | null; label: string; children?: ReactNode }) {
  const at = (deg: number, r: number) => ({ left: `${50 + r * Math.sin((deg * Math.PI) / 180)}%`, top: `${50 - r * Math.cos((deg * Math.PI) / 180)}%` })
  const from = -140
  const span = 280
  return (
    <div
      className="relative size-24 shrink-0 sm:size-28"
      {...(pct == null ? { role: 'img', 'aria-label': `${label}: unknown` } : { role: 'progressbar', 'aria-label': label, 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100 })}
    >
      {Array.from({ length: 11 }, (_, i) => (
        <span key={i} className={cx('absolute size-1 -translate-1/2 rounded-full bg-fg', pct != null && i * 10 <= pct ? 'opacity-100' : 'opacity-35')} style={at(from + (span * i) / 10, 48)} />
      ))}
      <div className="orb absolute inset-[15%]">
        {pct != null && <span className="absolute size-2.5 -translate-1/2 rounded-full bg-fg shadow-[0_0_10px_2px_rgb(255_240_230/0.7)]" style={at(from + (span * pct) / 100, 36)} />}
        <span className="figure text-sm">{children}</span>
      </div>
    </div>
  )
}
