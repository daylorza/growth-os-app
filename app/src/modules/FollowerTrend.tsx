'use client'

import dynamic from 'next/dynamic'
import { useMemo } from 'react'
import { Badge, Card, CardTitle } from '../components/ui'
import { dayNumber, followerLines, headline, isStale } from '../lib/audience'
import { longDate, shortDate } from '../lib/dates'
import { rangeStart, type Range } from '../lib/followerChart'
import { PLATFORM, PLATFORMS } from '../lib/labels'
import { sortedSnapshots } from '../lib/metrics'
import { useToday } from '../lib/store'
import type { FollowerSnapshot, Platform } from '../lib/types'

const FollowerChart = dynamic(() => import('../components/FollowerChart'), { ssr: false, loading: () => <div className="h-48" /> })

const WITHIN: Record<Range, string> = { '7d': ' in the last 7 days', '28d': ' in the last 28 days', all: '' }

/** One small chart per platform, on the same dates. Platforms are never added together or drawn on one scale. */
export default function FollowerTrend({ snaps, range }: { snaps: FollowerSnapshot[]; range: Range }) {
  const today = useToday()
  const first = useMemo(() => PLATFORMS.filter((p) => followerLines(snaps, p).days >= 2).flatMap((p) => sortedSnapshots(snaps, p).find((s) => !s.dateLabel)?.date ?? []).sort()[0], [snaps])
  return (
    <Card>
      <CardTitle>Followers over time</CardTitle>
      <p className="-mt-2 text-sm text-muted">A point is a day with a snapshot. Days without one stay empty.</p>
      <div className="mt-5 grid gap-x-8 gap-y-8 lg:grid-cols-3">
        {PLATFORMS.map((p) => <PlatformTrend key={p} platform={p} snaps={snaps} range={range} from={rangeStart(range, today) || first || today} today={today} />)}
      </div>
    </Card>
  )
}

function PlatformTrend({ platform, snaps, range, from, today }: { platform: Platform; snaps: FollowerSnapshot[]; range: Range; from: string; today: string }) {
  const { lines, days, undated } = useMemo(() => followerLines(snaps, platform, rangeStart(range, today)), [snaps, platform, range, today])
  const name = PLATFORM[platform]
  const points = lines.flatMap((l) => l.points.flatMap((p) => (p ? [{ ...p, reading: l.reading }] : []))).sort((a, b) => a.date.localeCompare(b.date))
  const last = points.at(-1)
  const newest = sortedSnapshots(snaps, platform).at(-1)
  const h = headline(snaps, platform, today)
  const stale = !!newest && isStale(newest.date, today)
  return (
    <section aria-label={`${name} followers over time`} className="min-w-0">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{name}</h3>
        {stale && <Badge>Stale</Badge>}
      </div>
      {days < 2 || !last ? (
        <div className="mt-3 grid h-48 content-center gap-1 rounded-2xl border border-dashed border-ink-600 px-5 text-sm">
          <p>{days ? 'One day with a snapshot' : 'No dated snapshots'}{WITHIN[range]}.</p>
          <p className="text-xs leading-relaxed text-muted">The chart starts with the second day.{newest ? ` Latest: ${h.value ? `${h.value}, ` : ''}${h.note}.` : ''}</p>
        </div>
      ) : (
        <>
          <div className="mt-3">
            <FollowerChart lines={lines} platform={name} from={Math.min(dayNumber(from), dayNumber(points[0].date))} to={Math.max(dayNumber(today), dayNumber(last.date))} label={`${name} followers, ${days} days with a snapshot, ${longDate(points[0].date)} to ${longDate(last.date)}. The numbers are listed below.`} />
          </div>
          <p className="mt-2 text-xs text-muted">{days} days with a snapshot. {stale ? 'Stale, the line ends' : 'Ends'} {longDate(last.date)}.</p>
          {lines.length > 1 && <p className="mt-1 text-xs text-muted">{lines.map((l, i) => `${i ? 'Dashed' : 'Solid'}: ${l.reading || 'reading not named'}`).join('. ')}.</p>}
          <details className="mt-2 text-xs text-muted">
            <summary className="hover:text-fg">Show the numbers</summary>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto tabular-nums" tabIndex={0} aria-label={`${name} snapshots`}>
              {points.toReversed().map((p) => <li key={`${p.date}-${p.count}-${p.reading}`}>{shortDate(p.date)}: {p.approx ? 'about ' : ''}{p.count.toLocaleString('en-US')}{p.reading && ` (${p.reading})`} · {p.source}</li>)}
            </ul>
          </details>
        </>
      )}
      {days >= 2 && undated.map((s) => <p key={s.id} className="mt-2 text-xs text-muted">Not drawn: {s.approx ? 'about ' : ''}{s.count!.toLocaleString('en-US')} from {s.dateLabel}, because only the month is known.</p>)}
    </section>
  )
}
