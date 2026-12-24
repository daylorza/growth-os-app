'use client'

import { Activity, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, ConfirmButton, CopyButton, Empty, Field, Input, Mono, PageHeader, Select, Textarea } from '../components/ui'
import { cx } from '../lib/cx'
import { addDays, shortDate, weekRange } from '../lib/dates'
import { ENGAGEMENT_RATE_FORMULA, EXPERIMENT_STATUS, HOOK_KIND_LABEL, PILLARS, PLATFORM, PLATFORMS, UNKNOWN } from '../lib/labels'
import { computeHookAnalytics, fmt, per1k, periodChange, pillarMix } from '../lib/metrics'
import { nextId } from '../lib/rules'
import { patch, remove, upsert, useAppState, useToday } from '../lib/store'
import { useFollowerSnapshots, useTikTok } from '../lib/tiktokData'
import type { AppState, AudienceReport, Experiment, FollowerSnapshot, Platform } from '../lib/types'

const EXP_FIELDS: [keyof Experiment, string, boolean?][] = [
  ['hypothesis', 'Hypothesis', true],
  ['change', 'One main change'],
  ['audiencePillar', 'Audience / pillar'],
  ['posts', 'Posts and dates'],
  ['primaryMetric', 'Primary metric'],
  ['baseline', 'Comparison / baseline'],
  ['window', 'Observation window'],
  ['result', 'Result', true],
  ['confidence', 'Confidence and limitations', true],
  ['nextAction', 'Next action'],
]

const REPORT_FIELDS: [keyof AudienceReport, string][] = [
  ['repeatedQuestions', 'Repeated questions'],
  ['evidence', 'Evidence (links, comment IDs)'],
  ['objections', 'Objections'],
  ['requestedTopics', 'Requested topics'],
  ['businessSignals', 'Business signals'],
  ['opportunities', 'Three content opportunities'],
  ['limitations', 'Uncertainty and sample limits'],
]

function weeklyReport(s: AppState, snaps: FollowerSnapshot[], on: string) {
  const { start, end } = weekRange(on)
  const lines: string[] = [`# Weekly summary · ${start} to ${end}`, '']
  const tt = snaps.filter((x) => x.platform === 'tiktok').sort((a, b) => a.date.localeCompare(b.date))
  const baseline = tt.filter((x) => x.date <= s.settings.campaignStart).at(-1) ?? tt[0]
  lines.push(`**Baseline:** ${baseline ? `${baseline.count} TikTok followers on ${baseline.date} (${baseline.verified ? 'verified' : 'unverified'})` : UNKNOWN}`)

  const thisWeek = s.content.filter((c) => c.plannedDate >= start && c.plannedDate <= end)
  const published = s.content.filter((c) => c.status === 'published' && c.publishedAt >= start && c.publishedAt <= end)
  lines.push(`**Publishing vs plan:** ${published.length} published of ${thisWeek.length} planned (TikTok target ${s.settings.weeklyTikTokTarget})`)

  for (const p of PLATFORMS) {
    const ch = periodChange(snaps, p, addDays(start, -1), end)
    lines.push(`**${PLATFORM[p]} followers:** ${ch ? `${ch.start.count} → ${ch.end.count} (net ${ch.net}, ${fmt(ch.pct)}%)${ch.verified ? '' : ' · includes unverified data'}` : 'Unavailable: needs two snapshots this week'}`)
  }

  for (const p of PLATFORMS) {
    const ranked = published
      .filter((c) => c.platform === p && per1k(c.metrics.shares, c.metrics.views) != null)
      .sort((a, b) => per1k(b.metrics.shares, b.metrics.views)! - per1k(a.metrics.shares, a.metrics.views)!)
    if (ranked.length >= 2) {
      const [best, worst] = [ranked[0], ranked.at(-1)!]
      lines.push(`**${PLATFORM[p]} best / weakest (shares per 1k):** ${best.id} ${fmt(per1k(best.metrics.shares, best.metrics.views))} · ${worst.id} ${fmt(per1k(worst.metrics.shares, worst.metrics.views))}`)
    } else lines.push(`**${PLATFORM[p]} best / weakest:** Unavailable: fewer than two comparable posts with metrics`)
  }

  const report = [...s.reports].sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]
  lines.push(`**Audience questions:** ${report?.repeatedQuestions || UNKNOWN}`)
  const leads = s.leads.filter((l) => l.createdAt >= start && l.createdAt <= end)
  lines.push(`**Qualified leads this week:** ${leads.length}`)
  lines.push(`**Coupon redemptions:** ${(s.couponRedemptions ?? []).length} · **Keyword DMs logged:** ${(s.campaignLogs ?? []).length}`)
  const exp = s.experiments.find((x) => x.status === 'running') ?? s.experiments.find((x) => x.status === 'planned')
  lines.push(`**Experiment:** ${exp ? `${exp.id} · ${exp.hypothesis} · limitations: ${exp.confidence || UNKNOWN}` : 'None running'}`)
  lines.push('', '**What to make next:**', '1. ', '2. ', '3. ', '', '_Missing data is labelled UNKNOWN. Platforms are never summed._')
  return lines.join('\n')
}

export default function ContentIntelligence() {
  const s = useAppState()
  const tk = useTikTok()
  const snaps = useFollowerSnapshots()
  const t = useToday()
  const [selectedPlatform, setSelectedPlatform] = useState<Platform>('tiktok')
  const report = weeklyReport(s, snaps, t)
  const mix = pillarMix(s.content)
  const total = mix.reduce((n, m) => n + m.count, 0)
  const hookStats = computeHookAnalytics(s.content, selectedPlatform, tk)
  const { start, end } = weekRange(t)
  const growth = periodChange(snaps, selectedPlatform, addDays(start, -1), end)
  const topPost = hookStats.measuredPosts[0] ?? null
  const flopPost = hookStats.measuredPosts.length >= 2 ? hookStats.measuredPosts.at(-1)! : null

  return (
    <>
      <PageHeader
        eyebrow="04 / Hooks & Decision Analytics"
        title="Which hook format wins — a query, not a guess"
        right={
          <div className="glass-pill flex rounded-full p-0.5 text-xs" role="group" aria-label="Select platform for hook analytics">
            {PLATFORMS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={selectedPlatform === p}
                onClick={() => setSelectedPlatform(p)}
                className={cx('rounded-full px-3 py-1 font-medium transition-colors', selectedPlatform === p ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:text-fg')}
              >
                {PLATFORM[p]}
              </button>
            ))}
          </div>
        }
      >
        Raw measured values only (views, likes, comments, shares, engagement rate) tied to hook formats explicitly tagged at approval time. Engagement rate = {ENGAGEMENT_RATE_FORMULA}, computed identically across Buffer, TikTok Studio, and logged metrics. Platforms are never summed.
      </PageHeader>

      {/* Hook Format Performance Query */}
      <Card>
        <CardTitle
          icon={<Activity size={17} strokeWidth={1.5} />}
          right={
            <Badge tone={hookStats.winningKind ? 'ok' : 'neutral'}>
              {hookStats.winningKind ? `Winner: ${HOOK_KIND_LABEL[hookStats.winningKind]}` : 'Winner: UNKNOWN'}
            </Badge>
          }
        >
          Hook Format Comparison · {PLATFORM[selectedPlatform]}
        </CardTitle>

        <p className="mb-4 text-xs leading-relaxed text-muted">
          {hookStats.winnerReason}
          {hookStats.untaggedCount > 0 && ` (${hookStats.untaggedCount} untagged post${hookStats.untaggedCount === 1 ? '' : 's'} excluded — never regex-guessed.)`}
        </p>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {hookStats.byKind.map((k) => {
            const winner = hookStats.winningKind === k.kind
            return (
              <div key={k.kind} className={cx('glass-inset flex flex-col rounded-2xl p-4', winner && 'border-accent/60 bg-white/75')}>
                <div className="flex min-h-[2rem] items-start justify-between gap-2">
                  <span className="text-[11px] font-medium tracking-[0.14em] uppercase">{HOOK_KIND_LABEL[k.kind]}</span>
                  {winner ? (
                    <Badge tone="ok">Leader</Badge>
                  ) : k.moreNeeded > 0 ? (
                    <Badge tone="neutral">{k.moreNeeded} more</Badge>
                  ) : (
                    <Badge tone="accent">{k.measuredCount} measured</Badge>
                  )}
                </div>
                <div className="mt-3 text-2xl font-extralight tabular-nums">
                  {k.avgEr != null ? `${k.avgEr}%` : UNKNOWN} <span className="text-xs text-muted">avg ER</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-muted">Measured</dt><dd className="tabular-nums font-medium">{k.measuredCount} / {hookStats.minPostsPerFormat} min</dd></div>
                  <div><dt className="text-muted">Avg views</dt><dd className="tabular-nums font-medium">{k.avgViews != null ? fmt(k.avgViews, 0) : UNKNOWN}</dd></div>
                  <div><dt className="text-muted">Avg likes</dt><dd className="tabular-nums font-medium">{k.avgLikes != null ? fmt(k.avgLikes, 0) : UNKNOWN}</dd></div>
                  <div><dt className="text-muted">Avg shares</dt><dd className="tabular-nums font-medium">{k.avgShares != null ? fmt(k.avgShares, 0) : UNKNOWN}</dd></div>
                </dl>
                {k.postIds.length > 0 && (
                  <p className="mt-2 truncate text-[10px] text-muted">Cited: {k.postIds.join(', ')}</p>
                )}
              </div>
            )
          })}
        </div>

        {/* Raw measured posts table (collapsed to a single quiet line if none) */}
        {hookStats.measuredPosts.length === 0 ? (
          <p className="mt-4 text-xs text-muted">
            No measured {PLATFORM[selectedPlatform]} posts yet — publish via Buffer to capture 24h / 72h / 7d checkpoints or import TikTok Studio exports.
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto" role="region" aria-label="Measured posts" tabIndex={0}>
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="text-[10px] tracking-[0.14em] text-muted uppercase">
                <tr className="border-b border-ink-600/35">
                  <th scope="col" className="py-2 pr-3 font-medium">Post</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Hook tag</th>
                  <th scope="col" className="py-2 px-2 text-right font-medium">Views</th>
                  <th scope="col" className="py-2 px-2 text-right font-medium">Likes</th>
                  <th scope="col" className="py-2 px-2 text-right font-medium">Comments</th>
                  <th scope="col" className="py-2 px-2 text-right font-medium">Shares</th>
                  <th scope="col" className="py-2 px-2 text-right font-medium">ER</th>
                  <th scope="col" className="py-2 pl-2 font-medium">Source &amp; Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-600/20">
                {hookStats.measuredPosts.slice(0, 10).map((row) => (
                  <tr key={row.id}>
                    <td className="max-w-[14rem] truncate py-2 pr-3 font-medium text-fg" title={row.title}>
                      <Mono>{row.id}</Mono> {row.title}
                    </td>
                    <td className="py-2 pr-3">{row.hookKind ? HOOK_KIND_LABEL[row.hookKind] : 'Untagged'}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.views != null ? fmt(row.views, 0) : UNKNOWN}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.likes != null ? fmt(row.likes, 0) : UNKNOWN}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.comments != null ? fmt(row.comments, 0) : UNKNOWN}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{row.shares != null ? fmt(row.shares, 0) : UNKNOWN}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-accent">{row.engagementRate != null ? `${row.engagementRate}%` : UNKNOWN}</td>
                    <td className="py-2 pl-2 text-muted">{row.source}{row.measuredAt ? ` · ${shortDate(row.measuredAt)}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Per-Platform Weekly Summary: What Grew / What Flopped / What to Make Next (every claim cites posts) */}
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <div className="glass-inset rounded-2xl p-4">
            <div className="text-[10px] font-medium tracking-[0.16em] text-ok uppercase">What Grew · {PLATFORM[selectedPlatform]}</div>
            <p className="mt-2 text-sm font-normal text-fg">
              {growth ? `${growth.net >= 0 ? '+' : ''}${growth.net} followers (${fmt(growth.pct)}%)` : 'Follower delta: UNKNOWN'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {topPost
                ? `Cited: ${topPost.id} "${topPost.title}" — ${fmt(topPost.views, 0)} views, ${topPost.engagementRate != null ? `${topPost.engagementRate}% ER` : 'ER UNKNOWN'} (${topPost.source}${topPost.measuredAt ? `, ${shortDate(topPost.measuredAt)}` : ''}).`
                : 'No measured posts yet to cite.'}
            </p>
          </div>
          <div className="glass-inset rounded-2xl p-4">
            <div className="text-[10px] font-medium tracking-[0.16em] text-warn uppercase">What Flopped</div>
            <p className="mt-2 text-sm font-normal text-fg">
              {flopPost ? `${flopPost.id} · ${flopPost.title}` : 'UNKNOWN (need ≥ 2 measured posts)'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {flopPost
                ? `${fmt(flopPost.views, 0)} views · ${flopPost.engagementRate != null ? `${flopPost.engagementRate}% ER` : 'ER UNKNOWN'} (${flopPost.source}${flopPost.measuredAt ? `, ${shortDate(flopPost.measuredAt)}` : ''})`
                : 'Compare at least two measured posts on the same platform.'}
            </p>
          </div>
          <div className="glass-inset rounded-2xl p-4">
            <div className="text-[10px] font-medium tracking-[0.16em] text-accent uppercase">What to Make Next</div>
            <p className="mt-2 text-xs leading-relaxed text-fg">
              {hookStats.winningKind
                ? `Run two ${HOOK_KIND_LABEL[hookStats.winningKind]} briefs next week on ${PLATFORM[selectedPlatform]} (cited: ${hookStats.byKind.find((k) => k.kind === hookStats.winningKind)?.postIds.join(', ')}).`
                : hookStats.measuredPosts.length > 0
                  ? hookStats.winnerReason
                  : `No measured ${PLATFORM[selectedPlatform]} posts yet — recommendations cannot cite measured results until 24h / 72h / 7d checkpoints arrive.`}
            </p>
          </div>
        </div>
      </Card>

      <Card className="mt-4">
        <CardTitle right={<span className="text-xs text-muted">{total} items counted</span>}>Content mix vs starting hypothesis</CardTitle>
        <div className="flex flex-col gap-3">
          {mix.map((m) => (
            <div key={m.pillar} className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,12rem)_1fr_5rem]">
              <span className="truncate" title={PILLARS[m.pillar].note}>{PILLARS[m.pillar].label}</span>
              <div className="relative order-last col-span-2 h-2 rounded-full bg-ink-600/35 sm:order-none sm:col-span-1" aria-hidden>
                <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${m.actual}%` }} />
                <div className="absolute -inset-y-1 w-0.5 bg-fg/75" style={{ left: `${m.target}%` }} title={`Target ${m.target}%`} />
              </div>
              <span className="text-right text-xs tabular-nums text-muted"><span className="sr-only">Actual </span>{Math.round(m.actual)}%<span aria-hidden> / </span><span className="sr-only">, target </span>{m.target}%</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-faint">Vertical tick = starting target. Ratios are hypotheses to adjust on evidence.</p>
      </Card>

      <Card className="mt-4">
        <CardTitle
          right={
            <Button size="sm" onClick={() => upsert('experiments', { id: nextId('X', s.experiments), hypothesis: '', change: '', audiencePillar: '', posts: '', primaryMetric: '', baseline: '', window: '', result: '', confidence: '', nextAction: '', status: 'planned' })}>
              <Plus size={14} /> New experiment
            </Button>
          }
        >
          Experiment log
        </CardTitle>
        {s.experiments.length === 0 ? (
          <Empty title="No experiments yet">Start with one hook or format change.</Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {s.experiments.map((x) => (
              <details key={x.id} className="glass-inset rounded-2xl">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
                  <Mono>{x.id}</Mono>
                  <span className="min-w-0 flex-1 truncate">{x.hypothesis || 'Untitled hypothesis'}</span>
                  <Badge tone={x.status === 'running' ? 'accent' : x.status === 'done' ? 'ok' : 'neutral'}>{EXPERIMENT_STATUS[x.status]}</Badge>
                </summary>
                <div className="grid gap-3 border-t border-ink-600/30 p-4 sm:grid-cols-2">
                  {EXP_FIELDS.map(([k, label, wide]) => (
                    <Field key={k} label={label} className={wide ? 'sm:col-span-2' : undefined}>
                      {(id) => <Textarea id={id} rows={wide ? 2 : 1} value={String(x[k] ?? '')} onChange={(e) => patch('experiments', x.id, { [k]: e.target.value })} />}
                    </Field>
                  ))}
                  <Field label="Status">{(id) => <Select id={id} options={EXPERIMENT_STATUS} value={x.status} onChange={(status) => patch('experiments', x.id, { status })} />}</Field>
                  <div className="flex items-end justify-end">
                    <ConfirmButton size="sm" variant="ghost" message={`Delete ${x.id}?`} onConfirm={() => remove('experiments', x.id)}><Trash2 size={14} /> Delete</ConfirmButton>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle
          right={
            <Button size="sm" onClick={() => upsert('reports', { id: nextId('R', s.reports), weekOf: weekRange().start, repeatedQuestions: '', evidence: '', objections: '', requestedTopics: '', businessSignals: '', opportunities: '', limitations: '' })}>
              <Plus size={14} /> New weekly report
            </Button>
          }
        >
          What my audience is telling us
        </CardTitle>
        {s.reports.length === 0 ? (
          <Empty title="No audience report yet">{s.profile.agents.analyst.name} fills this in weekly from real comments and mentions.</Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {[...s.reports].sort((a, b) => b.weekOf.localeCompare(a.weekOf)).map((r) => (
              <details key={r.id} className="glass-inset rounded-2xl" open={r === s.reports.at(-1)}>
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
                  <Mono>{r.id}</Mono> Week of {r.weekOf}
                </summary>
                <div className="grid gap-3 border-t border-ink-600/30 p-4 sm:grid-cols-2">
                  <Field label="Week of">{(id) => <Input id={id} type="date" value={r.weekOf} onChange={(e) => patch('reports', r.id, { weekOf: e.target.value })} />}</Field>
                  <div />
                  {REPORT_FIELDS.map(([k, label]) => (
                    <Field key={k} label={label}>
                      {(id) => <Textarea id={id} value={String(r[k] ?? '')} onChange={(e) => patch('reports', r.id, { [k]: e.target.value })} />}
                    </Field>
                  ))}
                  <div className="flex items-end justify-end sm:col-span-2">
                    <ConfirmButton size="sm" variant="ghost" message={`Delete ${r.id}?`} onConfirm={() => remove('reports', r.id)}><Trash2 size={14} /> Delete</ConfirmButton>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle right={<CopyButton text={report} label="Copy summary" />}>Weekly summary draft</CardTitle>
        <pre className="glass-inset overflow-x-auto rounded-2xl p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-fg">{report}</pre>
      </Card>
    </>
  )
}
