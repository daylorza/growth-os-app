'use client'

import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, Checkbox, ConfirmButton, Field, Input, Mono, PageHeader, Select } from '../components/ui'
import { LightLine } from '../components/Light'
import { headline, snapshotDate } from '../lib/audience'
import { cx } from '../lib/cx'
import { addDays, longDate, shortDate } from '../lib/dates'
import { PLATFORM, PLATFORMS } from '../lib/labels'
import { comparableSnapshots, fmt, latestSnapshot, per1k, periodChange, profileToFollow, sortedSnapshots } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { remove, upsert, useAppState, useToday } from '../lib/store'
import { dataAge, useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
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
  const from = period === 'campaign' ? s.settings.campaignStart : addDays(to, -Number(period))
  const age = dataAge(tk, to)
  const published = s.content.filter((c) => c.status === 'published')

  return (
    <>
      <PageHeader
        eyebrow="Audience Growth"
        title="Audience performance"
        right={
          <Select aria-label="Reporting period" options={PERIODS} value={period} onChange={setPeriod} className="w-auto!" />
        }
      >
        Every number shows its source and date. Platforms are never added together.
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-3">
        {PLATFORMS.map((p) => (
          <PlatformPanel key={p} platform={p} snaps={snaps} from={from} to={to} />
        ))}
      </div>

      <Reported snaps={snaps} />

      {tk.exports?.length > 0 && (
        <details className="mt-4">
          <summary className="glass edge flex min-h-12 cursor-pointer items-center gap-3 rounded-3xl px-5 text-sm sm:px-6">TikTok export, day by day and per video <span className="ml-auto text-xs text-muted">{age ? `Ends ${longDate(age.newest)}` : 'UNKNOWN'}</span></summary>
          <TikTokStudio tk={tk} />
        </details>
      )}

      <SnapshotForm snaps={s.snapshots} />

      {published.length > 0 && (
        <Card className="mt-4">
          <CardTitle>Post performance</CardTitle>
          <div className="-mx-5 overflow-x-auto" role="region" aria-label="Post performance table, scroll horizontally for more columns" tabIndex={0}>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-ink-600">
                  {['ID', 'Post', 'Platform', 'Age (h)', 'Views / impr.', 'Shares / 1k', 'Follows / 1k', 'Profile → follow', 'Source'].map((h) => (
                    <th key={h} className="px-5 py-2 font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {published.map((c) => {
                  const m = c.metrics
                  return (
                    <tr key={c.id} className="border-b border-ink-700 last:border-0">
                      <td className="px-5 py-2"><Mono>{c.id}</Mono></td>
                      <td className="px-5 py-2">
                        {c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="hover:text-accent">{c.title || 'Untitled'}</a> : c.title}
                      </td>
                      <td className="px-5 py-2">{PLATFORM[c.platform]}</td>
                      <td className="px-5 py-2 tabular-nums">{fmt(m.ageHours, 0)}</td>
                      <td className="px-5 py-2 tabular-nums">{fmt(m.views, 0)}</td>
                      <td className="px-5 py-2 tabular-nums">{fmt(per1k(m.shares, m.views))}</td>
                      <td className="px-5 py-2 tabular-nums">{fmt(per1k(m.follows, m.views))}</td>
                      <td className="px-5 py-2 tabular-nums">
                        {m.sameCohort ? `${fmt(profileToFollow(m.follows, m.profileVisits, true))}%` : 'UNKNOWN'}
                      </td>
                      <td className="px-5 py-2 text-xs text-muted">{m.source || 'UNKNOWN'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-xs text-faint">Compare similar formats at similar ages against your own baseline. One viral post is a clue, not proof.</p>
        </Card>
      )}
    </>
  )
}

function PlatformPanel({ platform, snaps, from, to }: { platform: Platform; snaps: FollowerSnapshot[]; from: string; to: string }) {
  const latest = latestSnapshot(snaps, platform)
  const h = headline(snaps, platform, useToday())
  const change = periodChange(snaps, platform, from, to)
  const series = comparableSnapshots(snaps, platform).filter((s) => s.date >= from && s.date <= to)
  return (
    <Card>
      <div className="flex items-start justify-between">
        <h2 className="text-sm text-muted">{PLATFORM[platform]} followers</h2>
        {h.stale ? <Badge tone="warn">Stale</Badge> : latest && <Badge tone={latest.verified ? 'ok' : 'warn'}>{latest.verified ? 'Verified' : 'Unverified'}</Badge>}
      </div>
      <div className={cx('mt-3', h.value == null ? 'unknown' : 'figure text-3xl xl:text-4xl')}>{h.value ?? 'UNKNOWN'}</div>
      <p className="mt-1 text-xs text-faint">{h.note}</p>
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
      {!change && <p className="mt-2 text-xs text-faint">Needs two snapshots inside this period.</p>}
      {change && !change.verified && <p className="mt-2 text-xs text-warn">Includes unverified snapshots.</p>}
      {series.length >= 2 && (
        <div className="mt-4 border-t border-ink-600 pt-4">
          <div className="flex flex-wrap justify-between gap-1 text-xs text-muted">
            <span>Follower trend</span>
            <span>{shortDate(series[0].date)} to {shortDate(series[series.length - 1].date)} · {series.length} snapshots</span>
          </div>
          <LightLine points={series.map((x) => x.count)} className="mt-3 h-12" />
          <p className="mt-1 text-xs text-faint">Snapshots are equally spaced; the vertical scale fits the values shown.</p>
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer hover:text-fg">View trend data</summary>
            <ul className="mt-2 space-y-1 tabular-nums">
              {series.map((point) => <li key={point.id}>{point.date}: {point.count.toLocaleString('en-US')} · {point.verified ? 'Verified' : 'Unverified'}</li>)}
            </ul>
          </details>
        </div>
      )}
    </Card>
  )
}

/** Totals and period figures the platform displayed, word for word: rounded numbers stay rounded. */
function Reported({ snaps }: { snaps: FollowerSnapshot[] }) {
  return PLATFORMS.map((p) => {
    const s = sortedSnapshots(snaps, p).findLast((x) => x.periods?.length)
    return s && (
      <Card key={p} className="mt-4">
        <CardTitle right={<span className="text-xs text-muted">{s.source}, {snapshotDate(s)}</span>}>{PLATFORM[p]}, as reported</CardTitle>
        <div className="grid gap-6 md:grid-cols-2">
          {s.totals && <Figures title="Totals" values={{ Followers: s.count.toLocaleString('en-US'), ...s.totals }} />}
          {s.periods!.map((x) => <Figures key={x.label} title={`${x.label}: ${shortDate(x.from)} to ${longDate(x.to)}`} values={x.values} />)}
        </div>
      </Card>
    )
  })
}

const Figures = ({ title, values }: { title: string; values: Record<string, string> }) => (
  <section aria-label={title}>
    <h3 className="mb-3 text-xs font-medium text-muted">{title}</h3>
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
      {Object.entries(values).map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="figure mt-1 text-xl">{v}</dd></div>)}
    </dl>
  </section>
)

function SnapshotForm({ snaps }: { snaps: FollowerSnapshot[] }) {
  const empty = { platform: 'tiktok' as Platform, date: useToday(), count: '', source: '', verified: false }
  const [f, setF] = useState(empty)
  const valid = f.count !== '' && Number(f.count) >= 0 && f.source.trim()
  const sorted = [...snaps].sort((a, b) => b.date.localeCompare(a.date))
  const [all, setAll] = useState(false)
  return (
    <Card className="mt-4">
      <CardTitle>Add a snapshot by hand</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">TikTok follower history comes from exports automatically. Record X, or anything an export doesn't cover, here.</p>
      <form
        className="grid grid-cols-[minmax(0,1fr)] items-end gap-3 sm:grid-cols-2 xl:grid-cols-[8rem_10rem_8rem_1fr_auto_auto]"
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
          {(all ? sorted : sorted.slice(0, 8)).map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 sm:flex-nowrap">
              <Mono>{x.date}</Mono>
              <span className="w-14">{PLATFORM[x.platform]}</span>
              <span className="w-16 tabular-nums">{x.count.toLocaleString('en-US')}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{x.source}</span>
              <Badge tone={x.verified ? 'ok' : 'warn'}>{x.verified ? 'Verified' : 'Unverified'}</Badge>
              <ConfirmButton variant="ghost" size="sm" aria-label="Delete snapshot" message="Delete this snapshot?" onConfirm={() => remove('snapshots', x.id)}>
                <Trash2 size={14} />
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {sorted.length > 8 && <Button size="sm" variant="ghost" className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${sorted.length}`}</Button>}
    </Card>
  )
}
