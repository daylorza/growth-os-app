import { PILLARS } from './labels'
import type { TikTokSnapshot } from './tiktok'
import type { ContentItem, FollowerSnapshot, HookKind, Pillar, Platform } from './types'

export const netFollowers = (start: number, end: number) => end - start

export const growthPct = (start: number, end: number): number | null =>
  start > 0 ? ((end - start) / start) * 100 : null

export const per1k = (count: number | undefined, views: number | undefined): number | null =>
  count == null || !views ? null : (count / views) * 1000

export const profileToFollow = (
  follows: number | undefined,
  visits: number | undefined,
  sameCohort: boolean | undefined,
): number | null => (sameCohort && follows != null && visits ? (follows / visits) * 100 : null)

export const fmt = (v: number | null | undefined, digits = 1) =>
  v == null || Number.isNaN(v) ? 'Unavailable' : v.toLocaleString('en-US', { maximumFractionDigits: digits })

export function sortedSnapshots(snaps: FollowerSnapshot[], platform: Platform) {
  return snaps.filter((s) => s.platform === platform).sort((a, b) => a.date.localeCompare(b.date))
}

export function latestSnapshot(snaps: FollowerSnapshot[], platform: Platform) {
  return sortedSnapshots(snaps, platform).at(-1)
}

export function periodChange(snaps: FollowerSnapshot[], platform: Platform, from: string, to: string) {
  const inRange = sortedSnapshots(snaps, platform).filter((s) => s.date >= from && s.date <= to)
  if (inRange.length < 2) return null
  const start = inRange[0]
  const end = inRange.at(-1)!
  return {
    start,
    end,
    net: netFollowers(start.count, end.count),
    pct: growthPct(start.count, end.count),
    verified: inRange.every((s) => s.verified),
  }
}

export function pillarMix(items: ContentItem[]) {
  const counted = items.filter((i) => i.status !== 'failed')
  const total = counted.length
  return (Object.keys(PILLARS) as Pillar[]).map((p) => {
    const n = counted.filter((i) => i.pillar === p).length
    return { pillar: p, count: n, actual: total ? (n / total) * 100 : 0, target: PILLARS[p].target }
  })
}

export function milestoneProgress(current: number | undefined, goal: number) {
  if (current == null || goal <= 0) return null
  return { pct: Math.min(100, (current / goal) * 100), remaining: Math.max(0, goal - current) }
}

export interface HookRow {
  id: string
  title: string
  platform: Platform
  hookKind: HookKind
  hookText: string
  views: number | null
  engagementRate: number | null
  viralVelocity: number | null
  hookScore: number | null
  source: string
}

/**
 * Computes live hook analytics for one platform from published content items (including Buffer target metrics)
 * and TikTok Studio video exports. Never sums across platforms; missing values remain null (displayed as UNKNOWN).
 */
export function computeHookAnalytics(content: ContentItem[], platform: Platform, tk?: TikTokSnapshot | null) {
  const raw: { id: string; title: string; hookKind: HookKind; hookText: string; views: number | null; er: number | null; source: string }[] = []

  for (const c of content) {
    if (c.status !== 'published') continue
    const target = (c.targets ?? []).find((t) => t.platform === platform && t.status === 'sent' && t.metrics?.values.length)
    let views: number | null = null
    let er: number | null = null
    let source = ''

    if (target?.metrics) {
      const find = (types: string[]) => target.metrics!.values.find((v) => types.includes(v.type.toLowerCase()))?.value ?? null
      views = find(['views', 'impressions', 'reach'])
      const reportedEr = find(['engagementrate', 'engagement_rate'])
      const likes = find(['likes', 'reactions'])
      const comments = find(['comments', 'replies'])
      const shares = find(['shares', 'reposts', 'retweets'])
      er = reportedEr ?? (views && views > 0 && (likes != null || comments != null || shares != null) ? (((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 100 : null)
      source = 'Buffer'
    } else if (c.platform === platform && c.metrics) {
      views = typeof c.metrics.views === 'number' ? c.metrics.views : null
      const engaged = (c.metrics.shares ?? 0) + (c.metrics.comments ?? 0) + (c.metrics.saves ?? 0)
      er = views && views > 0 && (c.metrics.shares != null || c.metrics.comments != null || c.metrics.saves != null) ? (engaged / views) * 100 : null
      source = c.metrics.source || 'Logged'
    } else {
      continue
    }

    const hookKind: HookKind = c.selectedHook ?? (c.hookOutcome ? 'outcome' : c.hookOpinion ? 'opinion' : 'curiosity')
    const hookText = hookKind === 'outcome' ? c.hookOutcome : hookKind === 'opinion' ? c.hookOpinion : c.hookCuriosity
    raw.push({ id: c.id, title: c.title || 'Untitled', hookKind, hookText: hookText || c.title || 'Untitled', views, er, source })
  }

  // Enrich TikTok with real exported videos not already matched by published content items.
  if (platform === 'tiktok' && tk?.videos?.length) {
    for (const v of tk.videos.slice(0, 20)) {
      if (raw.some((r) => r.title.toLowerCase() === (v.title ?? '').toLowerCase())) continue
      const views = typeof v.views === 'number' ? v.views : null
      const er = views && views > 0 ? (((v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0)) / views) * 100 : null
      const inferredKind: HookKind = /\?|\bwhy\b|\bhow\b|\bsecret\b/i.test(v.title) ? 'curiosity' : /\bstop\b|\bwrong\b|\bnever\b|\bunpopular\b/i.test(v.title) ? 'opinion' : 'outcome'
      raw.push({ id: v.id, title: v.title || 'TikTok video', hookKind: inferredKind, hookText: v.title || 'TikTok video', views, er, source: 'TikTok Studio' })
    }
  }

  const viewNums = raw.map((r) => r.views).filter((v): v is number => v != null && v > 0).sort((a, b) => a - b)
  const medianViews = viewNums.length ? viewNums[Math.floor(viewNums.length / 2)] : null

  const rows: HookRow[] = raw.map((r) => {
    const viralVelocity = r.views != null && medianViews && viewNums.length >= 2 ? Math.round((r.views / medianViews) * 10) / 10 : null
    const hookScore =
      r.views != null || r.er != null
        ? Math.min(100, Math.round((Math.min(1, (r.er ?? 0) / 10) * 55 + Math.min(1, (viralVelocity ?? 1) / 3) * 45) * 10) / 10)
        : null
    return {
      id: r.id,
      title: r.title,
      platform,
      hookKind: r.hookKind,
      hookText: r.hookText,
      views: r.views,
      engagementRate: r.er != null ? Math.round(r.er * 10) / 10 : null,
      viralVelocity,
      hookScore,
      source: r.source,
    }
  })

  const scored = rows.filter((r) => r.hookScore != null).sort((a, b) => (b.hookScore ?? 0) - (a.hookScore ?? 0))
  const byKind = (['curiosity', 'opinion', 'outcome'] as const).map((kind) => {
    const sub = rows.filter((r) => r.hookKind === kind)
    const scores = sub.map((x) => x.hookScore).filter((v): v is number => v != null)
    const views = sub.map((x) => x.views).filter((v): v is number => v != null)
    const ers = sub.map((x) => x.engagementRate).filter((v): v is number => v != null)
    return {
      kind,
      count: sub.length,
      avgScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
      avgViews: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null,
      avgEr: ers.length ? Math.round((ers.reduce((a, b) => a + b, 0) / ers.length) * 10) / 10 : null,
    }
  })

  const winningKind = [...byKind].filter((k) => k.avgScore != null).sort((a, b) => (b.avgScore ?? 0) - (a.avgScore ?? 0))[0]?.kind ?? null
  const avgHookScore = scored.length ? Math.round((scored.reduce((a, b) => a + (b.hookScore ?? 0), 0) / scored.length) * 10) / 10 : null
  const ers = rows.map((r) => r.engagementRate).filter((v): v is number => v != null)
  const avgEngagementRate = ers.length ? Math.round((ers.reduce((a, b) => a + b, 0) / ers.length) * 10) / 10 : null
  const vels = rows.map((r) => r.viralVelocity).filter((v): v is number => v != null)
  const avgViralVelocity = vels.length ? Math.round((vels.reduce((a, b) => a + b, 0) / vels.length) * 10) / 10 : null
  const totalMeasuredViews = viewNums.length ? viewNums.reduce((a, b) => a + b, 0) : null

  return { rows, topHooks: scored.slice(0, 6), byKind, winningKind, avgHookScore, avgEngagementRate, avgViralVelocity, totalMeasuredViews }
}
