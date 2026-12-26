'use client'

import { Chart, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js'
import { useEffect, useRef } from 'react'
import type { FollowerLine } from '../lib/audience'
import { chartConfig } from '../lib/followerChart'
import { useTheme } from '../lib/theme'

Chart.register(LineController, LineElement, PointElement, LinearScale, Tooltip)

/** Followers over time on one platform, drawn by Chart.js. The same numbers are listed as text next to it. */
export default function FollowerChart({ lines, platform, from, to, label }: { lines: FollowerLine[]; platform: string; from: number; to: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useTheme()
  useEffect(() => {
    const css = getComputedStyle(document.documentElement)
    Chart.defaults.font.family = css.getPropertyValue('--font-sans') || Chart.defaults.font.family
    const chart = new Chart(canvas.current!, chartConfig(lines, platform, { from, to }, (name) => css.getPropertyValue(name).trim()))
    return () => chart.destroy()
  }, [lines, platform, from, to, theme])
  return <div className="relative h-48 min-w-0"><canvas ref={canvas} role="img" aria-label={label} /></div>
}
