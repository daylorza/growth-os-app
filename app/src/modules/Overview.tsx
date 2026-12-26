'use client'

import { CHECKPOINT_LABEL, hookWinner } from '@growth-os/contracts/dist/src/engine'
import { ArrowRight, Play, SkipBack, SkipForward } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Dial, LightLine, Orb, Waveform } from '../components/Light'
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
import { unknownBriefFields, waitingOn } from '../lib/waiting'
import { WeekQueue } from './WeekQueue'

export type Filter = Platform | 'all'
const num = (v: number | null, digits = 0) => (v == null ? UNKNOWN : v.toLocaleString('en-US', { maximumFractionDigits: digits }))
const signed = (v: number | null, digits = 0) => (v == null ? UNKNOWN : `${v > 0 ? '+' : ''}${num(v, digits)}`)

export function PlatformPills({ value, onChange, all = true }: { value: Filter; onChange: (f: Filter) => void; all?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Platform">
      {([...(all ? ['all' as const] : []), ...PLATFORMS]).map((p) => (
        <button key={p} type="button" aria-pressed={value === p} onClick={() => onChange(p)} className={cx('min-h-9 rounded-full px-4 text-sm transition-colors', value === p ? 'edge edge-bright bg-fg/7' : 'ring-1 ring-inset ring-fg/30 hover:bg-fg/8')}>
          {p === 'all' ? 'All' : PLATFORM[p]}
        </button>
      ))}
    </div>
  )
}

export default function Overview() {
  const s = useAppState()
  const [filter, setFilter] = useState<Filter>('all')
  const [lead, setLead] = useState<Platform>('tiktok')
  const now = useNow()
  const platform = filter === 'all' ? lead : filter
  const waiting = waitingOn(s, now ?? 0).filter((w) => filter === 'all' || !w.platform || w.platform === filter)
  const step = (by: number) => {
    const next = PLATFORMS[(PLATFORMS.indexOf(platform) + by + PLATFORMS.length) % PLATFORMS.length]
    setLead(next)
    if (filter !== 'all') setFilter(next)
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-2xl tracking-[0.06em] uppercase sm:text-[1.75rem]">Mission Control</h1>
        <div className="sm:ml-auto"><PlatformPills value={filter} onChange={setFilter} /></div>
      </div>

      <Instrument platform={platform} onStep={step} next={waiting[0]?.href ?? null} waiting={waiting.length} />

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <WaitingPanel waiting={waiting} />
        <div className="flex min-w-0 flex-col gap-5">
          <WeekQueue platform={filter} />
          <SincePanel filter={filter} now={now} />
        </div>
      </div>

      <div className="mt-5"><HookPanel platform={platform} /></div>
    </>
  )
}

/** Audience velocity as the instrument: the waveform is the audience, the dial is the milestone, play opens what waits next. */
function Instrument({ platform, onStep, next, waiting }: { platform: Platform; onStep: (by: number) => void; next: string | null; waiting: number }) {
  const s = useAppState()
  const snaps = useFollowerSnapshots()
  const tk = useTikTok()
  const v = velocity(platform, snaps, tk, useToday(), s.settings.tiktokGoal)
  const name = PLATFORM[platform]
  const goal = s.settings.tiktokGoal.toLocaleString('en-US')
  const seen = v.wave.filter((p) => p.value != null)
  const at = (i: number) => PLATFORMS[(PLATFORMS.indexOf(platform) + i + PLATFORMS.length) % PLATFORMS.length]
  const stat = (label: string, value: string) => (
    <div key={label}>
      <dt className="text-xs text-fg">{label}</dt>
      <dd className={cx('mt-0.5', value === UNKNOWN ? 'unknown' : 'figure text-xl sm:text-2xl')}>{value}</dd>
    </div>
  )

  return (
    <section aria-label={`Audience velocity, ${name}`} className="glass edge edge-bright rounded-[2.25rem] p-2 sm:rounded-[4.5rem] sm:p-3">
      <div className="relative grid gap-x-8 gap-y-4 px-5 pt-6 sm:grid-cols-[1fr_auto_1fr] sm:px-14 sm:pt-9">
        <dl className="order-2 grid grid-cols-2 gap-4 sm:order-1 sm:grid-cols-1 sm:content-start">
          {stat(v.viewsTo ? `Views, 28 days to ${v.viewsTo}` : 'Views, 28 days', num(v.views28d))}
          {stat('Engagement rate', v.engagementRate == null ? UNKNOWN : `${num(v.engagementRate, 1)}%`)}
        </dl>
        <div className="order-1 text-center sm:order-2" aria-live="polite">
          <p className="text-4xl font-extralight tracking-[0.04em] uppercase [font-stretch:125%] sm:text-5xl">
            <span className="tabular-nums">{num(v.followers)}</span>
          </p>
          <p className="mt-1.5 text-sm tracking-[0.08em] uppercase [font-stretch:122%] sm:text-base">{name} followers</p>
          <p className="mt-1.5 text-xs">{v.followersNote}</p>
        </div>
        <dl className="order-3 grid grid-cols-2 gap-4 sm:grid-cols-1 sm:content-start sm:text-right">
          {stat(v.netTo ? `Net, 28 days to ${v.netTo}` : 'Net, 28 days', signed(v.net))}
          {stat(v.netTo ? `Growth, 28 days to ${v.netTo}` : 'Growth, 28 days', v.growth == null ? UNKNOWN : `${signed(v.growth, 1)}%`)}
        </dl>
      </div>
      <div className="relative mt-4 h-32 px-8 sm:mt-2 sm:h-40 sm:px-[9%]">
        <div className="beam" aria-hidden />
        <Waveform points={v.wave} className="relative h-full" summary={seen.length ? `${v.waveLabel}, ${name}: ${seen[0].label} to ${seen.at(-1)!.label}, ${seen.length} days` : `${v.waveLabel}, ${name}: ${UNKNOWN}`} />
        {!seen.length && <p className="absolute inset-x-0 top-1/2 text-center text-sm">{UNKNOWN}. Record a {name} snapshot to light this up.</p>}
      </div>
      <div className="edge edge-bright relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-4 rounded-[1.9rem] bg-ink-800/70 px-5 py-5 sm:grid-cols-[1fr_auto_1fr] sm:rounded-[4rem] sm:px-12">
        <div className="order-2 min-w-0 sm:order-1">
          <p className="text-sm tracking-[0.06em] [font-stretch:120%]">{v.waveLabel}</p>
          <p className="mt-1 text-xs">
            {platform !== 'tiktok' ? 'The milestone counts TikTok only.' : v.progress ? `${v.progress.remaining.toLocaleString('en-US')} to go until ${goal}` : `Milestone ${goal}. Progress ${UNKNOWN}`}
          </p>
        </div>
        <div className="order-1 col-span-2 flex items-center justify-center gap-4 sm:order-2 sm:col-span-1 sm:gap-7">
          <Orb onClick={() => onStep(-1)} aria-label={`Show ${PLATFORM[at(-1)]}`}><SkipBack size={24} strokeWidth={1.3} /></Orb>
          {next ? (
            <Link href={next} className="orb size-20 shrink-0 sm:size-26" aria-label={`Start with the next of ${waiting} waiting on you`}><Play size={30} strokeWidth={1.3} className="ml-1" /></Link>
          ) : (
            <Orb size="lg" disabled aria-label="Nothing is waiting on you"><Play size={30} strokeWidth={1.3} className="ml-1" /></Orb>
          )}
          <Orb onClick={() => onStep(1)} aria-label={`Show ${PLATFORM[at(1)]}`}><SkipForward size={24} strokeWidth={1.3} /></Orb>
        </div>
        <div className="order-3 flex justify-end">
          <Dial pct={v.progress?.pct ?? null} label={`Progress to ${goal} TikTok followers`}>{v.progress ? `${Math.round(v.progress.pct)}%` : platform === 'tiktok' ? '?' : 'n/a'}</Dial>
        </div>
      </div>
      {seen.length > 0 && (
        <details className="px-6 py-3 text-xs sm:px-14">
          <summary className="w-fit cursor-pointer">Exact values</summary>
          <ul className="mt-2 grid max-h-48 grid-cols-2 gap-x-6 gap-y-1 overflow-y-auto tabular-nums sm:grid-cols-4 lg:grid-cols-6">
            {v.wave.map((p) => <li key={p.label}>{p.label}: {p.value == null ? UNKNOWN : p.value.toLocaleString('en-US')}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

const FIRST = 5

function WaitingPanel({ waiting }: { waiting: ReturnType<typeof waitingOn> }) {
  const s = useAppState()
  const t = useToday()
  const [all, setAll] = useState(false)
  const [newTask, setNewTask] = useState('')
  const todays = s.tasks.filter((x) => x.date === t)
  const overdue = s.tasks.filter((x) => x.date < t && !x.done).length
  const unknowns = unknownBriefFields(s).length

  return (
    <Card className="min-w-0">
      <CardTitle right={<span className="figure text-xl">{waiting.length}</span>}>Waiting on {s.profile.creatorName}</CardTitle>
      <WaitingList items={all ? waiting : waiting.slice(0, FIRST)} />
      {waiting.length > FIRST && (
        <Button size="sm" variant="ghost" className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${waiting.length}`}</Button>
      )}
      {unknowns > 0 && (
        <Link href="/settings" className="mt-3 flex min-h-9 items-center justify-between gap-3 text-sm hover:underline">
          {unknowns} brief field{unknowns === 1 ? '' : 's'} still {UNKNOWN} <ArrowRight size={15} strokeWidth={1.4} aria-hidden />
        </Link>
      )}

      <h3 className="label mt-5 mb-3 border-t border-fg/20 pt-5">Today's priorities</h3>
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
  return (
    <div className="flex rounded-full ring-1 ring-inset ring-fg/35" role="group" aria-label="Post age">
      {(Object.keys(CHECKPOINT_LABEL) as Checkpoint[]).map((c) => (
        <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)} className={cx('min-h-9 rounded-full px-3 text-xs', value === c && 'edge edge-bright bg-fg/5')}>{CHECKPOINT_LABEL[c]}</button>
      ))}
    </div>
  )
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
            <dt className="text-xs">{label}</dt>
            <dd className={cx('mt-1', value === UNKNOWN ? 'unknown' : 'figure text-2xl')}>{value}</dd>
            <LightLine points={points.filter((x) => x != null)} className="mt-2 h-7" />
          </div>
        ))}
      </dl>
      <HookTable rows={w.rows.slice(0, 5)} />
      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
        <Link href="/intelligence" className="inline-flex min-h-9 items-center gap-2 underline-offset-4 hover:underline">All hooks and the next brief <ArrowRight size={14} strokeWidth={1.4} /></Link>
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
