'use client'

import { Activity, ArrowUpRight, Bell, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, FileText, LayoutGrid, List, MessageCircle, Plus, Search, Ticket } from 'lucide-react'
import Link from 'next/link'
import { useState, useSyncExternalStore } from 'react'
import { Checkbox, Drawer, Input } from '../components/ui'
import { addDays, parseDate, shortDate, toLocalInput, weekRange } from '../lib/dates'
import { BRIEF_FIELDS, CONTENT_STATUS, NEEDS_ACTION, PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { nextId } from '../lib/rules'
import { blankContent } from '../lib/seed'
import { patch, upsert, useAppState, useToday } from '../lib/store'
import type { ContentItem, Platform } from '../lib/types'
import { Editor } from './ContentStudio'
import { AudienceVelocity, HookPanel } from './Performance'

type Filter = Platform | 'all'
const platforms = ['all', ...PLATFORMS] as const
const subscribe = () => () => {}

function Week({ filter, open, create }: { filter: Filter; open: (id: string) => void; create: () => void }) {
  const s = useAppState()
  const today = useToday()
  const [offset, shift] = useState(0)
  const [list, toggle] = useState(false)
  const local = useSyncExternalStore(subscribe, () => true, () => false)
  const { start, end } = weekRange(addDays(today, offset))
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const rows = s.content.filter(c => c.status !== 'killed').flatMap(c => {
    const versions = c.targets?.length ? c.targets.filter(t => t.status !== 'cancelled') : [undefined]
    return versions.map(t => {
      const time = local ? toLocalInput(t?.scheduledAt ?? '') : t?.scheduledAt.slice(0, 16) ?? ''
      const status = t?.status === 'scheduled' ? 'Buffer queued' : t?.status === 'sent' ? 'Live'
        : t?.status === 'approved' ? 'Approved' : t?.status === 'failed' ? 'Failed'
        : c.status === 'needs_review' || t ? `Ready for ${s.profile.creatorName}` : c.status === 'draft' && c.owner === 'creative' ? `Drafted by ${s.profile.agents.creative.name}` : CONTENT_STATUS[c.status]
      return { c, date: time.slice(0, 10) || c.plannedDate, time: time.slice(11), platform: t?.platform ?? c.platform, status }
    })
  }).filter(r => days.includes(r.date) && (filter === 'all' || r.platform === filter)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const entry = (r: typeof rows[number]) => <button className="post" key={`${r.c.id}-${r.platform}`} title={`${r.c.title} / ${r.status}`} onClick={() => open(r.c.id)}>
    <strong>{PLATFORM[r.platform]} {r.time}</strong><span>{r.c.title || 'Untitled'}</span><small>{r.status}</small>
  </button>
  return <section className="glass weekly">
    <header><h2>Content Engine</h2><span>Weekly queue</span><button className="new" onClick={create}><Plus size={16}/>New brief</button></header>
    <div className="week-tools">
      <button aria-label="Previous week" onClick={() => shift(offset - 7)}><ChevronLeft size={16}/></button>
      <button onClick={() => shift(0)} title="This week">{shortDate(start)} &ndash; {shortDate(end)}</button>
      <button aria-label="Next week" onClick={() => shift(offset + 7)}><ChevronRight size={16}/></button>
      <div className="switch"><button aria-pressed={!list} onClick={() => toggle(false)}><CalendarDays size={15}/> Calendar</button><button aria-pressed={list} onClick={() => toggle(true)}><List size={15}/> List</button></div>
    </div>
    {list ? <div className="week-list">{rows.map(r => <div key={`${r.c.id}-${r.platform}`}><time>{shortDate(r.date)}</time>{entry(r)}</div>)}{!rows.length && <p>No posts planned for this week.</p>}</div>
      : <div className="calendar" tabIndex={0} role="region" aria-label="Weekly calendar, scroll to see all days">
        {days.map((d, i) => <div className="day" key={d} aria-current={d === today ? 'date' : undefined}>
          <time dateTime={d}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]} <b>{parseDate(d).getDate()}</b></time>
          {rows.filter(r => r.date === d).map(entry)}
        </div>)}
      </div>}
  </section>
}

function Waiting({ open, filter }: { open: (id: string) => void; filter: Filter }) {
  const s = useAppState()
  const today = useToday()
  const [task, setTask] = useState('')
  const tasks = s.tasks.filter(t => t.date === today)
  const earlier = s.tasks.filter(t => t.date < today && !t.done)
  const includes = (platform: string) => filter === 'all' || filter === platform
  const review = s.content.filter(c => c.status !== 'killed' && (
    (includes(c.platform) && ['draft','needs_review','failed'].includes(c.status)) ||
    c.targets?.some(t => includes(t.platform) && ['draft','failed'].includes(t.status)) ||
    (includes(c.platform) && c.status === 'approved' && !c.targets?.length)))
    .sort((a, b) => Number(b.plannedDate === today) - Number(a.plannedDate === today))
  const unknown = BRIEF_FIELDS.filter(f => !s.brief[f.key]?.value?.trim() || s.brief[f.key].value.trim() === UNKNOWN)
  const replies = s.engagements.filter(e => includes(e.platform) && NEEDS_ACTION.includes(e.status))
  const redemptions = s.leads.filter(l => l.checkoutId && includes(l.platform))
  const leads = redemptions.filter(l => l.status === 'new')
  const asks = s.handoffs.filter(h => h.to === 'creator' && !h.acknowledged)
  return <section className="glass waiting" id="waiting">
    <header><h2>Waiting on {s.profile.creatorName}</h2><span>Today&rsquo;s priorities</span><Bell size={17}/></header>
    <div className="waiting-grid">
      <div className="decisions">
        <h3>Waiting on you</h3>
        <details><summary><FileText size={16}/>{review.length} to review<ChevronRight size={14}/></summary>
          {review.map(c => <button key={c.id} onClick={() => open(c.id)}>{c.title || c.id}</button>)}
          {!review.length && <p>Nothing pending.</p>}
        </details>
        <Link href="/engagement"><MessageCircle size={16}/>Inbox / {replies.length} pending<ChevronRight size={14}/></Link>
        <Link href="/settings"><CircleCheck size={16}/>Brief: {unknown.length} unknown<ChevronRight size={14}/></Link>
        {!!asks.length && <Link href="/agents"><Activity size={16}/>{asks.length} agent requests<ChevronRight size={14}/></Link>}
        {!!leads.length && <Link href="/revenue"><Ticket size={16}/>{leads.length} new redemptions<ChevronRight size={14}/></Link>}
      </div>
      <div className="priorities"><h3>Today&rsquo;s priorities</h3>
        {tasks.map(t => <Checkbox key={t.id} label={t.title} checked={t.done} onChange={done => patch('tasks', t.id, { done })}/>)}
        {!tasks.length && <p>Nothing planned today.</p>}
        <form onSubmit={e => {
          e.preventDefault()
          if (!task.trim()) return
          upsert('tasks', { id: nextId('T', s.tasks), title: task.trim(), owner: 'creator', date: today, done: false, nextSmallestAction: '' })
          setTask('')
        }}><input aria-label="New priority" value={task} onChange={e => setTask(e.target.value)} placeholder="Add a priority"/><button aria-label="Add priority"><Plus size={16}/></button></form>
        {!!earlier.length && <Link href="/goals">{earlier.length} earlier tasks still open <ArrowUpRight size={14}/></Link>}
      </div>
    </div>
    <div className="pulse"><Activity size={18}/><Link href="/engagement">{replies.filter(e => e.channel === 'dm').length} DM drafts</Link><Link href="/revenue">{redemptions.length} redemptions</Link><ArrowUpRight size={15}/></div>
  </section>
}

export default function Overview() {
  const s = useAppState()
  const p = s.profile
  const today = useToday()
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpen] = useState('')
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const current = s.content.find(c => c.id === openId)
  const save = (c: ContentItem) => { upsert('content', c); setOpen(c.id) }
  const focus = filter === 'all' ? 'tiktok' : filter
  const match = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  return <>
    <header className="mission">
      <div><h1>Mission Control <span>/ Overview</span></h1><p>{p.sample ? 'Fictional sample' : 'Your workspace'} &nbsp; / &nbsp; {shortDate(today)}</p></div>
      <div className="switch" role="group" aria-label="Platform">{platforms.map(name =>
        <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>{name === 'all' ? <><LayoutGrid size={14}/>All</> : PLATFORM[name]}</button>)}</div>
      <div className="tools">
        <Link className="agent-state" href="/agents">{p.agents.analyst.name} &amp; {p.agents.creative.name}<small>Presence: UNKNOWN</small></Link>
        <button className="orb" aria-label="Search" onClick={() => setSearch(true)}><Search size={18}/></button>
        <a className="orb" aria-label="Notifications" href="#waiting"><Bell size={18}/></a>
        <Link className="orb" href="/settings" aria-label="Profile">{p.creatorName.slice(0, 1)}</Link>
      </div>
    </header>
    <div className="deck">
      <AudienceVelocity platform={focus}/>
      <Week filter={filter} open={setOpen} create={() => save({ ...blankContent(nextId('C', s.content), today), platform: focus, owner: 'creator' })}/>
      <HookPanel platform={focus} open={setOpen} save={save}/>
      <Waiting open={setOpen} filter={filter}/>
    </div>
    {current && <Editor key={current.id} item={current} onClose={() => setOpen('')}/>}
    {search && <Drawer open title="Search workspace" onClose={() => setSearch(false)}>
      <Input aria-label="Search workspace" placeholder="Title, hook, author or code" value={query} onChange={event => setQuery(event.target.value)}/>
      <div className="mt-4 grid gap-3 text-sm">
        {s.content.filter(c => match([c.id, c.title, c.hookOpinion, c.hookOutcome, c.hookCuriosity, c.couponCode].join(' '))).map(c => <button className="text-left" key={c.id} onClick={() => { setSearch(false); setOpen(c.id) }}>{c.id} / {c.title}</button>)}
        {s.engagements.filter(e => match(`${e.author} ${e.comment}`)).map(e => <Link href="/engagement" key={e.id}>{e.author} / {e.comment}</Link>)}
      </div>
    </Drawer>}
  </>
}
