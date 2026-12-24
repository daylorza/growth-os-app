'use client'

import Link from 'next/link'
import { ArrowUpRight, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Checkbox, Input, ProgressBar } from '../components/ui'
import { WaveformChart, type WaveformPoint } from '../components/WaveformChart'
import { cx } from '../lib/cx'
import { addDays, shortDate, shortDateTime } from '../lib/dates'
import { CONTENT_STATUS, ENGAGEMENT_RATE_FORMULA, HOOK_KIND_LABEL, PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { ageDays, computeHookAnalytics, fmt, latestSnapshot, milestoneProgress, periodChange, sortedSnapshots } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { patch, upsert, useAppState, useSyncStatus, useToday } from '../lib/store'
import { viewWindow } from '../lib/tiktok'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import type { ContentItem, Platform } from '../lib/types'

/**
 * Honest queue state label:
 * "BUFFER QUEUED" appears ONLY when Buffer has actually confirmed the post (status === 'scheduled' && bufferPostId).
 */
function honestQueueState(c: ContentItem, platform: Platform): { label: string; tone: 'ok' | 'accent' | 'neutral' } {
  const targets = (c.targets ?? []).filter((t) => t.platform === platform || c.platform === platform)
  if (targets.some((t) => t.status === 'scheduled' && Boolean(t.bufferPostId))) {
    return { label: 'BUFFER QUEUED', tone: 'ok' }
  }
  if (targets.some((t) => t.status === 'approved')) {
    return { label: 'APPROVED · SENDING TO BUFFER', tone: 'accent' }
  }
  if (c.status === 'published' || targets.some((t) => t.status === 'sent')) {
    return { label: 'LIVE', tone: 'ok' }
  }
  return { label: CONTENT_STATUS[c.status].toUpperCase(), tone: 'neutral' }
}

/** Real scheduled ISO timestamp from an approved/scheduled Buffer target, or null when unscheduled. Never invents time slots. */
function realScheduledAt(c: ContentItem, platform: Platform): string | null {
  const t = (c.targets ?? []).find((x) => (x.platform === platform || c.platform === platform) && x.scheduledAt && ['approved', 'scheduled', 'sent'].includes(x.status))
  return t?.scheduledAt ?? null
}

/**
 * Calm, honest Overview showing four things and nothing else:
 * 1. One insight line (citing measured posts or snapshots, never guessed)
 * 2. Audience Velocity (one focal number + quiet supporting numbers + glowing waveform, collapsing if empty)
 * 3. Waiting on [Creator] (one focal number + actionable review items + today's priorities, collapsing if clear)
 * 4. Content Engine Queue (real scheduled times only, BUFFER QUEUED only when confirmed, collapsing if empty)
 */
export default function Overview() {
  const s = useAppState()
  const sync = useSyncStatus()
  const t = useToday()
  const tk = useTikTok()
  const snaps = useFollowerSnapshots()

  const [platform, setPlatform] = useState<Platform>('tiktok')
  const [newTask, setNewTask] = useState('')
  const [addingTask, setAddingTask] = useState(false)

  const creatorName = s.profile.creatorName || 'Creator'
  const workspaceSource = sync.mode === 'endpoint' ? `Growth OS API · ${sync.lastSync ? shortDateTime(sync.lastSync) : shortDate(t)}` : `Local workspace · ${shortDate(t)}`

  // --- 1. Audience Velocity (strictly per platform, never summed; every number has a named source & date) ---
  const latest = latestSnapshot(snaps, platform)
  const latestAge = ageDays(latest?.date, t)
  const latestStale = latestAge != null && latestAge > 7
  const latestSourceLine = latest
    ? `${latest.source} · ${shortDate(latest.date)}${latestStale ? ` · ${latestAge}d old (stale)` : ''}`
    : 'No source recorded'

  const progress = platform === 'tiktok' && latest ? milestoneProgress(latest.count, s.settings.tiktokGoal) : null
  const win28 = platform === 'tiktok' ? viewWindow(tk.daily, 28) : null
  const win28Dates = platform === 'tiktok' && tk.daily.length ? { from: tk.daily.slice(-28)[0]?.date, to: tk.daily.at(-1)?.date } : null
  const win28Age = ageDays(win28Dates?.to, t)
  const win28Source = win28 && win28Dates?.to
    ? `TikTok Studio export · ${shortDate(win28Dates.from!)}–${shortDate(win28Dates.to)}${win28Age != null && win28Age > 7 ? ` · ${win28Age}d old` : ''}`
    : 'No export loaded'

  const hookStats = computeHookAnalytics(s.content, platform, tk)
  const latestMeasured = hookStats.measuredPosts[0] ?? null

  // Engagement rate uses the single canonical formula: (likes + comments + shares) ÷ views × 100
  const erDisplay =
    win28?.engagement != null
      ? { value: `${win28.engagement.toFixed(1)}%`, source: win28Source }
      : hookStats.avgEngagementRate != null && latestMeasured
        ? { value: `${hookStats.avgEngagementRate}%`, source: `${latestMeasured.source} · ${latestMeasured.measuredAt ? shortDate(latestMeasured.measuredAt) : shortDate(t)}` }
        : { value: UNKNOWN, source: 'No measured engagement source' }

  const waveformPoints: WaveformPoint[] =
    platform === 'tiktok' && tk.followers.length >= 2
      ? tk.followers.slice(-30).map((f) => ({
          date: f.date,
          primary: f.count,
          secondary: tk.daily.find((d) => d.date === f.date)?.views,
        }))
      : sortedSnapshots(snaps, platform)
          .slice(-30)
          .map((x) => ({ date: x.date, primary: x.count }))

  const period28 = periodChange(snaps, platform, addDays(t, -28), t)
  const net28 =
    period28 != null
      ? `${period28.net >= 0 ? '+' : ''}${period28.net} net`
      : waveformPoints.length >= 2
        ? `${waveformPoints.at(-1)!.primary - waveformPoints[0].primary >= 0 ? '+' : ''}${waveformPoints.at(-1)!.primary - waveformPoints[0].primary} net`
        : null
  const growth28 =
    period28?.pct != null
      ? `${period28.pct >= 0 ? '+' : ''}${fmt(period28.pct)}%`
      : waveformPoints.length >= 2 && waveformPoints[0].primary > 0
        ? `${((waveformPoints.at(-1)!.primary - waveformPoints[0].primary) / waveformPoints[0].primary) * 100 >= 0 ? '+' : ''}${fmt(((waveformPoints.at(-1)!.primary - waveformPoints[0].primary) / waveformPoints[0].primary) * 100)}%`
        : null

  const hasAudienceData = Boolean(latest || win28 || waveformPoints.length >= 2)

  // --- 2. Waiting on Creator ---
  const toReview = s.content.filter((c) => c.status === 'needs_review' || (c.status === 'draft' && c.approval === 'pending'))
  const repliesToReview = s.engagements.filter((e) => e.status === 'drafted' || e.status === 'escalated')
  const discoveryReady = (s.discoveryTargets ?? []).filter((d) => d.status === 'drafted' || d.status === 'new')
  const todays = s.tasks.filter((x) => x.date === t)
  const openTasks = s.tasks.filter((x) => x.date <= t && !x.done)
  const waitingTotal = toReview.length + repliesToReview.length + discoveryReady.length + openTasks.length
  const waitingClear = waitingTotal === 0 && todays.length === 0

  const addTask = () => {
    if (!newTask.trim()) return
    upsert('tasks', { id: nextId('T', s.tasks), title: newTask.trim(), owner: 'creator', date: t, done: false, nextSmallestAction: '' })
    setNewTask('')
    setAddingTask(false)
  }

  // --- 3. Content Engine Queue (real scheduled times only, never list position) ---
  const upcomingContent = s.content
    .filter((c) => c.status !== 'killed' && c.status !== 'published' && (c.platform === platform || (c.targets ?? []).some((x) => x.platform === platform)))
    .map((c) => ({ item: c, scheduledAt: realScheduledAt(c, platform), state: honestQueueState(c, platform) }))
    .sort((a, b) => {
      if (a.scheduledAt && b.scheduledAt) return a.scheduledAt.localeCompare(b.scheduledAt)
      if (a.scheduledAt) return -1
      if (b.scheduledAt) return 1
      return a.item.plannedDate.localeCompare(b.item.plannedDate)
    })

  // --- 4. One Insight Line (strictly grounded in measured posts or snapshots) ---
  const insightLine = hookStats.winningKind
    ? {
        text: `${HOOK_KIND_LABEL[hookStats.winningKind]} hooks lead on ${PLATFORM[platform]} (${hookStats.winnerReason})`,
        source: `Hook query · ${PLATFORM[platform]} · ${shortDate(t)}`,
        href: '/intelligence',
      }
    : latestMeasured
      ? {
          text: `Top measured ${PLATFORM[platform]} post: ${latestMeasured.id} "${latestMeasured.title}" — ${fmt(latestMeasured.views, 0)} views${latestMeasured.engagementRate != null ? `, ${latestMeasured.engagementRate}% ER` : ''}. ${hookStats.winnerReason}`,
          source: `${latestMeasured.source}${latestMeasured.measuredAt ? ` · ${shortDate(latestMeasured.measuredAt)}` : ''}`,
          href: '/intelligence',
        }
      : latest && period28
        ? {
            text: `${PLATFORM[platform]} grew ${period28.net >= 0 ? '+' : ''}${period28.net} followers (${fmt(period28.pct)}%) from ${shortDate(period28.start.date)} to ${shortDate(period28.end.date)}.`,
            source: latestSourceLine,
            href: '/audience',
          }
        : {
            text: `No measured ${PLATFORM[platform]} insight yet — waiting for 24h / 72h / 7d Buffer checkpoints or platform snapshots.`,
            source: 'Source: UNKNOWN',
            href: '/intelligence',
          }

  return (
    <div className="flex max-w-full flex-col gap-7 overflow-x-clip">
      {/* Minimal serene header: title + platform switcher (never sums platforms) */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div>
          <p className="text-[10px] font-medium tracking-[0.24em] text-muted uppercase">
            {s.profile.brandName || 'Growth OS'}
          </p>
          <h1 className="mt-1 text-3xl font-extralight tracking-[0.04em] text-fg sm:text-4xl">
            Overview
          </h1>
        </div>

        <div className="glass-pill flex items-center gap-1 rounded-full p-1" role="group" aria-label="Select platform">
          {PLATFORMS.map((pf) => (
            <button
              key={pf}
              type="button"
              aria-pressed={platform === pf}
              onClick={() => setPlatform(pf)}
              className={cx(
                'rounded-full px-4 py-1.5 text-[11px] font-medium tracking-[0.14em] uppercase transition-colors',
                platform === pf ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:bg-white/55 hover:text-fg',
              )}
            >
              {PLATFORM[pf]}
            </button>
          ))}
        </div>
      </header>

      {/* 1. ONE INSIGHT LINE */}
      <Link
        href={insightLine.href}
        aria-label="Primary insight"
        className="glass-panel group flex items-center justify-between gap-3 rounded-[24px] px-5 py-4 transition-colors hover:bg-white/55 sm:rounded-full sm:px-6"
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-light text-fg">{insightLine.text}</p>
          <p className="mt-0.5 text-[11px] tracking-[0.06em] text-muted">{insightLine.source}</p>
        </div>
        <span className="glass-orb flex size-9 shrink-0 items-center justify-center rounded-full text-accent transition-transform group-hover:translate-x-0.5">
          <ArrowUpRight size={15} strokeWidth={1.35} />
        </span>
      </Link>

      {/* 2. AUDIENCE VELOCITY (collapses to a single quiet line if no real data) */}
      {!hasAudienceData ? (
        <section aria-labelledby="velocity-heading" className="glass-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[24px] px-5 py-5 sm:px-7">
          <div>
            <h2 id="velocity-heading" className="text-[11px] font-medium tracking-[0.2em] text-muted uppercase">
              Audience Velocity · {PLATFORM[platform]}
            </h2>
            <p className="mt-1 text-sm font-light text-muted">
              UNKNOWN — no snapshot or platform export recorded for {PLATFORM[platform]} yet.
            </p>
          </div>
          <Link href="/audience" className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs text-fg hover:bg-white/75">
            Record snapshot <ChevronRight size={13} strokeWidth={1.4} />
          </Link>
        </section>
      ) : (
        <Card className="min-w-0 flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="velocity-heading" className="text-[11px] font-medium tracking-[0.22em] text-muted uppercase">
                Audience Velocity · {PLATFORM[platform]}
              </h2>
              {/* ONE focal number */}
              <div className="mt-3 text-5xl font-extralight tracking-tight tabular-nums text-fg sm:text-6xl">
                {latest ? latest.count.toLocaleString('en-US') : UNKNOWN}
              </div>
              <p className="mt-1.5 text-[11px] tracking-[0.04em] text-muted">
                {PLATFORM[platform]} followers · {latestSourceLine}
              </p>
            </div>

            {/* Quiet supporting numbers */}
            <div className="flex flex-wrap gap-6 sm:gap-8 sm:text-right">
              <div>
                <div className="text-[10px] font-medium tracking-[0.18em] text-muted uppercase">Views / 28d</div>
                <div className="mt-1 text-2xl font-extralight tabular-nums text-fg">{win28 ? fmt(win28.views, 0) : UNKNOWN}</div>
                <div className="mt-0.5 text-[10px] text-muted">{win28Source}</div>
              </div>
              <div>
                <div className="text-[10px] font-medium tracking-[0.18em] text-muted uppercase">Engagement Rate</div>
                <div className="mt-1 text-2xl font-extralight tabular-nums text-fg">{erDisplay.value}</div>
                <div className="mt-0.5 text-[10px] text-muted">{erDisplay.source}</div>
              </div>
            </div>
          </div>

          {progress && (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between text-xs text-muted">
                <span className="tabular-nums">
                  {latest!.count.toLocaleString('en-US')} / {s.settings.tiktokGoal.toLocaleString('en-US')} goal
                </span>
                <span className="tracking-[0.14em] uppercase tabular-nums">{Math.round(progress.pct)}%</span>
              </div>
              <ProgressBar pct={progress.pct} label="Progress to the follower goal" />
            </div>
          )}

          {waveformPoints.length >= 2 && (
            <WaveformChart
              points={waveformPoints}
              netLabel={net28}
              growthLabel={growth28}
              sourceLabel={`Engagement rate = ${ENGAGEMENT_RATE_FORMULA} · Source: ${latestSourceLine}`}
            />
          )}
        </Card>
      )}

      {/* 3 & 4. WAITING ON CREATOR + CONTENT ENGINE QUEUE */}
      <div className="grid gap-7 lg:grid-cols-2">
        {/* 3. WAITING ON CREATOR (collapses to a single quiet line if clear) */}
        {waitingClear && !addingTask ? (
          <section aria-labelledby="waiting-heading" className="glass-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[24px] px-5 py-5 sm:px-7">
            <div>
              <h2 id="waiting-heading" className="text-[11px] font-medium tracking-[0.2em] text-muted uppercase">
                Waiting on {creatorName}
              </h2>
              <p className="mt-1 text-sm font-light text-muted">
                0 items waiting · Clear ({workspaceSource}).
              </p>
            </div>
            <Button size="sm" onClick={() => setAddingTask(true)}>
              <Plus size={13} strokeWidth={1.5} /> Add priority
            </Button>
          </section>
        ) : (
          <Card className="min-w-0 flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="waiting-heading" className="text-[11px] font-medium tracking-[0.22em] text-muted uppercase">
                  Waiting on {creatorName}
                </h2>
                <div className="mt-3 text-5xl font-extralight tracking-tight tabular-nums text-fg">{waitingTotal}</div>
                <p className="mt-1.5 text-[11px] text-muted">Items requiring your decision · {workspaceSource}</p>
              </div>
              <button
                type="button"
                aria-label="Add priority"
                onClick={() => setAddingTask((v) => !v)}
                className="glass-orb flex size-10 items-center justify-center rounded-full text-accent hover:bg-white/80"
              >
                <Plus size={16} strokeWidth={1.35} />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {toReview.length > 0 && (
                <Link href="/studio" className="glass-inset flex items-center justify-between rounded-2xl px-4 py-3 text-sm font-light text-fg hover:bg-white/70">
                  <span>{toReview.length} content brief{toReview.length === 1 ? '' : 's'} to review</span>
                  <ChevronRight size={15} strokeWidth={1.35} className="text-muted" />
                </Link>
              )}
              {(repliesToReview.length + discoveryReady.length) > 0 && (
                <Link href="/engagement" className="glass-inset flex items-center justify-between rounded-2xl px-4 py-3 text-sm font-light text-fg hover:bg-white/70">
                  <span>{repliesToReview.length + discoveryReady.length} reply &amp; discovery draft{(repliesToReview.length + discoveryReady.length) === 1 ? '' : 's'}</span>
                  <ChevronRight size={15} strokeWidth={1.35} className="text-muted" />
                </Link>
              )}
            </div>

            {(todays.length > 0 || addingTask) && (
              <div className="flex flex-col gap-2.5 border-t border-white/50 pt-4">
                <div className="text-[10px] font-medium tracking-[0.18em] text-muted uppercase">Today</div>
                {todays.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {todays.map((x) => (
                      <li key={x.id}>
                        <Checkbox checked={x.done} onChange={(done) => patch('tasks', x.id, { done })} label={<span className="text-sm font-light">{x.title}</span>} />
                      </li>
                    ))}
                  </ul>
                )}
                {addingTask && (
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      addTask()
                    }}
                  >
                    <Input value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder="Add one priority for today..." aria-label="New priority" />
                    <Button type="submit" size="sm" variant="primary" disabled={!newTask.trim()}>Add</Button>
                  </form>
                )}
              </div>
            )}
          </Card>
        )}

        {/* 4. CONTENT ENGINE QUEUE (real scheduled times only, collapses if empty) */}
        {upcomingContent.length === 0 ? (
          <section aria-labelledby="queue-heading" className="glass-panel flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[24px] px-5 py-5 sm:px-7">
            <div>
              <h2 id="queue-heading" className="text-[11px] font-medium tracking-[0.2em] text-muted uppercase">
                Content Engine Queue · {PLATFORM[platform]}
              </h2>
              <p className="mt-1 text-sm font-light text-muted">
                0 posts queued · Empty ({workspaceSource}).
              </p>
            </div>
            <Link href="/studio" className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs text-fg hover:bg-white/75">
              <Plus size={13} strokeWidth={1.4} /> New brief
            </Link>
          </section>
        ) : (
          <Card className="min-w-0 flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="queue-heading" className="text-[11px] font-medium tracking-[0.22em] text-muted uppercase">
                  Content Engine Queue · {PLATFORM[platform]}
                </h2>
                <div className="mt-3 text-5xl font-extralight tracking-tight tabular-nums text-fg">{upcomingContent.length}</div>
                <p className="mt-1.5 text-[11px] text-muted">Active briefs &amp; confirmed schedules · {workspaceSource}</p>
              </div>
              <Link
                href="/studio"
                aria-label="Open Content Engine"
                className="glass-orb flex size-10 items-center justify-center rounded-full text-accent hover:bg-white/80"
              >
                <Plus size={16} strokeWidth={1.35} />
              </Link>
            </div>

            <ul className="flex flex-col gap-2">
              {upcomingContent.slice(0, 5).map(({ item: c, scheduledAt, state }) => (
                <li key={c.id}>
                  <Link
                    href={`/studio?open=${encodeURIComponent(c.id)}`}
                    className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm transition-colors hover:bg-white/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-normal text-fg">{c.title || 'Untitled brief'}</div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-muted">
                        {scheduledAt ? `Scheduled ${shortDateTime(scheduledAt)}` : `Planned ${shortDate(c.plannedDate)} · Time UNKNOWN`}
                      </div>
                    </div>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  )
}
