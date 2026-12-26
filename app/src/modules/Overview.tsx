'use client'

import { CHECKPOINT_LABEL, hookWinner } from '@growth-os/contracts/dist/src/engine'
import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Composer } from '../components/Composer'
import { NeedsYou, Segmented } from '../components/fx'
import { Dial, LightLine, Waveform } from '../components/Light'
import { WaitingList } from '../components/Shell'
import { Button, Card, CardTitle, Checkbox, Empty, Input } from '../components/ui'
import { velocity } from '../lib/audience'
import { cx } from '../lib/cx'
import { PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { nextId } from '../lib/rules'
import { sinceYesterday } from '../lib/since'
import { patch, upsert, useAppState, useToday } from '../lib/store'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import type { Checkpoint, Platform } from '../lib/types'
import { useNow } from '../lib/useNow'
import { KIND_LABEL, unknownBriefFields, waitingOn } from '../lib/waiting'
import { WeekQueue } from './WeekQueue'

export type Filter = Platform | 'all'
const num = (v: number | null, digits = 0) => (v == null ? UNKNOWN : v.toLocaleString('en-US', { maximumFractionDigits: digits }))
const signed = (v: number | null, digits = 0) => (v == null ? UNKNOWN : `${v > 0 ? '+' : ''}${num(v, digits)}`)

export function PlatformPills({ value, onChange, all = true }: { value: Filter; onChange: (f: Filter) => void; all?: boolean }) {
  return <Segmented label="Platform" value={value} onChange={onChange} options={[...(all ? [['all', 'All'] as const] : []), ...PLATFORMS.map((p) => [p, PLATFORM[p]] as const)]} />
}

export default function Overview() {
  const s = useAppState()
  const [filter, setFilter] = useState<Filter>('all')
  const now = useNow()
  const platform = filter === 'all' ? 'tiktok' : filter
  const waiting = waitingOn(s, now ?? 0).filter((w) => filter === 'all' || !w.platform || w.platform === filter)

  return (
    <>
      <section aria-labelledby="overview-title" className="pt-6 pb-10 sm:pt-12 sm:pb-14">
        <h1 id="overview-title" className="mb-7 text-center text-[2rem] leading-[1.08] tracking-[-0.035em] text-balance sm:text-[2.75rem]">What are we making next, {s.profile.creatorName}?</h1>
        <Composer />
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="text-lg">Mission Control</h2>
        <div className="sm:ml-auto"><PlatformPills value={filter} onChange={setFilter} /></div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <WaitingPanel waiting={waiting} />
        <div className="flex min-w-0 flex-col gap-4">
          <Velocity platform={platform} picked={filter !== 'all'} />
          <SincePanel filter={filter} now={now} />
        </div>
      </div>

      <WeekQueue platform={filter} className="mt-4" />
      <div className="mt-4"><HookPanel platform={platform} /></div>
    </>
  )
}

/** One platform's audience: followers, the last 28 days, and the milestone. Never a sum across platforms. */
function Velocity({ platform, picked }: { platform: Platform; picked: boolean }) {
  const s = useAppState()
  const snaps = useFollowerSnapshots()
  const tk = useTikTok()
  const v = velocity(platform, snaps, tk, useToday(), s.settings.tiktokGoal)
  const name = PLATFORM[platform]
  const goal = s.settings.tiktokGoal.toLocaleString('en-US')
  const seen = v.wave.filter((p) => p.value != null)
  const stat = (label: string, value: string) => (
    <div key={label}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cx('mt-1', value === UNKNOWN ? 'unknown' : 'figure text-xl')}>{value}</dd>
    </div>
  )

  return (
    <section aria-label={`Audience velocity, ${name}`} className="glass edge rounded-3xl p-2">
      <div className="flex items-center gap-4 px-4 pt-4 sm:px-5" aria-live="polite">
        <div className="min-w-0 flex-1">
          <h2 className="text-[0.9375rem]">{name} followers</h2>
          <p className={cx('mt-2', v.followers == null ? 'unknown' : 'figure text-5xl sm:text-6xl')}>{num(v.followers)}</p>
          <p className="mt-2 text-xs text-muted">{v.followersNote}{!picked && '. Pick a platform above to switch.'}</p>
        </div>
        {platform === 'tiktok' && (
          <div className="flex shrink-0 flex-col items-center gap-1.5">
            <Dial pct={v.progress?.pct ?? null} label={`Progress to ${goal} TikTok followers`}>{v.progress ? `${Math.round(v.progress.pct)}%` : '?'}</Dial>
            <p className="text-xs text-muted">{v.progress ? `${v.progress.remaining.toLocaleString('en-US')} to ${goal}` : `Goal ${goal}`}</p>
          </div>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-4 pt-6 pb-5 sm:grid-cols-4 sm:px-5">
        {stat(v.viewsTo ? `Views, 28 days to ${v.viewsTo}` : 'Views, 28 days', num(v.views28d))}
        {stat('Engagement rate', v.engagementRate == null ? UNKNOWN : `${num(v.engagementRate, 1)}%`)}
        {stat(v.netTo ? `Net, 28 days to ${v.netTo}` : 'Net, 28 days', signed(v.net))}
        {stat(v.netTo ? `Growth, 28 days to ${v.netTo}` : 'Growth, 28 days', v.growth == null ? UNKNOWN : `${signed(v.growth, 1)}%`)}
      </dl>
      <div className="well rounded-2xl p-4 sm:p-5">
        <div className="relative h-36">
          <Waveform points={v.wave} className="h-full" summary={seen.length ? `${v.waveLabel}, ${name}: ${seen[0].label} to ${seen.at(-1)!.label}, ${seen.length} days` : `${v.waveLabel}, ${name}: ${UNKNOWN}`} />
          {!seen.length && <p className="absolute inset-x-0 top-1/2 text-center text-sm text-muted">{UNKNOWN}. Record a {name} snapshot to fill this in.</p>}
        </div>
        {seen.length > 0 && <div className="mt-3 flex justify-between text-xs text-muted tabular-nums" aria-hidden><span>{v.wave[0].label}</span><span>{v.wave.at(-1)!.label}</span></div>}
        <p className="mt-3 text-xs text-muted">{v.waveLabel}</p>
        {seen.length > 0 && (
          <details className="mt-2 text-xs">
            <summary className="w-fit py-1">Exact values</summary>
            <ul className="mt-2 grid max-h-48 grid-cols-2 gap-x-6 gap-y-1 overflow-y-auto tabular-nums sm:grid-cols-4" tabIndex={0}>
              {v.wave.map((p) => <li key={p.label}>{p.label}: {p.value == null ? UNKNOWN : p.value.toLocaleString('en-US')}</li>)}
            </ul>
          </details>
        )}
      </div>
    </section>
  )
}

const FIRST = 4

function WaitingPanel({ waiting }: { waiting: ReturnType<typeof waitingOn> }) {
  const s = useAppState()
  const t = useToday()
  const [all, setAll] = useState(false)
  const [first, ...rest] = waiting
  const [newTask, setNewTask] = useState('')
  const todays = s.tasks.filter((x) => x.date === t)
  const overdue = s.tasks.filter((x) => x.date < t && !x.done).length
  const unknowns = unknownBriefFields(s).length

  return (
    <Card className="min-w-0">
      <CardTitle right={<span className="figure text-xl">{waiting.length}</span>}>Waiting on {s.profile.creatorName}</CardTitle>
      {first ? (
        <NeedsYou>
          <Link href={first.href} className="well block rounded-2xl p-4 transition-colors hover:bg-fg/4">
            <span className="block text-xs text-muted">Next: {KIND_LABEL[first.kind]}</span>
            <span className="mt-1.5 line-clamp-2 text-lg leading-snug font-medium tracking-tight">{first.title}</span>
            <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{first.detail}</span>
            <span className="btn-primary mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-full px-4.5 text-sm">Review it <ArrowRight size={15} aria-hidden /></span>
          </Link>
        </NeedsYou>
      ) : (
        <p className="text-sm">Nothing is waiting. You're clear.</p>
      )}
      {rest.length > 0 && <div className="mt-5"><WaitingList items={all ? rest : rest.slice(0, FIRST)} /></div>}
      {rest.length > FIRST && (
        <Button size="sm" variant="ghost" className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${waiting.length}`}</Button>
      )}
      {unknowns > 0 && (
        <Link href="/settings" className="mt-3 flex min-h-9 items-center justify-between gap-3 text-sm hover:underline">
          {unknowns} brief field{unknowns === 1 ? '' : 's'} still {UNKNOWN} <ArrowRight size={15} aria-hidden />
        </Link>
      )}

      <h3 className="mt-6 mb-3 border-t border-ink-700 pt-5 text-[0.9375rem] font-medium tracking-tight">Today's priorities</h3>
      {todays.length === 0 && <p className="mb-3 text-sm">Nothing planned for today. Add one small thing.</p>}
      <ul className="flex flex-col gap-3">
        {todays.map((x) => (
          <li key={x.id}><Checkbox checked={x.done} onChange={(done) => patch('tasks', x.id, { done })} label={x.title} /></li>
        ))}
      </ul>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!newTask.trim()) return
          upsert('tasks', { id: nextId('T', s.tasks), title: newTask.trim(), owner: 'creator', date: t, done: false, nextSmallestAction: '' })
          setNewTask('')
        }}
      >
        <Input value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder="Add a priority for today" aria-label="New priority" />
        <Button type="submit" disabled={!newTask.trim()}>Add</Button>
      </form>
      {overdue > 0 && <p className="mt-3 text-xs">{overdue} earlier task{overdue > 1 ? 's' : ''} still open. <Link className="underline underline-offset-2" href="/goals">Pick the smallest next step</Link></p>}
    </Card>
  )
}

export function CheckpointPicker({ value, onChange }: { value: Checkpoint; onChange: (c: Checkpoint) => void }) {
  return <Segmented size="sm" label="Post age" value={value} onChange={onChange} options={(Object.keys(CHECKPOINT_LABEL) as Checkpoint[]).map((c) => [c, CHECKPOINT_LABEL[c]] as const)} />
}

function HookPanel({ platform }: { platform: Platform }) {
  const s = useAppState()
  const [checkpoint, setCheckpoint] = useState<Checkpoint>('h24')
  const w = hookWinner(s.content, platform, checkpoint)
  const best = w.rows[0]
  const trend = [...w.rows].filter((r) => r.reach != null).sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
  const impressions = w.rows.flatMap((r) => (r.impressions == null ? [] : [r.impressions]))
  const stats: [string, string, (number | null)[]][] = [
    ['Best hook score', best?.score == null ? UNKNOWN : num(best.score), trend.map((r) => r.score)],
    ['Its engagement', best?.engagementRate == null ? UNKNOWN : `${num(best.engagementRate, 1)}%`, trend.map((r) => r.engagementRate)],
    ['Its velocity', best?.velocity == null ? UNKNOWN : `${num(best.velocity, 1)}x`, trend.map((r) => r.velocity)],
    ['Reported impressions', impressions.length ? num(impressions.reduce((a, b) => a + b, 0)) : UNKNOWN, trend.map((r) => r.impressions)],
  ]
  return (
    <Card className="min-w-0">
      <CardTitle right={<CheckpointPicker value={checkpoint} onChange={setCheckpoint} />}>Viral hooks, {PLATFORM[platform]}</CardTitle>
      <p className="mb-5 max-w-2xl text-sm leading-relaxed">{w.answer}</p>
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
        {stats.map(([label, value, points]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={cx('mt-1', value === UNKNOWN ? 'unknown' : 'figure text-2xl')}>{value}</dd>
            <LightLine points={points.filter((x) => x != null)} className="mt-2 h-7" />
          </div>
        ))}
      </dl>
      <HookTable rows={w.rows.slice(0, 5)} />
      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
        <Link href="/intelligence" className="inline-flex min-h-9 items-center gap-2 underline-offset-4 hover:underline">All hooks and the next brief <ArrowRight size={14} /></Link>
        <span className="text-muted">Score: share of your posts it beat at the same age. Velocity: reach against your median.</span>
      </div>
    </Card>
  )
}

export function HookTable({ rows }: { rows: ReturnType<typeof hookWinner>['rows'] }) {
  if (!rows.length) return <Empty title="No measured posts at this age yet">Buffer reports numbers about a day after a post goes live.</Empty>
  return (
    <div className="overflow-x-auto" role="region" aria-label="Top hooks, scroll horizontally for more columns" tabIndex={0}>
      <table className="w-full min-w-[34rem] text-left text-sm">
        <thead>
          <tr className="border-b border-fg/30 text-xs">
            {['Hook', 'Format', 'Score', 'Reach', 'Engagement'].map((h, i) => <th key={h} scope="col" className={cx('py-2 pr-4 font-normal', i > 1 && 'text-right last:pr-0')}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.contentItemId} className="border-b border-fg/12 last:border-0">
              <td className="max-w-72 py-2.5 pr-4"><Link href={`/studio?run=${encodeURIComponent(r.contentItemId)}`} className="line-clamp-2 py-1 leading-snug underline-offset-4 hover:underline">{r.hook || r.title || 'Untitled'}</Link></td>
              <td className="py-2.5 pr-4 text-xs capitalize">{r.kind ?? 'Hook not set'}</td>
              <td className="py-2.5 pr-4 text-right tabular-nums">{num(r.score)}</td>
              <td className="py-2.5 pr-4 text-right tabular-nums">{num(r.reach)}</td>
              <td className="py-2.5 text-right tabular-nums">{r.engagementRate == null ? UNKNOWN : `${num(r.engagementRate, 1)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SincePanel({ filter, now }: { filter: Filter; now: number | null }) {
  const s = useAppState()
  const tk = useTikTok()
  const news = now == null ? [] : sinceYesterday(s, tk, now, filter)
  return (
    <Card className="min-w-0">
      <CardTitle>Since yesterday</CardTitle>
      {news.length ? (
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {news.slice(0, 8).map((x) => (
            <li key={x.key} className="border-t border-fg/15">
              <Link href={x.href} className="block rounded-xl px-2 py-3 hover:bg-fg/6">
                <span className="block text-sm">{x.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">{x.meaning}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Nothing new since yesterday">New post numbers, campaign DMs and coupon redemptions show up here.</Empty>
      )}
    </Card>
  )
}
