'use client'

import Link from 'next/link'
import { Bell, Calendar, ChevronRight, List, Plus, Search, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Checkbox, Input, ProgressBar } from '../components/ui'
import { MiniWave, WaveformChart, type WaveformPoint } from '../components/WaveformChart'
import { cx } from '../lib/cx'
import { addDays, shortDate, weekRange } from '../lib/dates'
import { BRIEF_FIELDS, CONTENT_STATUS, PLATFORM, UNKNOWN } from '../lib/labels'
import { computeHookAnalytics, fmt, latestSnapshot, milestoneProgress, periodChange, sortedSnapshots } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { patch, upsert, useAppState, useSyncStatus, useToday } from '../lib/store'
import { viewWindow } from '../lib/tiktok'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import type { ContentItem, Platform } from '../lib/types'

type PlatformFilter = 'all' | Platform

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const
const SLOTS = ['08:00', '11:00', '14:00', '20:00'] as const

function queueStateLabel(c: ContentItem, creatorName: string, creativeName: string) {
  const targets = c.targets ?? []
  if (targets.some((t) => t.status === 'scheduled' || t.status === 'approved')) return 'BUFFER QUEUED'
  if (c.status === 'published' || targets.some((t) => t.status === 'sent')) return 'LIVE'
  if (c.status === 'needs_review' || c.approval === 'pending') {
    return c.owner === 'creative' ? `DRAFTED BY ${creativeName.toUpperCase()}` : `READY FOR ${creatorName.toUpperCase()}`
  }
  if (c.approval === 'approved') return `READY FOR ${creatorName.toUpperCase()}`
  return CONTENT_STATUS[c.status].toUpperCase()
}

export default function Overview() {
  const s = useAppState()
  const sync = useSyncStatus()
  const t = useToday()
  const tk = useTikTok()
  const snaps = useFollowerSnapshots()

  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all')
  const [queueView, setQueueView] = useState<'calendar' | 'list'>('calendar')
  const [search, setSearch] = useState('')
  const [newTask, setNewTask] = useState('')

  // Never sum platforms: when "All" is selected, Audience Velocity displays the primary TikTok channel (labelled explicitly).
  const velocityPlatform: Platform = platformFilter === 'all' ? 'tiktok' : platformFilter
  const latest = latestSnapshot(snaps, velocityPlatform)
  const progress = velocityPlatform === 'tiktok' ? milestoneProgress(latest?.count, s.settings.tiktokGoal) : null
  const win28 = velocityPlatform === 'tiktok' ? viewWindow(tk.daily, 28) : null
  const period28 = periodChange(snaps, velocityPlatform, addDays(t, -28), t)

  // Build real waveform telemetry from TikTok daily exports or recorded snapshots (never fabricated!).
  const waveformPoints: WaveformPoint[] =
    velocityPlatform === 'tiktok' && tk.followers.length >= 2
      ? tk.followers.slice(-30).map((f) => {
          const dayViews = tk.daily.find((d) => d.date === f.date)?.views
          return { date: f.date, primary: f.count, secondary: dayViews }
        })
      : sortedSnapshots(snaps, velocityPlatform)
          .slice(-30)
          .map((x) => ({ date: x.date, primary: x.count }))

  const net28 =
    period28 != null
      ? `${period28.net >= 0 ? '+' : ''}${period28.net} Net`
      : waveformPoints.length >= 2
        ? `${waveformPoints.at(-1)!.primary - waveformPoints[0].primary >= 0 ? '+' : ''}${waveformPoints.at(-1)!.primary - waveformPoints[0].primary} Net`
        : null
  const growth28 =
    period28?.pct != null
      ? `${period28.pct >= 0 ? '+' : ''}${fmt(period28.pct)}% Growth`
      : waveformPoints.length >= 2 && waveformPoints[0].primary > 0
        ? `${(((waveformPoints.at(-1)!.primary - waveformPoints[0].primary) / waveformPoints[0].primary) * 100) >= 0 ? '+' : ''}${fmt(((waveformPoints.at(-1)!.primary - waveformPoints[0].primary) / waveformPoints[0].primary) * 100)}% Growth`
        : null

  // Content Engine Weekly Queue
  const { start: weekStart } = weekRange(t)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const q = search.trim().toLowerCase()
  const filteredContent = s.content.filter((c) => {
    if (platformFilter !== 'all' && c.platform !== platformFilter && !(c.targets ?? []).some((x) => x.platform === platformFilter)) return false
    if (q && !`${c.title} ${c.id} ${c.hookCuriosity} ${c.hookOpinion} ${c.hookOutcome}`.toLowerCase().includes(q)) return false
    return true
  })

  // Viral Hook Analytics (live computed from published items + TikTok exports; UNKNOWN when unmeasured)
  const hookStats = computeHookAnalytics(s.content, velocityPlatform, tk)

  // Waiting on Creator + Today's Priorities
  const toReview = s.content.filter((c) => c.status === 'needs_review' || (c.status === 'draft' && c.approval === 'pending'))
  const repliesToReview = s.engagements.filter((e) => e.status === 'drafted' || e.status === 'escalated')
  const discoveryReady = (s.discoveryTargets ?? []).filter((d) => d.status === 'drafted' || d.status === 'new')
  const recentRedemptions = (s.couponRedemptions ?? []).length
  const recentKeywordLogs = (s.campaignLogs ?? []).length
  const unknowns = BRIEF_FIELDS.filter((f) => s.brief[f.key].value.trim() === UNKNOWN || !s.brief[f.key].value.trim())
  const todays = s.tasks.filter((x) => x.date === t)
  const overdue = s.tasks.filter((x) => x.date < t && !x.done)

  const addTask = () => {
    if (!newTask.trim()) return
    upsert('tasks', { id: nextId('T', s.tasks), title: newTask.trim(), owner: 'creator', date: t, done: false, nextSmallestAction: '' })
    setNewTask('')
  }

  const analystName = s.profile.agents.analyst.name
  const creativeName = s.profile.agents.creative.name
  const creatorName = s.profile.creatorName
  const primaryHandle = Object.values(s.profile.handles).find((h) => h?.trim()) || `@${creatorName.toLowerCase().replace(/\s+/g, '_')}`
  const agentsOnline = sync.mode === 'endpoint' && !sync.error

  return (
    <div className="flex max-w-full flex-col gap-5 overflow-x-clip">
      {/* Top Mission Control Header */}
      <header className="flex flex-wrap items-center gap-3 pb-1">
        <div className="min-w-0 flex-[1_1_18rem]">
          <h1 className="text-lg font-medium tracking-[0.16em] text-fg uppercase sm:text-xl">
            Mission Control <span className="text-faint">//</span> Overview
          </h1>
          <p className="mt-0.5 text-[11px] tracking-[0.16em] text-muted uppercase">
            {s.profile.brandName || 'Your Workspace'} // {sync.mode === 'endpoint' ? 'Real-Time Growth OS' : 'Local Draft Workspace'}
          </p>
        </div>

        {/* Platform Filter Pills (never sums platforms) */}
        <div className="glass-pill flex flex-wrap items-center gap-1 rounded-full p-1" role="group" aria-label="Filter by platform">
          {(['all', 'tiktok', 'x', 'threads'] as const).map((pf) => (
            <button
              key={pf}
              type="button"
              aria-pressed={platformFilter === pf}
              onClick={() => setPlatformFilter(pf)}
              className={cx(
                'rounded-full px-3 py-1 text-[11px] font-medium tracking-[0.12em] uppercase transition-colors',
                platformFilter === pf ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:bg-white/60 hover:text-fg',
              )}
            >
              {pf === 'all' ? 'All' : PLATFORM[pf]}
            </button>
          ))}
        </div>

        {/* Agent Status + Search + Notifications + Profile */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/agents"
            className="glass-pill inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-medium tracking-[0.1em] text-fg uppercase hover:bg-white/75"
          >
            <span>
              {analystName} &amp; {creativeName}: {agentsOnline ? 'Online' : 'Standby'}
            </span>
            <span className={cx('size-2 rounded-full', agentsOnline ? 'bg-ok shadow-[0_0_8px_#1f5940]' : 'bg-accent/60')} aria-hidden />
          </Link>

          <div className="relative">
            <Search size={14} strokeWidth={1.6} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queue..."
              aria-label="Search content queue"
              className="glass-pill w-36 rounded-full py-1.5 pr-3 pl-8 text-xs text-fg placeholder:text-faint focus:w-48 transition-[width]"
            />
          </div>

          <Link
            href="/engagement"
            aria-label={`${repliesToReview.length + discoveryReady.length} replies and targets waiting`}
            className="glass-orb relative flex size-9 items-center justify-center rounded-full text-fg hover:text-accent"
          >
            <Bell size={15} strokeWidth={1.6} />
            {(repliesToReview.length + discoveryReady.length) > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-[#fffaf7]">
                {repliesToReview.length + discoveryReady.length}
              </span>
            )}
          </Link>

          <Link href="/settings" className="glass-pill hidden items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-xs text-fg hover:bg-white/75 sm:inline-flex">
            <span className="glass-orb flex size-6 items-center justify-center rounded-full text-[10px] font-semibold text-accent uppercase">
              {creatorName.slice(0, 1)}
            </span>
            <span>{primaryHandle}</span>
          </Link>
        </div>
      </header>

      {/* Main 2x2 Frosted Glass Bento Grid (growth-os-new-ui.jpeg structure, TARGET-UI_LOOK_AND_FEEL.png finish) */}
      <div className="grid gap-5 xl:grid-cols-[1.08fr_1.12fr]">
        {/* Panel 1: Audience Velocity // Metric Telemetry */}
        <Card className="min-w-0 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium tracking-[0.16em] text-fg uppercase">
              Audience Velocity <span className="text-faint">//</span> Metric Telemetry
            </h2>
            <Badge tone="neutral">{PLATFORM[velocityPlatform]} only</Badge>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div>
              <div className="text-xl font-light tracking-tight tabular-nums text-fg sm:text-3xl">
                {latest ? latest.count.toLocaleString('en-US') : UNKNOWN}
              </div>
              <div className="mt-0.5 text-[10px] tracking-[0.1em] text-muted uppercase">{PLATFORM[velocityPlatform]} Followers</div>
            </div>
            <div>
              <div className="text-xl font-light tracking-tight tabular-nums text-fg sm:text-3xl">
                {win28 ? fmt(win28.views, 0) : UNKNOWN}
              </div>
              <div className="mt-0.5 text-[10px] tracking-[0.1em] text-muted uppercase">Views / 28d</div>
            </div>
            <div>
              <div className="text-xl font-light tracking-tight tabular-nums text-fg sm:text-3xl">
                {win28?.engagement != null ? `${win28.engagement.toFixed(1)}%` : hookStats.avgEngagementRate != null ? `${hookStats.avgEngagementRate}%` : UNKNOWN}
              </div>
              <div className="mt-0.5 text-[10px] tracking-[0.1em] text-muted uppercase">Engagement Rate</div>
            </div>
          </div>

          {/* Milestone progress bar (TikTok 1,000 target; honest dashed track if no baseline) */}
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-medium tabular-nums text-fg">
                {latest ? latest.count.toLocaleString('en-US') : UNKNOWN} / {s.settings.tiktokGoal.toLocaleString('en-US')}
              </span>
              <span className="text-[11px] tracking-[0.12em] text-muted uppercase tabular-nums">
                {progress ? `${Math.round(progress.pct)}% Milestone` : 'No Baseline Yet'}
              </span>
            </div>
            <ProgressBar pct={progress?.pct ?? null} label="Progress to the follower goal" />
            <p className="text-xs text-muted">
              {progress
                ? `${progress.remaining.toLocaleString('en-US')} followers remaining · First ${s.settings.tiktokGoal.toLocaleString('en-US')} target (${latest?.verified ? 'Verified' : 'Unverified'})`
                : `Record a ${PLATFORM[velocityPlatform]} snapshot in Audience to track milestone progress.`}
            </p>
          </div>

          {/* Luminous Waveform Chart */}
          <WaveformChart
            points={waveformPoints}
            netLabel={net28}
            growthLabel={growth28}
            emptyLabel={`No ${PLATFORM[velocityPlatform]} trend points yet — record snapshots in Audience`}
          />
        </Card>

        {/* Panel 2: Content Engine // Weekly Queue */}
        <Card className="min-w-0 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[12px] font-medium tracking-[0.16em] text-fg uppercase">
                Content Engine <span className="text-faint">//</span> Weekly Queue
              </h2>
              <p className="mt-1 text-xs text-muted">
                Schedule Queue ({filteredContent.length}) <span className="text-faint">//</span> Buffer Gate ON
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="glass-pill flex rounded-full p-0.5 text-[11px]">
                <button
                  type="button"
                  aria-pressed={queueView === 'calendar'}
                  onClick={() => setQueueView('calendar')}
                  className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 uppercase tracking-wider', queueView === 'calendar' ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:text-fg')}
                >
                  <Calendar size={12} strokeWidth={1.6} /> Calendar
                </button>
                <button
                  type="button"
                  aria-pressed={queueView === 'list'}
                  onClick={() => setQueueView('list')}
                  className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 uppercase tracking-wider', queueView === 'list' ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:text-fg')}
                >
                  <List size={12} strokeWidth={1.6} /> List
                </button>
              </div>
              <Link href="/studio" className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-[11px] font-medium tracking-wider text-[#fffaf7] uppercase hover:bg-accent-strong">
                <Plus size={13} strokeWidth={1.8} /> New Brief
              </Link>
            </div>
          </div>

          {queueView === 'calendar' ? (
            <div className="w-full overflow-x-auto" role="region" aria-label="Weekly content calendar" tabIndex={0}>
              <div className="min-w-[28rem]">
                <div className="grid grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] gap-1 text-center text-[10px] font-medium tracking-[0.1em] text-muted uppercase">
                  <div />
                  {WEEKDAYS.map((day, idx) => (
                    <div key={day} className={cx('pb-1.5', weekDays[idx] === t && 'text-accent font-semibold')}>
                      {day} <span className="block text-[9px] opacity-75">{shortDate(weekDays[idx])}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1">
                  {SLOTS.map((slot, sIdx) => (
                    <div key={slot} className="grid grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] gap-1">
                      <div className="flex items-center text-[10px] tabular-nums text-muted">{slot}</div>
                      {weekDays.map((day) => {
                        const dayItems = filteredContent.filter((c) => c.plannedDate === day)
                        const card = dayItems[sIdx] ?? (sIdx === 0 && dayItems.length === 0 ? null : null)
                        return (
                          <div key={`${day}-${slot}`} className={cx('glass-inset min-h-[3.75rem] rounded-xl p-1', day === t && 'border-accent/45')}>
                            {card && (
                              <Link
                                href={`/studio?open=${encodeURIComponent(card.id)}`}
                                className="flex h-full flex-col justify-between rounded-lg bg-white/75 p-1.5 text-left shadow-xs transition-colors hover:bg-white"
                              >
                                <span className="text-[9px] font-semibold tracking-wider text-accent uppercase">{PLATFORM[card.platform]}</span>
                                <span className="line-clamp-2 text-[10px] leading-tight font-medium text-fg">{card.title || 'Untitled'}</span>
                                <span className="mt-1 truncate text-[8px] tracking-wider text-muted uppercase">{queueStateLabel(card, creatorName, creativeName)}</span>
                              </Link>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
              {filteredContent.filter((c) => c.plannedDate >= weekDays[0] && c.plannedDate <= weekDays[6]).length === 0 && (
                <p className="mt-2 text-xs text-muted">
                  No briefs scheduled for this week yet. Showing upcoming items in{' '}
                  <button type="button" onClick={() => setQueueView('list')} className="text-accent underline underline-offset-2">
                    List view
                  </button>{' '}
                  or open{' '}
                  <Link href="/studio" className="text-accent underline underline-offset-2">
                    Content Engine
                  </Link>
                  .
                </p>
              )}
            </div>
          ) : (
            <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
              {filteredContent.length === 0 ? (
                <li className="glass-inset rounded-2xl p-6 text-center text-xs text-muted">No briefs match this filter yet.</li>
              ) : (
                [...filteredContent]
                  .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))
                  .slice(0, 8)
                  .map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/studio?open=${encodeURIComponent(c.id)}`}
                        className="glass-inset flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-xs transition-colors hover:bg-white/70"
                      >
                        <Badge tone="neutral">{PLATFORM[c.platform]}</Badge>
                        <span className="min-w-0 flex-1 truncate font-medium text-fg">{c.title || 'Untitled'}</span>
                        <span className="tabular-nums text-muted">{shortDate(c.plannedDate)}</span>
                        <Badge tone={c.approval === 'approved' ? 'ok' : 'accent'}>{queueStateLabel(c, creatorName, creativeName)}</Badge>
                      </Link>
                    </li>
                  ))
              )}
            </ul>
          )}
        </Card>

        {/* Panel 3: Viral Hook Analytics // Performance */}
        <Card className="min-w-0 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium tracking-[0.16em] text-fg uppercase">
              Viral Hook Analytics <span className="text-faint">//</span> Performance
            </h2>
            <Link href="/intelligence" className="text-[11px] font-medium tracking-wider text-accent uppercase hover:underline">
              Full Query →
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="glass-inset min-w-0 rounded-2xl p-3">
              <div className="truncate text-[10px] tracking-[0.08em] text-muted uppercase">Hook Score</div>
              <div className="mt-1.5 text-xl font-light tabular-nums text-fg">{hookStats.avgHookScore ?? UNKNOWN}</div>
            </div>
            <div className="glass-inset min-w-0 rounded-2xl p-3">
              <div className="truncate text-[10px] tracking-[0.08em] text-muted uppercase">Engagement</div>
              <div className="mt-1.5 text-xl font-light tabular-nums text-fg">{hookStats.avgEngagementRate != null ? `${hookStats.avgEngagementRate}%` : UNKNOWN}</div>
            </div>
            <div className="glass-inset min-w-0 rounded-2xl p-3">
              <div className="truncate text-[10px] tracking-[0.08em] text-muted uppercase">Viral Velocity</div>
              <div className="mt-1.5 text-xl font-light tabular-nums text-fg">{hookStats.avgViralVelocity != null ? `${hookStats.avgViralVelocity}x` : UNKNOWN}</div>
            </div>
            <div className="glass-inset min-w-0 rounded-2xl p-3">
              <div className="truncate text-[10px] tracking-[0.08em] text-muted uppercase">Measured Reach</div>
              <div className="mt-1.5 text-xl font-light tabular-nums text-fg">{hookStats.totalMeasuredViews != null ? fmt(hookStats.totalMeasuredViews, 0) : UNKNOWN}</div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-[10px] font-medium tracking-[0.14em] text-muted uppercase">
              <span>Top-Performing Video Hooks ({PLATFORM[velocityPlatform]})</span>
              <span>{hookStats.winningKind ? `Winning: ${hookStats.winningKind}` : 'No measured winner yet'}</span>
            </div>
            {hookStats.topHooks.length === 0 ? (
              <div className="glass-inset rounded-2xl px-4 py-5 text-xs text-muted">
                No measured {PLATFORM[velocityPlatform]} posts yet. Publish via Buffer or import TikTok Studio exports so hook performance populates from real numbers.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] tracking-[0.12em] text-muted uppercase">
                    <tr className="border-b border-ink-600/35">
                      <th scope="col" className="py-1.5 pr-2 font-medium">#</th>
                      <th scope="col" className="py-1.5 pr-2 font-medium">Hook / Title</th>
                      <th scope="col" className="py-1.5 px-2 text-right font-medium">Score</th>
                      <th scope="col" className="py-1.5 px-2 text-right font-medium">Reach</th>
                      <th scope="col" className="py-1.5 pl-2 text-right font-medium">ER</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-600/20">
                    {hookStats.topHooks.slice(0, 4).map((h, i) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-2 font-mono text-faint">{String(i + 1).padStart(2, '0')}</td>
                        <td className="max-w-[14rem] truncate py-2 pr-2 font-medium text-fg" title={h.hookText}>
                          {h.title}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-fg">{h.hookScore ?? UNKNOWN}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-muted">{h.views != null ? fmt(h.views, 0) : UNKNOWN}</td>
                        <td className="py-2 pl-2 text-right tabular-nums text-accent">{h.engagementRate != null ? `${h.engagementRate}%` : UNKNOWN}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>

        {/* Panel 4: Waiting on Creator // Today's Priorities */}
        <Card className="min-w-0 flex flex-col gap-4">
          <h2 className="text-[12px] font-medium tracking-[0.16em] text-fg uppercase">
            Waiting on {creatorName} <span className="text-faint">//</span> Today&apos;s Priorities
          </h2>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Waiting on you */}
            <div className="flex flex-col gap-2">
              <div className="text-[10px] font-medium tracking-[0.14em] text-muted uppercase">Waiting on You</div>
              <Link href="/studio" className="glass-inset flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-medium text-fg transition-colors hover:bg-white/75">
                <span>{toReview.length} Content to Review</span>
                <ChevronRight size={14} strokeWidth={1.6} className="text-muted" />
              </Link>
              <Link href="/engagement" className="glass-inset flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-medium text-fg transition-colors hover:bg-white/75">
                <span>{repliesToReview.length + discoveryReady.length} Replies &amp; Discovery Drafts</span>
                <ChevronRight size={14} strokeWidth={1.6} className="text-muted" />
              </Link>
              <Link href="/revenue" className="glass-inset flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-medium text-fg transition-colors hover:bg-white/75">
                <span>
                  {recentRedemptions} Coupon Redemptions · {recentKeywordLogs} Keyword DMs
                </span>
                <ChevronRight size={14} strokeWidth={1.6} className="text-muted" />
              </Link>
              <Link href="/settings" className="glass-inset flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-medium text-fg transition-colors hover:bg-white/75">
                <span>Brief Fields: {unknowns.length} Unknown</span>
                <ChevronRight size={14} strokeWidth={1.6} className="text-muted" />
              </Link>
            </div>

            {/* Today's Priorities */}
            <div className="glass-inset flex flex-col rounded-2xl p-3.5">
              <div className="mb-2 text-[10px] font-medium tracking-[0.14em] text-muted uppercase">Today&apos;s Priorities</div>
              {todays.length === 0 ? (
                <p className="mb-3 text-xs text-muted">Nothing planned for today. Add one small thing.</p>
              ) : (
                <ul className="mb-3 flex flex-col gap-2">
                  {todays.map((x) => (
                    <li key={x.id}>
                      <Checkbox checked={x.done} onChange={(done) => patch('tasks', x.id, { done })} label={<span className="text-xs">{x.title}</span>} />
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-auto flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  addTask()
                }}
              >
                <Input
                  value={newTask}
                  onChange={(e) => setNewTask(e.target.value)}
                  placeholder="Add a priority for today..."
                  aria-label="New priority"
                  className="py-1.5 text-xs"
                />
                <Button type="submit" size="sm" variant="primary" disabled={!newTask.trim()}>
                  Add
                </Button>
              </form>
              {overdue.length > 0 && (
                <p className="mt-2 text-[11px] text-warn">
                  {overdue.length} earlier task{overdue.length > 1 ? 's' : ''} still open.{' '}
                  <Link className="underline" href="/goals">
                    Pick the smallest next step
                  </Link>
                </p>
              )}
            </div>
          </div>

          <Link href="/agents" className="glass-inset mt-auto flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs text-fg hover:bg-white/75">
            <span className="inline-flex items-center gap-2 font-medium">
              <Sparkles size={14} strokeWidth={1.5} className="text-accent" />
              {analystName} &amp; {creativeName} Agents: {agentsOnline ? 'Active & Syncing' : 'Draft-Only Standby'}
            </span>
            <MiniWave className="text-accent" />
          </Link>
        </Card>
      </div>
    </div>
  )
}
