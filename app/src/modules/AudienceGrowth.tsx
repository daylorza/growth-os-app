'use client'

import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, Checkbox, ConfirmButton, Field, Input, Mono, PageHeader, Select } from '../components/ui'
import { addDays, daysBetween, shortDate } from '../lib/dates'
import { PLATFORM, PLATFORMS } from '../lib/labels'
import { fmt, latestSnapshot, periodChange, sortedSnapshots, sourcedSnapshot } from '../lib/metrics'
import { rawMetrics } from '../lib/engine'
import { nextId } from '../lib/rules'
import { remove, upsert, useAppState, useToday } from '../lib/store'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import TikTokStudio from './TikTokStudio'
import type { FollowerSnapshot, Platform } from '../lib/types'

const PERIODS = { '7': 'Last 7 days', '30': 'Last 30 days', campaign: 'Since campaign start' } as const
type Period = keyof typeof PERIODS

export default function AudienceGrowth() {
  const s = useAppState()
  const tk = useTikTok()
  const snaps = useFollowerSnapshots()
  const [period, setPeriod] = useState<Period>('7')
  const to = useToday()
  const from = period === 'campaign' ? s.settings.campaignStart : addDays(to, 1 - Number(period))
  const posts = s.content.flatMap(c => (c.targets ?? []).flatMap(t => {
    const m = t.metrics
    if (t.status !== 'sent' || !m?.values.length || !Number.isFinite(Date.parse(m.measuredAt))) return []
    return [{ id: c.id, title: c.title, platform: t.platform, date: m.measuredAt.slice(0,10), ...rawMetrics(m) }]
  }))
  const manual = s.content.filter(c => c.status === 'published' && !c.targets?.length && c.metrics.source?.trim()
    && c.metrics.source !== 'UNKNOWN' && c.metrics.measuredAt && Number.isFinite(Date.parse(c.metrics.measuredAt)))

  return (
    <>
      <PageHeader
        eyebrow="Audience Growth"
        title="Audience performance"
        right={
          <Select aria-label="Reporting period" options={PERIODS} value={period} onChange={setPeriod} className="w-auto!" />
        }
      >
        Engagement rate = (likes + comments + shares) / views x 100%. Buffer reactions represent likes. Missing inputs stay UNKNOWN.
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-3">
        {PLATFORMS.map((p) => (
          <PlatformPanel key={p} platform={p} snaps={snaps} from={from} to={to} />
        ))}
      </div>

      <TikTokStudio tk={tk} />

      <SnapshotForm snaps={s.snapshots} />

      <section className="mt-6">
        {!posts.length && !manual.length && <p className="text-sm">No dated post measurements yet.</p>}
        {posts.map(p => <Card key={`${p.id}-${p.platform}`} className="mt-3">
          <CardTitle>{PLATFORM[p.platform]} / {p.id} / {p.title}</CardTitle>
          <p>Views {fmt(p.views)} / Impressions {fmt(p.impressions)} / Likes {fmt(p.likes)} / Comments {fmt(p.comments)} / Shares {fmt(p.shares)} / Engagement {p.rate == null ? 'UNKNOWN' : `${fmt(p.rate)}%`}</p>
          <small>Buffer metrics / {p.date} / {daysBetween(p.date,to)}d old</small>
        </Card>)}
        {manual.map(c => <Card key={c.id} className="mt-3">
          <CardTitle>{PLATFORM[c.platform]} / {c.id} / {c.title}</CardTitle>
          <p>{c.platform === 'x' ? 'Impressions' : 'Views'} {fmt(c.metrics.views)} / Comments {fmt(c.metrics.comments)} / Shares {fmt(c.metrics.shares)}</p>
          <small>Snapshot / {c.metrics.source} / {c.metrics.measuredAt} / {daysBetween(c.metrics.measuredAt!,to)}d old</small>
        </Card>)}
      </section>
    </>
  )
}

function PlatformPanel({ platform, snaps, from, to }: { platform: Platform; snaps: FollowerSnapshot[]; from: string; to: string }) {
  const latest = latestSnapshot(snaps, platform)
  if (!latest) return <p className="py-2 text-sm">{PLATFORM[platform]} / No snapshot yet</p>
  const change = periodChange(snaps, platform, from, to)
  const series = sortedSnapshots(snaps, platform).filter((s) => s.date >= from && s.date <= to)
  return (
    <Card>
      <div className="flex items-start justify-between">
        <h2 className="text-sm text-muted">{PLATFORM[platform]} followers</h2>
        {latest && <Badge tone={latest.verified ? 'ok' : 'warn'}>{latest.verified ? 'Verified' : 'Unverified'}</Badge>}
      </div>
      <div className="mt-3 text-3xl font-semibold tabular-nums xl:text-4xl">{latest ? latest.count.toLocaleString('en-US') : 'UNKNOWN'}</div>
      <p className="mt-1 text-xs text-faint">{latest ? `Snapshot / ${latest.source} / ${latest.date} / ${daysBetween(latest.date,to)}d old` : 'No snapshot recorded'}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-ink-600 pt-4 text-sm">
        <div>
          <dt className="text-xs text-muted">Net followers</dt>
          <dd className="tabular-nums">{change ? (change.net >= 0 ? `+${change.net}` : change.net) : 'UNKNOWN'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Growth</dt>
          <dd className="tabular-nums">{change?.pct != null ? `${fmt(change.pct)}%` : 'UNKNOWN'}</dd>
        </div>
      </dl>
      {change && <small>Snapshots / {change.start.date} to {change.end.date}</small>}
      {!change && <p className="mt-2 text-xs text-faint">Needs two snapshots inside this period.</p>}
      {change && !change.verified && <p className="mt-2 text-xs text-warn">Includes unverified snapshots.</p>}
      {series.length >= 2 && (
        <div className="mt-4 border-t border-ink-600 pt-4">
          <div className="flex flex-wrap justify-between gap-1 text-xs text-muted">
            <span>Follower trend</span>
            <span>{shortDate(series[0].date)}–{shortDate(series[series.length - 1].date)} · {series.length} snapshots</span>
          </div>
          <Sparkline points={series.map((x) => x.count)} />
          <p className="mt-1 text-xs text-faint">Snapshots are equally spaced; the vertical scale fits the values shown.</p>
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer hover:text-fg">View trend data</summary>
            <ul className="mt-2 space-y-1 tabular-nums">
              {series.map((point) => <li key={point.id}>{point.date}: {point.count.toLocaleString('en-US')} · {point.source} · {point.verified ? 'Verified' : 'Unverified'}</li>)}
            </ul>
          </details>
        </div>
      )}
    </Card>
  )
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null
  const w = 300
  const h = 48
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const d = points
    .map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((v - min) / span) * (h - 4) - 2).toFixed(1)}`)
    .join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 h-12 w-full" preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function SnapshotForm({ snaps }: { snaps: FollowerSnapshot[] }) {
  const empty = { platform: 'tiktok' as Platform, date: useToday(), count: '', source: '', verified: false }
  const [f, setF] = useState(empty)
  const valid = f.date && f.date <= empty.date && f.count !== '' && Number.isSafeInteger(Number(f.count)) && Number(f.count) >= 0 && f.source.trim() && f.source.trim().toUpperCase() !== 'UNKNOWN'
  const sorted = [...snaps].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <Card className="mt-4">
      <CardTitle>Manual follower snapshots</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">TikTok follower history comes from exports automatically. Record X, or anything an export doesn't cover, here.</p>
      <form
        className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[8rem_10rem_8rem_1fr_auto_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          upsert('snapshots', { id: nextId('S', snaps), platform: f.platform, date: f.date, count: Number(f.count), source: f.source.trim(), verified: f.verified })
          setF(empty)
        }}
      >
        <Field label="Platform">{(id) => <Select id={id} options={PLATFORM} value={f.platform} onChange={(platform) => setF({ ...f, platform })} />}</Field>
        <Field label="Date">{(id) => <Input id={id} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Followers">{(id) => <Input id={id} type="number" min={0} value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} />}</Field>
        <Field label="Source">{(id) => <Input id={id} placeholder="e.g. TikTok analytics screenshot" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />}</Field>
        <div className="pb-2"><Checkbox checked={f.verified} onChange={(verified) => setF({ ...f, verified })} label="Verified" strike={false} /></div>
        <Button type="submit" variant="primary" disabled={!valid}>Record</Button>
      </form>
      {sorted.length > 0 && (
        <ul className="mt-5 divide-y divide-ink-700 text-sm">
          {sorted.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-32 flex-1">
                {PLATFORM[x.platform]} / {sourcedSnapshot(x, empty.date) ? x.count.toLocaleString('en-US') : 'UNKNOWN'}
                <small className="block break-words">{x.source || 'UNKNOWN'} / <Mono>{x.date}</Mono></small>
              </div>
              <Badge tone={x.verified ? 'ok' : 'warn'}>{x.verified ? 'Verified' : 'Unverified'}</Badge>
              <ConfirmButton variant="ghost" size="sm" aria-label="Delete snapshot" message="Delete this snapshot?" onConfirm={() => remove('snapshots', x.id)}>
                <Trash2 size={14} />
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
