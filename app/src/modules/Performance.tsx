'use client'

import { ArrowUpRight, Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { addDays, daysBetween, shortDate } from '../lib/dates'
import { HOOKS, nextBrief, rankedHooks, weeklyLearning } from '../lib/engine'
import { PLATFORM, UNKNOWN } from '../lib/labels'
import { fmt, growthPct, milestoneProgress, periodChange, sortedSnapshots } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { useAppState, useToday } from '../lib/store'
import { viewWindow } from '../lib/tiktok'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import type { ContentItem, FollowerSnapshot, Platform } from '../lib/types'

const show = (n?: number | string | null, unit = '') => typeof n === 'number' && Number.isFinite(n) ? `${fmt(n)}${unit}` : UNKNOWN
const signed = (n?: number | null, unit = '') => `${n && n > 0 ? '+' : ''}${show(n, unit)}`
const reading = (value: string) => <strong data-unknown={value === UNKNOWN}>{value}</strong>

function Wave({ points }: { points: FollowerSnapshot[] }) {
  if (points.length < 2) return <div className="empty-wave">Add two dated observations to see movement.</div>
  const first = points[0]
  const last = points.at(-1)!
  const values = points.map(p => p.count)
  const min = Math.min(...values)
  const span = Math.max(...values) - min
  const days = daysBetween(first.date, last.date)
  const x = (date: string) => 5 + daysBetween(first.date, date) * 490 / Math.max(1, days)
  const y = (count: number) => span ? 136 - 100 * (count - min) / span : 85
  const delta = points.map((p, i) => i ? p.count - points[i - 1].count : 0)
  const max = Math.max(1, ...delta.map(Math.abs))
  const net = last.count - first.count
  return <figure className="wave">
    <figcaption><span>{signed(net)} net</span><span>{signed(growthPct(first.count, last.count), '%')} growth</span></figcaption>
    <svg viewBox="0 0 500 164" preserveAspectRatio="none" role="img" aria-label={`Followers: ${first.count} on ${first.date} to ${last.count} on ${last.date}. Bars show change between readings.`}>
      <path className="base" d="M0 118H500"/>
      {points.slice(1).map((p, i) => <line key={p.id} x1={x(p.date)} x2={x(p.date)} y1="118" y2={118 - (delta[i + 1] < 0 ? -30 : 78) * Math.sqrt(Math.abs(delta[i + 1]) / max)}>
        <title>{`${p.date}: ${p.count} (${signed(delta[i + 1])})`}</title></line>)}
      <polyline points={points.map(p => `${x(p.date)},${y(p.count)}`).join(' ')}/>
      <circle cx={x(last.date)} cy={y(last.count)} r="4"/>
    </svg>
    <div>{[0, 0.33, 0.66, 1].map(n => <time key={n}>{shortDate(addDays(first.date, Math.round(days * n)))}</time>)}</div>
  </figure>
}

export function AudienceVelocity({ platform }: { platform: Platform }) {
  const s = useAppState()
  const tk = useTikTok()
  const today = useToday()
  const yesterday = addDays(today, -1)
  const points = sortedSnapshots(useFollowerSnapshots(), platform).slice(-56)
  const followers = points.at(-1)?.count
  const dailyViews = platform === 'tiktok' ? tk.daily.find(d => d.date === yesterday)?.views : null
  const change = periodChange(points, platform, addDays(today, -2), yesterday)
  const progress = platform === 'tiktok' ? milestoneProgress(followers, s.settings.tiktokGoal) : null
  const observed = s.observations?.filter(x => x.platform === platform).sort((a, b) => b.date.localeCompare(a.date))[0]
  const window = platform === 'tiktok' ? viewWindow(tk.daily, 28) : null
  const daily = tk.daily.slice(-28)
  const useExport = window?.coveredDays === 28 && daily.every(d => d.views != null) && (!observed || observed.date <= window.to)
  const views = useExport ? window.views : observed?.metrics.views28d
  const rate = useExport ? daily.every(d => d.likes != null && d.comments != null && d.shares != null) ? window.engagement : null : observed?.metrics.engagementRate
  return <section className="glass velocity">
    <header><h2>Audience Velocity</h2><span>{PLATFORM[platform]}</span><Link href="/audience" aria-label="Open audience"><ArrowUpRight size={18}/></Link></header>
    <div className="readings">
      <div>{reading(show(followers))}Followers</div>
      <div>{reading(show(views))}Views / 28d</div>
      <div>{reading(show(rate, '%'))}Engagement</div>
    </div>
    <div className="milestone">
      {progress ? <>
        <div><span>{show(followers)} / {show(s.settings.tiktokGoal)}</span><span>{Math.round(progress.pct)}% milestone</span></div>
        <progress aria-label="Follower milestone" value={progress.pct} max="100"/>
        <small>{show(progress.remaining)} followers remaining</small>
      </> : <p>Milestone / UNKNOWN</p>}
      <small>Views &amp; ER through {useExport ? shortDate(window.to) : observed?.date || UNKNOWN}</small>
    </div>
    <Wave points={points}/>
    <Link href="/audience" className="pulse">Yesterday / {signed(change?.net)} followers{platform === 'tiktok' ? ` / ${show(dailyViews)} views` : ''}<ArrowUpRight size={15}/></Link>
  </section>
}

export function HookPanel({ platform, open, save }: { platform: Platform; open: (id: string) => void; save: (c: ContentItem) => void }) {
  const s = useAppState()
  const [window, select] = useState<'latest' | '24h' | '72h' | '168h'>('latest')
  const rows = rankedHooks(s.content, platform, window)
  const first = rows[0]
  const today = useToday()
  const learning = weeklyLearning(s.content, platform, today)
  const best = (window === 'latest' || window === '24h' ? learning.winner?.best : undefined) ?? rows.find(r => r.score != null)
  return <section className="glass hooks">
    <header><h2>Viral Hook Analytics</h2><span>{PLATFORM[platform]}</span>
      <select aria-label="Measurement window" value={window} onChange={e => select(e.target.value as typeof window)}>
        <option value="latest">Latest</option><option value="24h">24h</option><option value="72h">72h</option><option value="168h">7 days</option>
      </select>
    </header>
    <div className="readings">
      <div>Hook score{reading(show(first?.score))}</div><div>Engagement{reading(show(first?.rate, '%'))}</div>
      <div>Views / hr{reading(show(first?.velocity))}</div><div>Impressions{reading(show(first?.impressions))}</div>
    </div>
    <table aria-label={`Top hooks / ${PLATFORM[platform]}`}>
      <thead><tr><th>Top hooks</th><th>Score</th><th>Views</th><th>ER</th></tr></thead>
      <tbody>{rows.slice(0, 4).map((r, i) => <tr key={r.c.id}><td><button title={r.hook} onClick={() => open(r.c.id)}><span>0{i + 1}</span>{r.hook}</button></td>
        <td>{show(r.score)}</td><td>{show(r.views)}</td><td>{show(r.rate, '%')}</td></tr>)}</tbody>
    </table>
    {!rows.length && <p className="px-5 py-3 text-sm">Select the hook used on a published version to see results.</p>}
    <div className="pulse"><Link href="/intelligence">{learning.winner ? `24h leader: ${HOOKS[learning.winner.best.kind]}` : 'Compare formats'} <ArrowUpRight size={14}/></Link>
      {best && <button onClick={() => save(nextBrief(best, nextId('C', s.content), today))}><Plus size={15}/> Brief from {best.c.id}</button>}
    </div>
  </section>
}

export function WeeklyLearning({ platform }: { platform: Platform }) {
  const today = useToday()
  const s = useAppState()
  const change = periodChange(useFollowerSnapshots(), platform, addDays(today, -7), today)
  const { formats, winner, weakest } = weeklyLearning(s.content, platform, today)
  return <article className="rounded-2xl border border-ink-600 bg-ink-900 p-4 text-sm">
    <h3>{PLATFORM[platform]} / {signed(change?.net)} followers</h3>
    {formats.map(f => <p key={f.best.kind}>{HOOKS[f.best.kind]}: {show(f.mean)} average ({f.count} posts)</p>)}
    <p>Weakest: {weakest ? `${weakest.c.title} (${show(weakest.score)})` : UNKNOWN}</p>
    <p className="mt-2">{winner ? `Test another ${winner.best.kind} opening like ${winner.best.c.id}.` : 'No clear leader. Compare two formats at 24h.'}</p>
  </article>
}
