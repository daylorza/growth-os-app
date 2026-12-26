'use client'

import { CalendarDays, ChevronLeft, ChevronRight, List, Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Card, CardTitle, Empty } from '../components/ui'
import { cx } from '../lib/cx'
import { addDays, parseDate, weekRange } from '../lib/dates'
import { PLATFORM } from '../lib/labels'
import { useAppState, useToday } from '../lib/store'
import type { Platform } from '../lib/types'
import { useNow } from '../lib/useNow'
import { weekSlots, type Slot } from '../lib/week'

const Mark = ({ tone }: { tone: Slot['tone'] }) => (
  <span className={cx('size-1.5 shrink-0 rounded-full', { wait: 'bg-fg shadow-[0_0_8px_2px_rgb(255_240_230/0.8)]', queued: 'bg-fg', live: 'bg-fg/60', draft: 'ring-1 ring-fg/80', failed: 'bg-danger' }[tone])} aria-hidden />
)

export function WeekQueue({ platform, className }: { platform: Platform | 'all'; className?: string }) {
  const s = useAppState()
  const t = useToday()
  const now = useNow()
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [offset, setOffset] = useState(0)
  const start = addDays(weekRange(t).start, offset * 7)
  const slots = now == null ? [] : weekSlots(s, start, platform)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const label = `${parseDate(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} to ${parseDate(days[6]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
  const toggle = 'flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs'

  return (
    <Card className={className}>
      <CardTitle
        right={
          <Link href="/studio?new=1" className="btn-primary flex min-h-9 items-center gap-1.5 rounded-full px-4 text-xs">
            <Plus size={14} strokeWidth={1.5} /> New brief
          </Link>
        }
      >
        Weekly queue
      </CardTitle>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className="flex size-9 items-center justify-center rounded-full hover:bg-fg/8" onClick={() => setOffset(offset - 1)} aria-label="Previous week"><ChevronLeft size={16} strokeWidth={1.5} /></button>
        <span aria-live="polite">{label}</span>
        <button type="button" className="flex size-9 items-center justify-center rounded-full hover:bg-fg/8" onClick={() => setOffset(offset + 1)} aria-label="Next week"><ChevronRight size={16} strokeWidth={1.5} /></button>
        <span className="text-xs text-muted">{slots.length} scheduled</span>
        <div className="ml-auto flex rounded-full ring-1 ring-inset ring-fg/35" role="group" aria-label="Queue view">
          <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')} className={cx(toggle, view === 'calendar' && 'edge edge-bright bg-fg/5')}><CalendarDays size={14} strokeWidth={1.5} /> Calendar</button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} className={cx(toggle, view === 'list' && 'edge edge-bright bg-fg/5')}><List size={14} strokeWidth={1.5} /> List</button>
        </div>
      </div>
      {view === 'calendar' ? (
        <div className="-mx-1 overflow-x-auto px-1" role="region" aria-label="Weekly calendar, scroll horizontally to see the full week" tabIndex={0}>
          <div className="grid min-w-[37rem] grid-cols-7">
            {days.map((d, i) => (
              <div key={d} className={cx('min-h-64 px-1 pb-2', i > 0 && 'border-l border-fg/15')}>
                <div className={cx('label mb-3 flex items-baseline justify-between border-b pb-2 tracking-[0.1em]', d === t ? 'border-fg' : 'border-fg/20')} aria-current={d === t ? 'date' : undefined}>
                  <span>{parseDate(d).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                  <span className="tabular-nums">{parseDate(d).getDate()}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {slots.filter((x) => x.date === d).map((x) => (
                    <Link key={x.key} href={`/studio?run=${encodeURIComponent(x.item.id)}`} className={cx('edge block rounded-xl p-2 text-xs leading-snug transition-colors hover:bg-fg/9', x.tone === 'wait' ? 'edge-bright bg-fg/7' : 'bg-fg/5')}>
                      <span className="flex flex-wrap justify-between gap-x-1 text-muted"><span>{PLATFORM[x.platform]}</span><span className="whitespace-nowrap tabular-nums">{x.time}</span></span>
                      <span className="mt-1 line-clamp-3 block">{x.item.title || 'Untitled'}</span>
                      <span className="mt-2 flex items-center gap-1.5"><Mark tone={x.tone} /> {x.state}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : slots.length ? (
        <ul className="divide-y divide-fg/15">
          {slots.map((x) => (
            <li key={x.key}>
              <Link href={`/studio?run=${encodeURIComponent(x.item.id)}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-2 py-3 text-sm hover:bg-fg/6">
                <span className="w-28 text-xs text-muted tabular-nums">{parseDate(x.date).toLocaleDateString('en-US', { weekday: 'short' })}, {x.time}</span>
                <span className="w-16 text-xs">{PLATFORM[x.platform]}</span>
                <span className="min-w-0 flex-1 truncate">{x.item.title || 'Untitled'}</span>
                <span className="flex items-center gap-1.5 text-xs"><Mark tone={x.tone} /> {x.state}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Nothing scheduled this week" />
      )}
    </Card>
  )
}
