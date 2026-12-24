import { ENGAGEMENT_RATE_FORMULA, PILLARS } from './labels'
import type { TikTokSnapshot } from './tiktok'
import type { ContentItem, FollowerSnapshot, HookKind, MetricCheckpointKey, Pillar, Platform } from './types'

export const MIN_POSTS_PER_FORMAT = 3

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

/** Canonical engagement rate formula used identically across Buffer, TikTok Studio, and logged post metrics. */
export function engagementRate(views: number | null | undefined, likes: number | null | undefined, comments: number | null | undefined, shares: number | null | undefined): number | null {
  if (views == null || views <= 0) return null
  if (likes == null && comments == null && shares == null) return null
  return Math.round((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 1000) / 10
}

export const fmt = (v: number | null | undefined, digits = 1) =>
  v == null || Number.isNaN(v) ? 'UNKNOWN' : v.toLocaleString('en-US', { maximumFractionDigits: digits })

export function ageDays(dateIso: string | null | undefined, onIso: string): number | null {
  if (!dateIso || !onIso) return null
  const a = Date.parse(`${dateIso.slice(0, 10)}T00:00:00Z`)
  const b = Date.parse(`${onIso.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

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
  /** Explicitly tagged at approval time (`curiosity`, `opinion`, `outcome`, `other`), or null if untagged. Never regex-guessed. */
  hookKind: HookKind | null
  hookText: string
  views: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  engagementRate: number | null
  checkpoint: MetricCheckpointKey | null
  source: string
  measuredAt: string
}

/**
 * Computes hook format performance strictly per platform using ONLY raw measured values
 * (views, likes, comments, shares, engagement rate) and ONLY explicitly tagged hook formats.
 * Zero invented scores, zero regex guessing, minimum 3 measured posts per format before naming a winner.
 */
export function computeHookAnalytics(content: ContentItem[], platform: Platform, tk?: TikTokSnapshot | null) {
  const rows: HookRow[] = []

  for (const c of content) {
    if (c.status !== 'published') continue
    const target = (c.targets ?? []).find((t) => t.platform === platform && t.status === 'sent')
    const cpKey: MetricCheckpointKey | null = target?.metricCheckpoints?.['7d']
      ? '7d'
      : target?.metricCheckpoints?.['72h']
        ? '72h'
        : target?.metricCheckpoints?.['24h']
          ? '24h'
          : null
    const targetMetrics = cpKey ? target?.metricCheckpoints?.[cpKey] : target?.metrics?.values.length ? target.metrics : undefined

    let views: number | null = null
    let likes: number | null = null
    let comments: number | null = null
    let shares: number | null = null
    let source = ''
    let measuredAt = ''

    if (targetMetrics && targetMetrics.values.length) {
      const find = (types: string[]) => targetMetrics.values.find((v) => types.includes(v.type.toLowerCase()))?.value ?? null
      views = find(['views', 'impressions', 'reach'])
      likes = find(['likes', 'reactions'])
      comments = find(['comments', 'replies'])
      shares = find(['shares', 'reposts', 'retweets'])
      source = cpKey ? `Buffer (${cpKey} checkpoint)` : 'Buffer metrics'
      measuredAt = (targetMetrics.measuredAt || targetMetrics.readAt).slice(0, 10)
    } else if (c.platform === platform && c.metrics) {
      views = typeof c.metrics.views === 'number' ? c.metrics.views : null
      likes = typeof c.metrics.likes === 'number' ? c.metrics.likes : null
      comments = typeof c.metrics.comments === 'number' ? c.metrics.comments : null
      shares = typeof c.metrics.shares === 'number' ? c.metrics.shares : null
      source = c.metrics.source || 'Logged post metrics'
      measuredAt = (c.metrics.measuredAt || c.publishedAt || '').slice(0, 10)
    } else {
      continue
    }

    const hookKind: HookKind | null = c.selectedHook ?? null
    const hookText =
      hookKind === 'outcome' ? c.hookOutcome : hookKind === 'opinion' ? c.hookOpinion : hookKind === 'curiosity' ? c.hookCuriosity : c.title
    rows.push({
      id: c.id,
      title: c.title || 'Untitled',
      platform,
      hookKind,
      hookText: hookText || c.title || 'Untitled',
      views,
      likes,
      comments,
      shares,
      engagementRate: engagementRate(views, likes, comments, shares),
      checkpoint: cpKey,
      source,
      measuredAt,
    })
  }

  // TikTok Studio videos without a Growth OS brief are included strictly as untagged (hookKind: null) — NEVER regex-guessed!
  if (platform === 'tiktok' && tk?.videos?.length) {
    for (const v of tk.videos.slice(0, 20)) {
      if (rows.some((r) => r.title.toLowerCase() === (v.title ?? '').toLowerCase())) continue
      const views = typeof v.views === 'number' ? v.views : null
      const likes = typeof v.likes === 'number' ? v.likes : null
      const comments = typeof v.comments === 'number' ? v.comments : null
      const shares = typeof v.shares === 'number' ? v.shares : null
      rows.push({
        id: v.id,
        title: v.title || 'TikTok video',
        platform: 'tiktok',
        hookKind: null,
        hookText: v.title || 'TikTok video',
        views,
        likes,
        comments,
        shares,
        engagementRate: engagementRate(views, likes, comments, shares),
        checkpoint: null,
        source: 'TikTok Studio export',
        measuredAt: (v.postedDate || tk.generatedAt || '').slice(0, 10),
      })
    }
  }

  const measuredRows = rows
    .filter((r) => r.views != null)
    .sort((a, b) => {
      const erA = a.engagementRate ?? -1
      const erB = b.engagementRate ?? -1
      if (erB !== erA) return erB - erA
      return (b.views ?? 0) - (a.views ?? 0)
    })

  const untaggedCount = rows.filter((r) => r.hookKind === null).length

  const byKind = (['curiosity', 'opinion', 'outcome', 'other'] as const).map((kind) => {
    const sub = rows.filter((r) => r.hookKind === kind)
    const measured = sub.filter((r) => r.views != null)
    const views = measured.map((x) => x.views).filter((v): v is number => v != null)
    const likes = measured.map((x) => x.likes).filter((v): v is number => v != null)
    const comments = measured.map((x) => x.comments).filter((v): v is number => v != null)
    const shares = measured.map((x) => x.shares).filter((v): v is number => v != null)
    const ers = measured.map((x) => x.engagementRate).filter((v): v is number => v != null)
    const moreNeeded = Math.max(0, MIN_POSTS_PER_FORMAT - measured.length)
    return {
      kind,
      count: sub.length,
      measuredCount: measured.length,
      moreNeeded,
      eligible: measured.length >= MIN_POSTS_PER_FORMAT,
      postIds: measured.map((x) => x.id),
      avgViews: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null,
      avgLikes: likes.length ? Math.round(likes.reduce((a, b) => a + b, 0) / likes.length) : null,
      avgComments: comments.length ? Math.round(comments.reduce((a, b) => a + b, 0) / comments.length) : null,
      avgShares: shares.length ? Math.round(shares.reduce((a, b) => a + b, 0) / shares.length) : null,
      avgEr: ers.length ? Math.round((ers.reduce((a, b) => a + b, 0) / ers.length) * 10) / 10 : null,
    }
  })

  const eligible = byKind
    .filter((k) => k.eligible)
    .sort((a, b) => (b.avgEr ?? -1) - (a.avgEr ?? -1) || (b.avgViews ?? -1) - (a.avgViews ?? -1))

  const winningKind: HookKind | null = eligible.length >= 2 ? eligible[0].kind : null
  const winnerReason = winningKind
    ? `${winningKind} leads across ${eligible.map((e) => `${e.kind} (${e.measuredCount} posts: ${e.postIds.join(', ')})`).join(' vs ')}.`
    : eligible.length === 1
      ? `${eligible[0].kind} has ${eligible[0].measuredCount} measured posts, but another format needs ${MIN_POSTS_PER_FORMAT} measured posts before naming a winner (${byKind.filter((k) => !k.eligible).map((k) => `${k.kind}: ${k.moreNeeded} more`).join(', ')}).`
      : `Needs at least ${MIN_POSTS_PER_FORMAT} measured posts per format before naming a winner (${byKind.map((k) => `${k.kind}: ${k.moreNeeded} more`).join(', ')}).`

  const ers = measuredRows.map((r) => r.engagementRate).filter((v): v is number => v != null)
  const avgEngagementRate = ers.length ? Math.round((ers.reduce((a, b) => a + b, 0) / ers.length) * 10) / 10 : null
  const totalMeasuredViews = measuredRows.length ? measuredRows.reduce((a, b) => a + (b.views ?? 0), 0) : null

  return {
    formula: ENGAGEMENT_RATE_FORMULA,
    minPostsPerFormat: MIN_POSTS_PER_FORMAT,
    rows,
    measuredPosts: measuredRows,
    untaggedCount,
    byKind,
    winningKind,
    winnerReason,
    avgEngagementRate,
    totalMeasuredViews,
  }
}
