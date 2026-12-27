import type { ChartConfiguration } from 'chart.js'
import type { ChartPoint, FollowerLine } from './audience'
import { addDays, longDate, shortDate } from './dates'

export const RANGES = [['7d', '7d'], ['28d', '28d'], ['all', 'All']] as const
export type Range = (typeof RANGES)[number][0]
/** The first day of a range, or empty for everything. */
export const rangeStart = (range: Range, today: string) => (range === 'all' ? '' : addDays(today, -parseInt(range, 10)))

const isoDay = (day: number) => (Number.isFinite(day) ? new Date(day * 86_400_000).toISOString().slice(0, 10) : '')
const wrap = (text: string, width = 34) => text.split(' ').reduce<string[]>((lines, word) => {
  const last = lines.at(-1)
  return last != null && last.length + word.length < width ? [...lines.slice(0, -1), `${last} ${word}`] : [...lines, word]
}, [])

type Spot = { x: number; y: number | null; point?: ChartPoint }

export function chartConfig(lines: FollowerLine[], platform: string, days: { from: number; to: number }, color: (name: string) => string): ChartConfiguration<'line', Spot[]> {
  const spot = (r: { raw: unknown }) => (r.raw as Spot).point
  return {
    type: 'line',
    data: {
      datasets: lines.map(({ reading, points }, i) => {
        const alone = (j: number) => !points[j - 1] && !points[j + 1]
        const nonNullCount = points.filter(Boolean).length
        const shade = color(i ? '--color-muted' : '--color-accent')
        return {
          label: reading,
          data: points.map((p, j): Spot => (p ? { x: p.day, y: p.count, point: p } : { x: points[j + 1]!.day, y: null })),
          borderColor: shade,
          backgroundColor: shade,
          borderWidth: 1.75,
          borderDash: i ? [4, 3] : [],
          spanGaps: false,
          clip: 8,
          pointRadius: points.map((_, j) => (alone(j) || nonNullCount <= 14 ? 3 : 0)),
          pointHoverRadius: 5,
          pointHitRadius: 16,
        }
      }),
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', axis: 'xy', intersect: false },
      scales: {
        x: {
          type: 'linear',
          min: days.from,
          max: days.to,
          border: { display: false },
          grid: { display: false },
          afterBuildTicks: (axis) => {
            axis.ticks = [...new Set([0, 1, 2, 3].map((i) => Math.round(days.from + ((days.to - days.from) * i) / 3)))].map((value) => ({ value }))
          },
          ticks: { autoSkip: false, maxRotation: 0, color: color('--color-faint'), callback: (v) => shortDate(isoDay(Number(v))) },
        },
        y: {
          grace: '12%',
          border: { display: false },
          grid: { color: color('--hairline') },
          ticks: { precision: 0, maxTicksLimit: 4, color: color('--color-faint'), callback: (v) => Number(v).toLocaleString('en-US') },
        },
      },
      plugins: {
        tooltip: {
          displayColors: false,
          padding: 10,
          backgroundColor: color('--color-ink-800'),
          borderColor: color('--color-ink-600'),
          borderWidth: 1,
          titleColor: color('--color-fg'),
          bodyColor: color('--color-muted'),
          callbacks: {
            title: ([item]) => (item && spot(item) ? longDate(spot(item)!.date) : ''),
            label: (item) => {
              const p = spot(item)
              return p ? [`${platform}: ${p.approx ? 'about ' : ''}${p.count.toLocaleString('en-US')} followers${item.dataset.label ? ` (${item.dataset.label})` : ''}`, ...wrap(`Source: ${p.source}`)] : ''
            },
          },
        },
      },
    },
  }
}
