'use client'

import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

export interface Point {
  label: string
  /** null: not observed. Drawn as a gap, never as zero. */
  value: number | null
}

/** One bar per day on a square-root scale, so a single spike does not flatten the rest (say so in the label). Screen readers get the summary; the exact values sit in the details list. */
export function Waveform({ points, summary, className }: { points: Point[]; summary: string; className?: string }) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0))
  if (!points.some((p) => p.value != null))
    return (
      <div role="img" aria-label={summary} className={cx('flex items-end', className)}>
        <div className="w-full border-b border-dashed border-fg/40" />
      </div>
    )
  return (
    <div role="img" aria-label={summary} className={cx('relative', className)}>
      <div className="flex h-full items-end justify-between gap-px" aria-hidden>
        {points.map((p, i) => (
          <span key={p.label} title={`${p.label}: ${p.value == null ? 'UNKNOWN' : p.value.toLocaleString('en-US')}`} className="group flex h-full flex-1 items-end justify-center">
            {p.value != null && (
              // Every bar shows its own slice of one spectrum, so colour is position in time and nothing else.
              <span
                className="spectrum w-full max-w-2 rounded-full transition-opacity group-hover:opacity-60"
                style={{ height: `${Math.max(3, Math.sqrt(p.value / max) * 100)}%`, backgroundSize: `${points.length * 100}% 100%`, backgroundPosition: `${points.length > 1 ? (i / (points.length - 1)) * 100 : 0}% 0` }}
              />
            )}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A thin line, e.g. followers over time. */
export function LightLine({ points, className }: { points: number[]; className?: string }) {
  if (points.length < 2) return null
  const [w, h] = [300, 48]
  const min = Math.min(...points)
  const span = Math.max(...points) - min || 1
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((v - min) / span) * (h - 6) - 3).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx('w-full overflow-visible', className)} preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Milestone ring: how far along you are. Unknown progress shows only the track. */
export function Dial({ pct, label, children }: { pct: number | null; label: string; children?: ReactNode }) {
  const r = 42
  const c = 2 * Math.PI * r
  return (
    <div
      className="relative size-24 shrink-0"
      {...(pct == null ? { role: 'img', 'aria-label': `${label}: unknown` } : { role: 'progressbar', 'aria-label': label, 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100 })}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="6" opacity="0.1" strokeDasharray={pct == null ? '3 5' : undefined} />
        {pct != null && pct > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`} />}
      </svg>
      <span className="figure absolute inset-0 flex items-center justify-center text-lg">{children}</span>
    </div>
  )
}
