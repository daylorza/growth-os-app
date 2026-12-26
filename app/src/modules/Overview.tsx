'use client'

import { ArrowRight, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Composer } from '../components/Composer'
import { NeedsYou } from '../components/fx'
import { WaitingList } from '../components/Shell'
import { Badge, Button, Card, CardTitle } from '../components/ui'
import { headline } from '../lib/audience'
import { cx } from '../lib/cx'
import { PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { NO_SCRIPTS, type ScriptsView } from '../lib/scripts'
import { EMPTY_PROFILE } from '../lib/seed'
import { useAppState, useToday } from '../lib/store'
import { useFollowerSnapshots } from '../lib/tiktokData'
import { useNow } from '../lib/useNow'
import { gateCount, KIND_LABEL, waitingOn } from '../lib/waiting'
import { ScriptList } from './Scripts'

export default function Overview({ scripts = NO_SCRIPTS }: { scripts?: ScriptsView }) {
  const s = useAppState()
  const waiting = waitingOn(s, useNow() ?? 0)
  const name = s.profile.creatorName
  return (
    <>
      <section aria-labelledby="overview-title" className="pt-4 pb-6 sm:pt-6">
        <h1 id="overview-title" className="mb-5 text-center text-[1.75rem] leading-[1.08] tracking-[-0.035em] text-balance sm:text-[2.25rem]">What are we making next{name === EMPTY_PROFILE.creatorName ? '' : `, ${name}`}?</h1>
        <Composer />
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <WaitingPanel waiting={waiting} name={name} />
        <div className="grid gap-4">
          <AudiencePanel />
          <BufferGate count={gateCount(waiting)} name={name} />
        </div>
      </div>
      <div className="mt-4"><ScriptList view={scripts} limit={12} /></div>
    </>
  )
}

const FIRST = 2

function WaitingPanel({ waiting, name }: { waiting: ReturnType<typeof waitingOn>; name: string }) {
  const [all, setAll] = useState(false)
  const [first, ...rest] = waiting
  return (
    <Card className="min-w-0">
      <CardTitle right={<span className="figure text-xl">{waiting.length}</span>}>Waiting on {name}</CardTitle>
      {first ? (
        <NeedsYou>
          <Link href={first.href} className="well flex items-center gap-3 rounded-2xl p-4 transition-colors hover:bg-fg/4">
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">{KIND_LABEL[first.kind]}</span>
              <span className="mt-1 line-clamp-2 leading-snug font-medium tracking-tight">{first.title}</span>
              <span className="mt-1 line-clamp-1 text-xs text-muted">{first.detail}</span>
            </span>
            <span className="btn-primary inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm">Review <ArrowRight size={15} aria-hidden /></span>
          </Link>
        </NeedsYou>
      ) : (
        <p className="text-sm">Nothing is waiting. You're clear.</p>
      )}
      {rest.length > 0 && <div className="mt-4"><WaitingList items={all ? rest : rest.slice(0, FIRST)} /></div>}
      {rest.length > FIRST && <Button size="sm" variant="ghost" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${waiting.length}`}</Button>}
    </Card>
  )
}

/** One number per platform, with its date and source. Never a sum. */
function AudiencePanel() {
  const snaps = useFollowerSnapshots()
  const today = useToday()
  return (
    <Card className="min-w-0">
      <CardTitle right={<Link href="/audience" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hover:text-fg">Details <ArrowRight size={14} aria-hidden /></Link>}>Followers</CardTitle>
      <ul className="-my-3 divide-y divide-ink-700">
        {PLATFORMS.map((p) => {
          const h = headline(snaps, p, today)
          return (
            <li key={p} aria-label={PLATFORM[p]} className="flex items-center gap-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">{PLATFORM[p]} {h.stale && <Badge tone="warn">Stale</Badge>}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">{h.note}</span>
              </span>
              <span className={cx('shrink-0', h.value == null ? 'unknown' : 'figure text-2xl')}>{h.value ?? UNKNOWN}</span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function BufferGate({ count, name }: { count: number; name: string }) {
  return (
    <Link href="/studio" className="edge glass flex items-center gap-4 rounded-3xl p-5 transition-colors hover:bg-fg/6 sm:px-6">
      <ShieldCheck size={20} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-medium">Buffer gate</span>
        <span className="mt-0.5 block text-xs text-muted">Only what {name} approved goes out, at the approved time.</span>
      </span>
      <span className={cx('text-sm', count ? 'text-warn' : 'text-ok')}>{count ? `${count} to approve` : 'Nothing waiting'}</span>
    </Link>
  )
}
