'use client'

import { ArrowUpRight, AudioLines, CalendarDays, Check, ChevronRight, Plus, Sparkle } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { daysBetween } from '../lib/dates'
import { compareHooks, HOOKS } from '../lib/engine'
import { NEEDS_ACTION, PLATFORM, PLATFORMS } from '../lib/labels'
import { sortedSnapshots } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { blankContent } from '../lib/seed'
import { upsert, useAppState, useSnapshotDate, useToday } from '../lib/store'
import { useFollowerSnapshots } from '../lib/tiktokData'
import type { FollowerSnapshot, Platform } from '../lib/types'
import { Editor } from './ContentStudio'

const source = (p: FollowerSnapshot) => p.source.startsWith('TikTok Studio export') ? 'TikTok Studio export' : `Snapshot / ${p.source}`

function Wave({ points }: { points: FollowerSnapshot[] }) {
  const first = points[0]
  const last = points.at(-1)!
  const span = daysBetween(first.date, last.date)
  if (!span) return null
  const bars = points.slice(1).map((p,i) => ({ ...p, delta: p.count - points[i].count, from: points[i].date }))
  const scale = Math.max(...bars.map(b => b.delta > 0 ? b.delta / 72 : -b.delta / 32))
  if (!scale) return null
  return <figure className="wave">
    <svg viewBox="0 0 800 114" preserveAspectRatio="none" role="img" aria-label="Net followers between readings. Gains above the line, losses below.">
      {bars.map(b => {
        const x = 8 + daysBetween(first.date,b.date) / span * 784
        return b.delta !== 0 && <line key={b.id} x1={x} x2={x} y1="78" y2={78 - b.delta / scale}>
          <title>{source(b)}: {b.from} to {b.date}, {b.delta} net</title>
        </line>
      })}
    </svg>
    <figcaption>{[...new Set(points.map(source))].join(', ')} / {first.date} to {last.date} / net between readings</figcaption>
  </figure>
}

export default function Overview() {
  const s = useAppState()
  const today = useToday()
  const asOf = useSnapshotDate()
  const [id, edit] = useState('')
  const [choice, select] = useState<Platform>()
  const snapshots = useFollowerSnapshots()
  const platforms = PLATFORMS.filter(p => snapshots.some(row => row.platform === p))
  const platform = choice && platforms.includes(choice) ? choice : platforms[0] ?? 'tiktok'
  const points = sortedSnapshots(snapshots, platform).slice(-90)
  const latest = points.at(-1)
  const age = latest && daysBetween(latest.date, today)
  const content = s.content.filter(c => !c.demo && c.status !== 'killed')
  const review = content.filter(c => (c.approval === 'pending' && ['needs_review','draft'].includes(c.status)) ||
    (c.approval === 'approved' && c.targets?.some(v => v.status === 'draft' && v.caption.trim())))
  const replies = s.engagements.filter(e => !e.demo && NEEDS_ACTION.includes(e.status))
  const waiting = review.length + replies.length
  const queue = content.flatMap(c => (c.targets ?? []).flatMap(t => {
    if (c.approval !== 'approved' || !Number.isFinite(Date.parse(t.scheduledAt))) return []
    if (t.status === 'approved' || (t.status === 'scheduled' && t.bufferPostId)) return [{ c, t }]
    return []
  })).sort((a,b) => Date.parse(a.t.scheduledAt) - Date.parse(b.t.scheduledAt))
  const open = content.find(c => c.id === id)
  const results = PLATFORMS.map(p => compareHooks(content, p, '24h', today))
  const result = results.find(r => r.platform === platform && r.posts.length) ?? results.find(r => r.posts.length) ?? results[0]
  const insight = result.winner
    ? `${PLATFORM[result.platform]}, past week: ${HOOKS[result.winner.kind]} leads on mean ${result.metric}.`
    : result.posts.length ? `${PLATFORM[result.platform]}, past week: ${result.verdict}.` : 'No measured hooks in the past week.'
  const create = () => {
    const item = blankContent(nextId('C', s.content), today)
    upsert('content', { ...item, platform })
    edit(item.id)
  }
  return <>
    <h1 className="sr-only">Overview</h1>
    <div className="instrument">
      <section className={latest ? 'signal' : 'quiet'}>
        <div className="legend"><AudioLines/><h2>Audience Velocity</h2></div>
        {latest ? <div className="signal-data">
          <strong>{latest.count.toLocaleString('en-US')}</strong>
          <span>{PLATFORM[platform]} followers</span>
          <small>{source(latest)} / {latest.date}{age ? ` / ${age}d\u00a0old` : ''}{!latest.verified && ' / unverified'}</small>
          {platforms.length > 1 && <select aria-label="Audience platform" value={platform} onChange={e => select(e.target.value as Platform)}>
            {platforms.map(p => <option key={p} value={p}>{PLATFORM[p]}</option>)}
          </select>}
        </div> : <p>Record your first snapshot</p>}
        <Link className="dial" href="/audience" aria-label="Open audience"><ArrowUpRight/></Link>
        {latest && points.length > 1 && <Wave points={points}/>}
      </section>
      <section className={waiting ? 'loaded' : 'quiet'}>
        <div className="legend"><Check/><h2>Waiting on {s.profile.creatorName}</h2></div>
        {waiting ? <div>
          {asOf && <><strong>{waiting}</strong> for review
          <small>Review queue snapshot / {asOf}</small></>}
          {review.slice(0, 2).map(c => <button key={c.id} className="entry" onClick={() => edit(c.id)}>{c.title || 'Untitled brief'} <ChevronRight/></button>)}
          {!!replies.length && <Link className="entry" href="/engagement">Review conversations <ChevronRight/></Link>}
        </div> : <p>Nothing to review</p>}
        <Link className="dial" href={review.length || !replies.length ? '/studio' : '/engagement'} aria-label="Open review queue"><ArrowUpRight/></Link>
      </section>
      <section className={queue.length ? 'loaded' : 'quiet'}>
        <div className="legend"><CalendarDays/><h2>Content Engine</h2></div>
        {queue.length ? <div>
          {asOf && <><Link href="/studio"><strong>{queue.length}</strong> in queue</Link>
          <small>Platform queue snapshot / {asOf}</small></>}
          {queue.slice(0,3).map(({ c,t }) => <button key={`${c.id}-${t.platform}`} className="entry" onClick={() => edit(c.id)}>
            <span>{PLATFORM[t.platform]} / {c.title || 'Untitled'}
              <small>{t.status === 'scheduled' ? 'Buffer queued' : 'Approved, not queued'} / {new Date(t.scheduledAt).toISOString().slice(0,16).replace('T',' ')} UTC</small>
            </span><ChevronRight/>
          </button>)}
        </div> : <Link href="/studio">Queue is empty</Link>}
        <button className="dial" aria-label="New brief" title="New brief" onClick={create}><Plus/></button>
      </section>
      <Link className="insight" href="/intelligence"><Sparkle size={19}/><span>{insight}</span><ChevronRight size={18}/></Link>
    </div>
    {open && <Editor item={open} onClose={() => edit('')}/>}
  </>
}
