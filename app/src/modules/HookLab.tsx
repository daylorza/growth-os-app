'use client'

import { hookWinner, weekSummary } from '@growth-os/contracts/dist/src/engine'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Card, CardTitle } from '../components/ui'
import { cx } from '../lib/cx'
import { shortDate, weekRange } from '../lib/dates'
import { PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { useAppState, useToday } from '../lib/store'
import { useFollowerSnapshots } from '../lib/tiktokData'
import type { Checkpoint, Platform } from '../lib/types'
import { CheckpointPicker, HookTable, PlatformPills } from './Overview'
import { NextBriefCard } from './Pipeline'

const num = (v: number | null) => (v == null ? UNKNOWN : Math.round(v).toLocaleString('en-US'))

/** Which hook wins, on one platform at one post age, and what to make next. */
export function HookLab() {
  const s = useAppState()
  const router = useRouter()
  const snaps = useFollowerSnapshots()
  const { start, end } = weekRange(useToday())
  const [platform, setPlatform] = useState<Platform>('threads')
  const [checkpoint, setCheckpoint] = useState<Checkpoint>('h72')
  const w = hookWinner(s.content, platform, checkpoint)
  const top = Math.max(1, ...w.kinds.map((k) => k.medianReach ?? 0))
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <PlatformPills all={false} value={platform} onChange={(p) => p !== 'all' && setPlatform(p)} />
        <CheckpointPicker value={checkpoint} onChange={setCheckpoint} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
        <Card>
          <CardTitle>Which hook wins</CardTitle>
          <p className="mb-6 text-lg leading-snug font-light" aria-live="polite">{w.answer}</p>
          <dl className="grid gap-5">
            {w.kinds.map((k) => (
              <div key={k.kind} className="grid grid-cols-[6rem_1fr_auto] items-center gap-4 text-sm">
                <dt className="capitalize">{k.kind}</dt>
                <dd className="contents">
                  <span aria-hidden className="flex h-5 items-center">
                    {k.medianReach == null ? <span className="w-full border-b border-dashed border-fg/40" /> : <span className={cx('h-[3px] rounded-full bg-fg', w.winner === k.kind ? 'shadow-[0_0_14px_2px_rgb(255_240_230/0.75)]' : 'opacity-70')} style={{ width: `${(k.medianReach / top) * 100}%` }} />}
                  </span>
                  <span className="text-right text-xs tabular-nums">{num(k.medianReach)} median, {k.posts} post{k.posts === 1 ? '' : 's'}</span>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <CardTitle>What to make next</CardTitle>
          <NextBriefCard platform={platform} onOpen={(id) => router.push(`/studio?run=${encodeURIComponent(id)}`)} />
        </Card>
      </div>
      <Card className="mt-5">
        <CardTitle>Every measured hook, {PLATFORM[platform]}</CardTitle>
        <HookTable rows={w.rows} />
      </Card>
      <Card className="mt-5 mb-5">
        <CardTitle right={<span className="text-xs text-muted">{shortDate(start)} to {shortDate(end)}</span>}>This week</CardTitle>
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-3">
          {PLATFORMS.map((p) => {
            const x = weekSummary(s.content, snaps, p, start, end)
            const rows: [string, string][] = [
              ['Grew', x.followers ? `${x.followers.net >= 0 ? '+' : ''}${x.followers.net} followers (${x.followers.start} to ${x.followers.end})` : `${UNKNOWN}, needs two snapshots`],
              ['Best', x.best ? `${x.best.title}, ${num(x.best.reach)} at 24h` : UNKNOWN],
              ['Flopped', x.weakest ? `${x.weakest.title}, ${num(x.weakest.reach)} at 24h` : UNKNOWN],
              ['Make next', x.next],
            ]
            return (
              <section key={p} aria-label={`${PLATFORM[p]} this week`} className="md:not-first:border-l md:not-first:border-fg/15 md:not-first:pl-8">
                <h3 className="mb-2 text-sm">{PLATFORM[p]}</h3>
                <dl className="grid gap-3 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="leading-snug">{v}</dd></div>)}</dl>
              </section>
            )
          })}
        </div>
      </Card>
    </>
  )
}
