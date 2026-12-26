'use client'

import { cx } from '../lib/cx'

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
