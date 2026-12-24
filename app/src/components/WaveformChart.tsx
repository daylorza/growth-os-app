'use client'

import { shortDate } from '../lib/dates'

export interface WaveformPoint {
  date: string
  primary: number
  secondary?: number
}

/**
 * Luminous light-filament waveform directly modeled on TARGET-UI_LOOK_AND_FEEL.png.
 * Renders thin glowing ivory vertical light bars rising from a razor-thin luminous shelf
 * strictly from real observed telemetry points. Returns null when fewer than 2 real points exist
 * so empty panels collapse cleanly rather than rendering placeholder charts.
 */
export function WaveformChart({
  points,
  netLabel,
  growthLabel,
  sourceLabel,
}: {
  points: WaveformPoint[]
  netLabel?: string | null
  growthLabel?: string | null
  sourceLabel?: string
}) {
  if (points.length < 2) return null

  const W = 560
  const H = 152
  const padX = 16
  const shelfY = 122
  const maxBarH = 88
  const innerW = W - padX * 2

  const primVals = points.map((p) => p.primary)
  const minP = Math.min(...primVals)
  const maxP = Math.max(...primVals)
  const spanP = maxP - minP || 1

  const secVals = points.map((p) => p.secondary ?? p.primary)
  const maxS = Math.max(...secVals, 1)

  // 72 ultra-thin vertical glowing light filaments rising from the luminous glass shelf.
  const barCount = 72
  const bars = Array.from({ length: barCount }, (_, i) => {
    const t = i / (barCount - 1)
    const idx = Math.min(points.length - 1, Math.floor(t * (points.length - 1)))
    const nextIdx = Math.min(points.length - 1, idx + 1)
    const frac = t * (points.length - 1) - idx
    const val = secVals[idx] * (1 - frac) + secVals[nextIdx] * frac
    const norm = Math.max(0.14, Math.min(1, val / maxS))
    const edgeTaper = Math.sin(t * Math.PI) * 0.35 + 0.65
    const height = Math.max(10, Math.round(norm * edgeTaper * maxBarH))
    const x = padX + t * innerW
    return { x, height }
  })

  // Delicate luminous primary trajectory line across the observed points.
  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * innerW
    const y = shelfY - 12 - ((p.primary - minP) / spanP) * (maxBarH * 0.72)
    return { x, y }
  })
  const primaryLine = coords.reduce((acc, pt, i, arr) => {
    if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
    const prev = arr[i - 1]
    const cx1 = (prev.x + pt.x) / 2
    return `${acc} C ${cx1.toFixed(1)} ${prev.y.toFixed(1)}, ${cx1.toFixed(1)} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
  }, '')

  const tickCount = Math.min(5, points.length)
  const ticks = Array.from({ length: tickCount }, (_, i) => points[Math.round((i / (tickCount - 1)) * (points.length - 1))].date)
  const last = coords.at(-1)!

  return (
    <div
      className="relative overflow-hidden rounded-[22px] border border-white/65 bg-gradient-to-b from-[#b99c91]/38 via-[#c2a499]/30 to-[#a8897d]/34 px-3 pt-3 pb-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.72)]"
      role="img"
      aria-label={`Observed audience trend from ${shortDate(points[0].date)} to ${shortDate(points.at(-1)!.date)}${netLabel ? `, ${netLabel}` : ''}`}
    >
      {(netLabel || growthLabel) && (
        <div className="mb-1 flex items-center justify-end gap-2 px-1">
          {netLabel && <span className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-normal tabular-nums text-fg">{netLabel}</span>}
          {growthLabel && <span className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-normal tabular-nums text-accent">{growthLabel}</span>}
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" preserveAspectRatio="none" aria-hidden>
        <defs>
          <radialGradient id="shelf-bloom" cx="50%" cy="85%" r="55%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#fff8f4" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#fff8f4" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="filament" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="70%" stopColor="#fffaf7" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.48" />
          </linearGradient>
          <filter id="filament-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Soft upward ambient light behind filaments */}
        <rect x="0" y="16" width={W} height={shelfY - 16} fill="url(#shelf-bloom)" />

        {/* Thin glowing vertical light filaments */}
        {bars.map((b, i) => (
          <rect
            key={i}
            x={(b.x - 0.85).toFixed(1)}
            y={(shelfY - b.height).toFixed(1)}
            width="1.7"
            height={b.height}
            rx="0.85"
            fill="url(#filament)"
          />
        ))}

        {/* Luminous trajectory thread */}
        <path d={primaryLine} fill="none" stroke="rgba(255, 255, 255, 0.92)" strokeWidth="1.5" strokeLinecap="round" filter="url(#filament-glow)" />
        <circle cx={last.x} cy={last.y} r="3.5" fill="#ffffff" filter="url(#filament-glow)" />

        {/* Razor-thin luminous horizontal glass shelf */}
        <line x1={padX} x2={W - padX} y1={shelfY} y2={shelfY} stroke="rgba(255, 253, 251, 0.9)" strokeWidth="1.2" />
      </svg>

      <div className="-mt-3 flex items-center justify-between px-2 text-[10px] tracking-[0.1em] tabular-nums text-muted uppercase">
        {ticks.map((d, i) => (
          <span key={`${d}-${i}`}>{shortDate(d)}</span>
        ))}
      </div>
      {sourceLabel && <p className="mt-1.5 px-2 text-[10px] tracking-[0.06em] text-muted">{sourceLabel}</p>}
    </div>
  )
}

/** Minimal vertical light-bar waveform glyph used in badges and status strips. */
export function MiniWave({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[2px] ${className}`} aria-hidden>
      {[5, 10, 14, 8, 12, 6].map((h, i) => (
        <span key={i} className="w-[1.5px] rounded-full bg-current opacity-75" style={{ height: `${h}px` }} />
      ))}
    </span>
  )
}
