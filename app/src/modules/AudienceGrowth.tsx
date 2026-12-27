'use client'

import { Trash2 } from 'lucide-react'
import { useContext, useMemo, useState } from 'react'
import { Badge, Button, Card, CardTitle, Checkbox, ConfirmButton, Field, Input, Mono, Notice, PageHeader, Select } from '../components/ui'
import FollowerTrend from './FollowerTrend'
import { figuresFor, headline, isStale, snapshotDate } from '../lib/audience'
import { Segmented } from '../components/fx'
import { cx } from '../lib/cx'
import { longDate, shortDate } from '../lib/dates'
import { RANGES, rangeStart, type Range } from '../lib/followerChart'
import { PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { fmt, per1k, periodChange, profileToFollow } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { remove, SnapshotFilesContext, upsert, useAppState, useToday } from '../lib/store'
import { dataAge, useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import TikTokStudio from './TikTokStudio'
import type { FollowerSnapshot, Platform } from '../lib/types'

export default function AudienceGrowth() {
  const s = useAppState()
  const tk = useTikTok()
  const snaps = useFollowerSnapshots()
  const [range, setRange] = useState<Range>('all')
  const to = useToday()
  const from = rangeStart(range, to)
  const age = dataAge(tk, to)
  const { problems } = useContext(SnapshotFilesContext)
  const published = useMemo(() => s.content.filter((c) => c.status === 'published'), [s.content])

  return (
    <>
      <PageHeader
        eyebrow="Audience Growth"
        title="Audience performance"
        right={
          <Segmented label="Time range" options={RANGES} value={range} onChange={setRange} />
        }
      >
        Every number shows its source and date. Platforms are never added together.
      </PageHeader>

      {problems.length > 0 && (
        <div className="mb-4">
          <Notice tone="warn">
            <p>Some snapshot files need a fix. Anything that could not be read stays UNKNOWN.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{problems.slice(0, 5).map((p) => <li key={p} className="break-words">{p}</li>)}</ul>
            {problems.length > 5 && <p className="mt-2">And {problems.length - 5} more.</p>}
          </Notice>
        </div>
      )}

      <FollowerTrend snaps={snaps} range={range} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        {PLATFORMS.map((p) => (
          <PlatformPanel key={p} platform={p} snaps={snaps} from={from} to={to} />
        ))}
      </div>

      {tk.exports?.length > 0 && (
        <details className="mt-4">
          <summary className="glass edge flex min-h-12 cursor-pointer items-center gap-3 rounded-3xl px-5 text-sm sm:px-6">TikTok export, day by day and per video <span className="ml-auto text-xs text-muted">{age ? `${age.stale ? 'Stale, ends' : 'Ends'} ${longDate(age.newest)}` : 'UNKNOWN'}</span></summary>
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

/** Each platform's own words for the same figure. */
const FIGURES = [['views', 'Views'], ['profileViews', 'Profile views'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['netFollowers', 'Net followers']] as const
const WORDS: Partial<Record<Platform, Partial<Record<(typeof FIGURES)[number][0], string>>>> = {
  x: { views: 'Impressions', profileViews: 'Profile visits', comments: 'Replies', shares: 'Reposts' },
  threads: { comments: 'Replies' },
}

function PlatformPanel({ platform, snaps, from, to }: { platform: Platform; snaps: FollowerSnapshot[]; from: string; to: string }) {
  const today = useToday()
  const h = useMemo(() => headline(snaps, platform, today), [snaps, platform, today])
  const f = useMemo(() => figuresFor(snaps, platform), [snaps, platform])
  const change = useMemo(() => periodChange(snaps, platform, from, to), [snaps, platform, from, to])
  const periods = f?.periods?.length ? f.periods : [null]
  return (
    <Card className="min-w-0">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h2 className="text-sm text-muted">{PLATFORM[platform]} followers</h2>
        {h.stale && <Badge>Stale</Badge>}
      </div>
      <div className={cx('mt-3', h.value == null ? 'unknown' : 'figure text-3xl xl:text-4xl')}>{h.value ?? UNKNOWN}</div>
      <p className="mt-1 text-xs text-faint">{h.note}</p>
      <div className="mt-4 space-y-5 border-t border-ink-600 pt-4">
        {f && !h.note.startsWith(snapshotDate(f)) && <p className="flex flex-wrap items-center gap-2 text-xs text-muted">Figures below: {snapshotDate(f)} · {f.source} {isStale(f.date, today) && !h.stale && <Badge>Stale</Badge>}</p>}
        <Figures rows={[['Following', f?.totals?.following], ...(f?.totals?.posts ? [['Posts', f.totals.posts] as const] : []), ...(platform === 'tiktok' || f?.totals?.likes ? [['Total likes', f?.totals?.likes] as const] : [])]} />
        {periods.map((p) => (
          <Figures key={p?.label ?? 'none'} title={p ? `${p.label}: ${shortDate(p.from)} to ${longDate(p.to)}` : 'Dated figures: none recorded'} rows={FIGURES.map(([k, label]) => [WORDS[platform]?.[k] ?? label, p?.values[k]])} />
        ))}
      </div>
      {change && <p className="mt-4 text-xs text-muted">{change.net >= 0 ? '+' : ''}{change.net} between the {shortDate(change.start.date)} and {shortDate(change.end.date)} snapshots{change.pct != null && ` (${fmt(change.pct)}%)`}</p>}
    </Card>
  )
}

/** Figures word for word: rounded numbers stay rounded, and a missing one says UNKNOWN. */
const Figures = ({ title, rows }: { title?: string; rows: (readonly [string, string | undefined])[] }) => (
  <section aria-label={title ?? 'Totals'}>
    {title && <h3 className="mb-2 text-xs font-medium text-muted">{title}</h3>}
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className={cx('mt-0.5', v ? 'figure text-lg' : 'text-sm text-faint')}>{v ?? UNKNOWN}</dd></div>)}
    </dl>
  </section>
)

function SnapshotForm({ snaps }: { snaps: FollowerSnapshot[] }) {
  const empty = { platform: 'tiktok' as Platform, date: useToday(), count: '', source: '', verified: false }
  const [f, setF] = useState(empty)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.count !== '' && Number.isFinite(Number(f.count)) && Number(f.count) >= 0 && f.source.trim()
  const sorted = useMemo(() => [...snaps].sort((a, b) => b.date.localeCompare(a.date)), [snaps])
  const [all, setAll] = useState(false)
  return (
    <Card className="mt-4">
      <CardTitle>Add a snapshot by hand</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">Snapshot files show up on their own. Use this only for a number no file covers.</p>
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
              <span className="w-16 tabular-nums">{x.count?.toLocaleString('en-US') ?? UNKNOWN}</span>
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
