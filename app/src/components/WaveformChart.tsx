'use client'

import { shortDate } from '../lib/dates'

export interface WaveformPoint {
  date: string
  primary: number
  secondary?: number
}

/**
 * Luminous waveform & dual-curve telemetry chart inspired by TARGET-UI_LOOK_AND_FEEL.png and growth-os-new-ui.jpeg.
 * Renders thin glowing light bars + fine spline lines from real observed telemetry points.
 * Never fabricates data: when fewer than 2 points exist, renders a calm standby horizon with an honest label.
 */
export function WaveformChart({
  points,
  netLabel,
  growthLabel,
  emptyLabel = 'No telemetry snapshots yet (UNKNOWN)',
}: {
  points: WaveformPoint[]
  netLabel?: string | null
  growthLabel?: string | null
  emptyLabel?: string
}) {
  if (points.length < 2) {
    return (
      <div className="glass-inset relative flex h-44 flex-col items-center justify-center rounded-2xl px-4 text-center">
        <div className="flex items-end gap-1.5 opacity-45" aria-hidden>
          {[14, 24, 18, 32, 22, 38, 28, 19, 34, 26, 20, 14].map((h, i) => (
            <span key={i} className="w-[2px] rounded-full bg-white" style={{ height: `${h}px` }} />
          ))}
        </div>
        <p className="mt-3 text-xs tracking-wide text-muted">{emptyLabel}</p>
      </div>
    )
  }

  const W = 540
  const H = 172
  const padX = 14
  const padY = 20
  const innerW = W - padX * 2
  const innerH = H - padY * 2

  const primVals = points.map((p) => p.primary)
  const minP = Math.min(...primVals)
  const maxP = Math.max(...primVals)
  const spanP = maxP - minP || 1

  const secVals = points.map((p) => p.secondary ?? p.primary)
  const maxS = Math.max(...secVals, 1)

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * innerW
    const y = padY + innerH - ((p.primary - minP) / spanP) * (innerH * 0.72) - 8
    return { x, y, p }
  })

  const smoothPath = (pts: { x: number; y: number }[]) =>
    pts.reduce((acc, pt, i, arr) => {
      if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
      const prev = arr[i - 1]
      const cx1 = (prev.x + pt.x) / 2
      return `${acc} C ${cx1.toFixed(1)} ${prev.y.toFixed(1)}, ${cx1.toFixed(1)} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
    }, '')

  const primaryLine = smoothPath(coords)
  const secondaryCoords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * innerW
    const v = p.secondary ?? p.primary
    const y = padY + innerH - (v / maxS) * (innerH * 0.56) - 10
    return { x, y }
  })
  const secondaryLine = smoothPath(secondaryCoords)

  // Sample 56 luminous waveform bars from the observed series (TARGET-UI_LOOK_AND_FEEL.png).
  const barCount = 56
  const bars = Array.from({ length: barCount }, (_, i) => {
    const t = i / (barCount - 1)
    const idx = Math.min(points.length - 1, Math.floor(t * (points.length - 1)))
    const nextIdx = Math.min(points.length - 1, idx + 1)
    const frac = t * (points.length - 1) - idx
    const val = secVals[idx] * (1 - frac) + secVals[nextIdx] * frac
    const norm = Math.max(0.22, Math.min(1, val / maxS))
    const modulation = 0.58 + 0.42 * Math.abs(Math.sin(i * 1.45 + 0.5))
    const barH = Math.max(14, Math.round(norm * modulation * 84))
    const x = padX + t * innerW
    return { x, barH }
  })

  const tickCount = Math.min(6, points.length)
  const ticks = Array.from({ length: tickCount }, (_, i) => points[Math.round((i / (tickCount - 1)) * (points.length - 1))].date)
  const last = coords.at(-1)!
  const lastSec = secondaryCoords.at(-1)!

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/60 bg-gradient-to-b from-[#bfa095]/32 via-[#c8aaa0]/26 to-[#b29085]/30 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
      {(netLabel || growthLabel) && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
          {netLabel && (
            <span className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-fg">
              {netLabel}
            </span>
          )}
          {growthLabel && (
            <span className="glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-accent">
              {growthLabel}
            </span>
          )}
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="h-44 w-full" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="wave-bar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="50%" stopColor="#fff9f5" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id="wave-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.02" />
          </linearGradient>
          <filter id="soft-lum" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Subtle luminous grid lines */}
        {[0.25, 0.5, 0.75].map((r) => (
          <line key={r} x1={padX} x2={W - padX} y1={padY + innerH * r} y2={padY + innerH * r} stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        ))}

        {/* Vertical luminous waveform bars (TARGET-UI_LOOK_AND_FEEL.png) */}
        {bars.map((b, i) => (
          <rect
            key={i}
            x={(b.x - 1.1).toFixed(1)}
            y={(H / 2 - b.barH / 2 - 4).toFixed(1)}
            width="2.2"
            height={b.barH}
            rx="1.1"
            fill="url(#wave-bar)"
          />
        ))}

        {/* Luminous area under primary curve */}
        <path
          d={`${primaryLine} L ${last.x.toFixed(1)} ${(H - 12).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(H - 12).toFixed(1)} Z`}
          fill="url(#wave-area)"
        />

        {/* Secondary fine light curve */}
        <path d={secondaryLine} fill="none" stroke="rgba(255, 250, 246, 0.65)" strokeWidth="1.5" strokeLinecap="round" />

        {/* Primary glowing trajectory curve */}
        <path d={primaryLine} fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" filter="url(#soft-lum)" />

        {/* Glowing terminal points */}
        <circle cx={last.x} cy={last.y} r="4.5" fill="#ffffff" filter="url(#soft-lum)" />
        <circle cx={lastSec.x} cy={lastSec.y} r="3" fill="rgba(255,255,255,0.8)" />
      </svg>

      <div className="mt-1 flex items-center justify-between px-2 text-[11px] tabular-nums text-muted">
        {ticks.map((d, i) => (
          <span key={`${d}-${i}`}>{shortDate(d)}</span>
        ))}
      </div>
    </div>
  )
}

/** Minimal vertical light-bar waveform glyph used in badges and status strips. */
export function MiniWave({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[2px] ${className}`} aria-hidden>
      {[5, 10, 14, 8, 12, 6].map((h, i) => (
        <span key={i} className="w-[1.5px] rounded-full bg-current opacity-80" style={{ height: `${h}px` }} />
      ))}
    </span>
  )
}
