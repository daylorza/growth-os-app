import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common'
import type { WriteContext } from '../common/actor'
import {
  ENGAGEMENT_RATE_FORMULA,
  HOOK_KINDS,
  METRICS,
  PLATFORMS,
  PlatformOptionalQuery,
  SeriesQuery,
  SummaryQuery,
  UNKNOWN,
  type AudienceReport,
  type AudienceSnapshot,
  type BaseDoc,
  type CampaignLog,
  type ContentItem,
  type CouponRedemption,
  type MetricCheckpointKey,
  type MetricName,
  type Platform,
} from '@growth-os/contracts'
import { Store } from '../db/store'

/**
 * Lakehouse-style analytics over audience snapshots, shaped to map 1:1 onto Databricks:
 * - `analytics_facts` is an append-only, long-format fact table (Delta-style): rows are inserted, never updated.
 *   Removing a snapshot appends a `retract` row instead of deleting history.
 * - Table and column definitions live in ANALYTICS_CATALOG (Unity Catalog-style: catalog.schema.table, typed columns, tags).
 * - Every query returns the equivalent Spark SQL, and is always scoped to one platform. There is no cross-platform total.
 */

export interface Fact extends BaseDoc {
  op: 'observe' | 'retract'
  snapshotId: string
  platform: Platform
  date: string
  metric: MetricName | '*'
  /** Observed value. UNKNOWN metrics are not written as facts at all. */
  value: number | null
  source: string
  sourceType: string
  verified: boolean
  ingestedAt: string
  ingestedBy: string
}

export const ANALYTICS_CATALOG = {
  catalog: 'growth_os',
  tables: [
    {
      name: 'growth_os.audience.snapshot_facts',
      collection: 'analytics_facts',
      format: 'delta (append-only)',
      partitionBy: ['platform'],
      tags: { contains_pii: 'false', platform_scoped: 'true', write_mode: 'append_only' },
      columns: [
        { name: 'id', type: 'STRING', nullable: false },
        { name: 'op', type: "STRING CHECK (op IN ('observe','retract'))", nullable: false },
        { name: 'snapshot_id', type: 'STRING', nullable: false },
        { name: 'platform', type: "STRING CHECK (platform IN ('tiktok','x'))", nullable: false },
        { name: 'date', type: 'DATE', nullable: false },
        { name: 'metric', type: 'STRING', nullable: false },
        { name: 'value', type: 'DOUBLE', nullable: true },
        { name: 'source', type: 'STRING', nullable: false },
        { name: 'source_type', type: 'STRING', nullable: false },
        { name: 'verified', type: 'BOOLEAN', nullable: false },
        { name: 'ingested_at', type: 'TIMESTAMP', nullable: false },
        { name: 'ingested_by', type: 'STRING', nullable: false },
      ],
    },
  ],
} as const

const TABLE = ANALYTICS_CATALOG.tables[0].name
const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`

@Injectable()
export class AnalyticsService {
  constructor(private readonly store: Store) {}

  private get facts() {
    return this.store.collection<Fact>('analytics_facts')
  }

  /** Called on every snapshot write. Only observed numbers become facts; UNKNOWN stays absent, never 0. */
  async appendSnapshot(ctx: WriteContext, s: AudienceSnapshot) {
    const ingestedAt = new Date().toISOString()
    for (const metric of METRICS) {
      const value = s.metrics[metric]
      if (value === UNKNOWN) continue
      await this.facts.insert({ id: `${s.id}:${metric}:${ingestedAt}`, op: 'observe', snapshotId: s.id, platform: s.platform, date: s.date, metric, value, source: s.source, sourceType: s.sourceType, verified: s.verified, ingestedAt, ingestedBy: ctx.actor.name })
    }
  }

  async appendRetraction(ctx: WriteContext, s: AudienceSnapshot) {
    const ingestedAt = new Date().toISOString()
    await this.facts.insert({ id: `${s.id}:retract:${ingestedAt}`, op: 'retract', snapshotId: s.id, platform: s.platform, date: s.date, metric: '*', value: null, source: s.source, sourceType: s.sourceType, verified: s.verified, ingestedAt, ingestedBy: ctx.actor.name })
  }

  /** Live facts for one platform: observations whose snapshot was not retracted. */
  private async live(platform: Platform) {
    const rows = await this.facts.list({ platform })
    // Later operations win (Delta-style): an observation is live unless a retraction for its snapshot came after it.
    const retractedAt = new Map<string, string>()
    for (const r of rows) if (r.op === 'retract' && r.ingestedAt > (retractedAt.get(r.snapshotId) ?? '')) retractedAt.set(r.snapshotId, r.ingestedAt)
    return rows.filter((r) => r.op === 'observe' && !(r.ingestedAt <= (retractedAt.get(r.snapshotId) ?? '')))
  }

  /** Latest observed value per date for one metric on one platform. */
  async series(q: SeriesQuery) {
    const byDate = new Map<string, Fact>()
    for (const r of await this.live(q.platform)) {
      if (r.metric !== q.metric) continue
      const cur = byDate.get(r.date)
      if (!cur || r.ingestedAt > cur.ingestedAt) byDate.set(r.date, r)
    }
    const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, value: r.value, source: r.source, verified: r.verified }))
    return {
      platform: q.platform,
      metric: q.metric,
      points,
      sql: `SELECT date, max_by(value, ingested_at) AS value
FROM ${TABLE} f
WHERE platform = ${sqlString(q.platform)} AND metric = ${sqlString(q.metric)} AND op = 'observe'
  AND NOT EXISTS (SELECT 1 FROM ${TABLE} r WHERE r.op = 'retract' AND r.snapshot_id = f.snapshot_id AND r.ingested_at >= f.ingested_at)
GROUP BY date ORDER BY date`,
    }
  }

  /** Start/end/net per metric over a window for one platform. Growth % only when start > 0. */
  async summary(q: SummaryQuery) {
    if (q.from && q.to && q.from > q.to) throw new BadRequestException('from must be on or before to.')
    const out: Record<string, { start: number | typeof UNKNOWN; end: number | typeof UNKNOWN; net: number | typeof UNKNOWN; growthPct: number | typeof UNKNOWN; from: string | null; to: string | null }> = {}
    for (const metric of METRICS) {
      const pts = (await this.series({ platform: q.platform, metric })).points.filter((p) => (!q.from || p.date >= q.from) && (!q.to || p.date <= q.to))
      const first = pts[0]
      const last = pts.at(-1)
      const start = first?.value ?? UNKNOWN
      const end = last?.value ?? UNKNOWN
      const net = typeof start === 'number' && typeof end === 'number' && pts.length > 1 ? end - start : UNKNOWN
      const growthPct = typeof net === 'number' && typeof start === 'number' && start > 0 ? Math.round((net / start) * 1000) / 10 : UNKNOWN
      out[metric] = { start, end, net, growthPct, from: first?.date ?? null, to: last?.date ?? null }
    }
    const window = [q.from && `date >= ${sqlString(q.from)}`, q.to && `date <= ${sqlString(q.to)}`].filter(Boolean).join(' AND ')
    return {
      platform: q.platform,
      metrics: out,
      sql: `WITH live AS (
  SELECT * FROM ${TABLE} f
  WHERE platform = ${sqlString(q.platform)} AND op = 'observe'${window ? ` AND ${window}` : ''}
    AND NOT EXISTS (SELECT 1 FROM ${TABLE} r WHERE r.op = 'retract' AND r.snapshot_id = f.snapshot_id AND r.ingested_at >= f.ingested_at)
), daily AS (
  SELECT metric, date, max_by(value, ingested_at) AS value FROM live GROUP BY metric, date
)
SELECT metric, min_by(value, date) AS start, max_by(value, date) AS end,
       max_by(value, date) - min_by(value, date) AS net
FROM daily GROUP BY metric`,
    }
  }

  /**
   * Extracts raw observed metrics for a content item on one platform.
   * Prefers Buffer 7d > 72h > 24h checkpoints, then latest Buffer metrics, then manual logged metrics.
   * Computes engagement rate identically for every source: (likes + comments + shares) / views * 100.
   * Never fabricates 0; missing values remain null (rendered as UNKNOWN).
   */
  private observedPostMetrics(item: ContentItem, platform: Platform): {
    views: number | null
    likes: number | null
    comments: number | null
    shares: number | null
    engagementRate: number | null
    checkpoint: MetricCheckpointKey | null
    source: string
    measuredAt: string
  } {
    const target = (item.targets ?? []).find((t) => t.platform === platform && t.status === 'sent')
    const cpKey: MetricCheckpointKey | null = target?.metricCheckpoints?.['7d']
      ? '7d'
      : target?.metricCheckpoints?.['72h']
        ? '72h'
        : target?.metricCheckpoints?.['24h']
          ? '24h'
          : null
    const targetMetrics = cpKey ? target?.metricCheckpoints?.[cpKey] : target?.metrics?.values.length ? target.metrics : undefined

    if (targetMetrics && targetMetrics.values.length) {
      const find = (types: string[]) => targetMetrics.values.find((v) => types.includes(v.type.toLowerCase()))?.value ?? null
      const views = find(['views', 'impressions', 'reach'])
      const likes = find(['likes', 'reactions'])
      const comments = find(['comments', 'replies'])
      const shares = find(['shares', 'reposts', 'retweets'])
      const hasEng = likes !== null || comments !== null || shares !== null
      const engagementRate =
        views !== null && views > 0 && hasEng ? Math.round((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 1000) / 10 : null
      return {
        views,
        likes,
        comments,
        shares,
        engagementRate,
        checkpoint: cpKey,
        source: cpKey ? `Buffer (${cpKey} checkpoint)` : 'Buffer metrics',
        measuredAt: targetMetrics.measuredAt || targetMetrics.readAt,
      }
    }
    if (item.platform === platform && item.metrics) {
      const views = typeof item.metrics.views === 'number' ? item.metrics.views : null
      const likes = typeof item.metrics.likes === 'number' ? item.metrics.likes : null
      const comments = typeof item.metrics.comments === 'number' ? item.metrics.comments : null
      const shares = typeof item.metrics.shares === 'number' ? item.metrics.shares : null
      const hasEng = likes !== null || comments !== null || shares !== null
      const engagementRate =
        views !== null && views > 0 && hasEng ? Math.round((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 1000) / 10 : null
      return {
        views,
        likes,
        comments,
        shares,
        engagementRate,
        checkpoint: null,
        source: item.metrics.source || 'Logged post metrics',
        measuredAt: item.metrics.measuredAt || item.publishedAt || '',
      }
    }
    return { views: null, likes: null, comments: null, shares: null, engagementRate: null, checkpoint: null, source: '', measuredAt: '' }
  }

  /**
   * Hook format performance query:
   * - Uses ONLY explicitly tagged hook formats (`curiosity`, `opinion`, `outcome`, `other`); NEVER regex-guesses.
   * - Strictly per-platform, never summed across platforms.
   * - Reports raw measured values only (views, likes, comments, shares, engagement rate) — ZERO invented scores.
   * - Requires at least 3 measured posts per format (and at least 2 qualifying formats to compare) before naming a winner;
   *   below that, states exactly how many more measured posts each format needs.
   */
  async hookPerformance(q: PlatformOptionalQuery) {
    const MIN_POSTS_PER_FORMAT = 3
    const platforms = q.platform ? [q.platform] : [...PLATFORMS]
    const items = (await this.store.collection<ContentItem>('content_items').list()).filter((c) => !c.demo)

    const byPlatform = Object.fromEntries(
      platforms.map((platform) => {
        const relevant = items.filter((c) => c.status === 'published' && (c.platform === platform || (c.targets ?? []).some((t) => t.platform === platform && t.status === 'sent')))
        const rows = relevant.map((c) => {
          const m = this.observedPostMetrics(c, platform)
          // Never regex-guess hook format: only accept explicitly tagged selectedHook.
          const hookKind = c.selectedHook ?? null
          const hookText =
            hookKind === 'outcome' ? c.hookOutcome : hookKind === 'opinion' ? c.hookOpinion : hookKind === 'curiosity' ? c.hookCuriosity : c.title
          return {
            contentItemId: c.id,
            title: c.title || 'Untitled',
            platform,
            pillar: c.pillar,
            hookKind: hookKind ?? UNKNOWN,
            hookText: hookText || c.title || 'Untitled',
            views: m.views ?? UNKNOWN,
            likes: m.likes ?? UNKNOWN,
            comments: m.comments ?? UNKNOWN,
            shares: m.shares ?? UNKNOWN,
            engagementRate: m.engagementRate ?? UNKNOWN,
            checkpoint: m.checkpoint ?? UNKNOWN,
            source: m.source || UNKNOWN,
            measuredAt: m.measuredAt || UNKNOWN,
            measured: m.views !== null,
          }
        })

        const untaggedCount = rows.filter((r) => r.hookKind === UNKNOWN).length

        const byHookKind = HOOK_KINDS.map((kind) => {
          const subset = rows.filter((r) => r.hookKind === kind)
          const measured = subset.filter((r) => r.measured)
          const viewsNums = measured.map((s) => s.views).filter((v): v is number => typeof v === 'number')
          const likesNums = measured.map((s) => s.likes).filter((v): v is number => typeof v === 'number')
          const commentsNums = measured.map((s) => s.comments).filter((v): v is number => typeof v === 'number')
          const sharesNums = measured.map((s) => s.shares).filter((v): v is number => typeof v === 'number')
          const erNums = measured.map((s) => s.engagementRate).filter((v): v is number => typeof v === 'number')
          const moreNeeded = Math.max(0, MIN_POSTS_PER_FORMAT - measured.length)
          return {
            kind,
            count: subset.length,
            measuredCount: measured.length,
            minRequired: MIN_POSTS_PER_FORMAT,
            moreNeeded,
            eligible: measured.length >= MIN_POSTS_PER_FORMAT,
            postIds: measured.map((s) => s.contentItemId),
            avgViews: viewsNums.length ? Math.round(viewsNums.reduce((a, b) => a + b, 0) / viewsNums.length) : UNKNOWN,
            avgLikes: likesNums.length ? Math.round(likesNums.reduce((a, b) => a + b, 0) / likesNums.length) : UNKNOWN,
            avgComments: commentsNums.length ? Math.round(commentsNums.reduce((a, b) => a + b, 0) / commentsNums.length) : UNKNOWN,
            avgShares: sharesNums.length ? Math.round(sharesNums.reduce((a, b) => a + b, 0) / sharesNums.length) : UNKNOWN,
            avgEngagementRate: erNums.length ? Math.round((erNums.reduce((a, b) => a + b, 0) / erNums.length) * 10) / 10 : UNKNOWN,
          }
        })

        const eligible = byHookKind
          .filter((k) => k.eligible)
          .sort((a, b) => {
            const erA = typeof a.avgEngagementRate === 'number' ? a.avgEngagementRate : -1
            const erB = typeof b.avgEngagementRate === 'number' ? b.avgEngagementRate : -1
            if (erB !== erA) return erB - erA
            const vA = typeof a.avgViews === 'number' ? a.avgViews : -1
            const vB = typeof b.avgViews === 'number' ? b.avgViews : -1
            return vB - vA
          })

        // Require at least 2 formats with >= 3 measured posts each so a "winner" is an actual cross-format comparison.
        const winningHookKind: (typeof HOOK_KINDS)[number] | typeof UNKNOWN = eligible.length >= 2 ? eligible[0].kind : UNKNOWN
        const winnerReason =
          winningHookKind !== UNKNOWN
            ? `${winningHookKind} leads on ${platform} across ${eligible.map((e) => `${e.kind} (${e.measuredCount} posts: ${e.postIds.join(', ')})`).join(' vs ')}.`
            : eligible.length === 1
              ? `Cannot name a winner on ${platform} yet: ${eligible[0].kind} has ${eligible[0].measuredCount} measured posts, but at least one other format needs ${MIN_POSTS_PER_FORMAT} measured posts (${byHookKind.filter((k) => !k.eligible).map((k) => `${k.kind}: ${k.moreNeeded} more needed`).join(', ')}).`
              : `Cannot name a winner on ${platform} yet: requires at least ${MIN_POSTS_PER_FORMAT} measured posts per format (${byHookKind.map((k) => `${k.kind}: ${k.moreNeeded} more needed`).join(', ')}).`

        const measuredRows = [...rows]
          .filter((r) => r.measured)
          .sort((a, b) => {
            const erA = typeof a.engagementRate === 'number' ? a.engagementRate : -1
            const erB = typeof b.engagementRate === 'number' ? b.engagementRate : -1
            if (erB !== erA) return erB - erA
            return (typeof b.views === 'number' ? b.views : 0) - (typeof a.views === 'number' ? a.views : 0)
          })

        const allViews = measuredRows.map((s) => s.views).filter((v): v is number => typeof v === 'number')
        const allEr = measuredRows.map((s) => s.engagementRate).filter((v): v is number => typeof v === 'number')

        return [
          platform,
          {
            platform,
            minPostsPerFormat: MIN_POSTS_PER_FORMAT,
            winningHookKind: winningHookKind as string,
            winnerReason,
            untaggedCount,
            avgEngagementRate: allEr.length ? Math.round((allEr.reduce((a, b) => a + b, 0) / allEr.length) * 10) / 10 : UNKNOWN,
            measuredViewsTotal: allViews.length ? allViews.reduce((a, b) => a + b, 0) : UNKNOWN,
            byHookKind,
            measuredPosts: measuredRows.slice(0, 10),
          },
        ] as const
      }),
    )

    return {
      scopedPlatform: q.platform ?? 'per_platform_only',
      engagementRateFormula: ENGAGEMENT_RATE_FORMULA,
      minPostsPerFormat: MIN_POSTS_PER_FORMAT,
      note: 'Platforms are never summed together. Raw measured values only; missing metrics remain UNKNOWN.',
      platforms: byPlatform,
    }
  }

  /**
   * Per-platform weekly summary: what grew, what flopped, what to make next.
   * Every claim cites the exact measured post IDs, sources, and dates behind it.
   * Never sums platforms and never fabricates missing numbers.
   */
  async weeklySummary(q: PlatformOptionalQuery) {
    const platforms = q.platform ? [q.platform] : [...PLATFORMS]
    const now = new Date()
    const from = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10)
    const to = now.toISOString().slice(0, 10)
    const [hooksData, redemptions, campaignLogs, reports] = await Promise.all([
      this.hookPerformance(q),
      this.store.collection<CouponRedemption>('coupon_redemptions').list(),
      this.store.collection<CampaignLog>('campaign_logs').list(),
      this.store.collection<AudienceReport>('reports').list(),
    ])
    const recentRedemptions = redemptions.filter((r) => r.redeemedAt.slice(0, 10) >= from)
    const verifiedRedemptions = recentRedemptions.filter((r) => r.verificationStatus === 'verified_stripe')
    const recentLogs = campaignLogs.filter((l) => l.sentAt.slice(0, 10) >= from)
    const latestReport = [...reports].sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]

    const perPlatform = Object.fromEntries(
      await Promise.all(
        platforms.map(async (platform) => {
          const sum = await this.summary({ platform, from, to })
          const hp = hooksData.platforms[platform]
          const top = hp.measuredPosts[0] ?? null
          const flop = hp.measuredPosts.length >= 2 ? hp.measuredPosts.at(-1)! : null
          const citedPosts = hp.measuredPosts.map((p) => ({
            id: p.contentItemId,
            title: p.title,
            hookKind: p.hookKind,
            views: p.views,
            likes: p.likes,
            comments: p.comments,
            shares: p.shares,
            engagementRate: p.engagementRate,
            source: p.source,
            measuredAt: p.measuredAt,
          }))
          const nextIdeas: string[] = []
          if (hp.winningHookKind !== UNKNOWN) {
            const winnerBucket = hp.byHookKind.find((k) => k.kind === hp.winningHookKind)
            nextIdeas.push(
              `Double down on ${hp.winningHookKind} hooks on ${platform} (cited posts: ${winnerBucket?.postIds.join(', ')}; avg ER ${winnerBucket?.avgEngagementRate}%).`,
            )
          } else {
            nextIdeas.push(hp.winnerReason)
          }
          if (top) {
            nextIdeas.push(`Study top measured post ${top.contentItemId} ("${top.title}" — ${top.views} views, ${top.engagementRate === UNKNOWN ? 'ER UNKNOWN' : `${top.engagementRate}% ER`}, source: ${top.source}, ${top.measuredAt}).`)
          } else {
            nextIdeas.push(`No measured posts on ${platform} yet — cannot cite measured performance for next-brief recommendations.`)
          }
          if (latestReport?.repeatedQuestions) {
            nextIdeas.push(`Answer recurring audience question (report ${latestReport.id}, week of ${latestReport.weekOf}): ${latestReport.repeatedQuestions.slice(0, 120)}`)
          }
          return [
            platform,
            {
              platform,
              window: { from, to },
              engagementRateFormula: ENGAGEMENT_RATE_FORMULA,
              whatGrew: {
                followerNet: sum.metrics.followers.net,
                followerGrowthPct: sum.metrics.followers.growthPct,
                topPost: top
                  ? {
                      id: top.contentItemId,
                      title: top.title,
                      views: top.views,
                      likes: top.likes,
                      comments: top.comments,
                      shares: top.shares,
                      engagementRate: top.engagementRate,
                      hookKind: top.hookKind,
                      source: top.source,
                      measuredAt: top.measuredAt,
                    }
                  : null,
              },
              whatFlopped: flop
                ? {
                    id: flop.contentItemId,
                    title: flop.title,
                    views: flop.views,
                    likes: flop.likes,
                    comments: flop.comments,
                    shares: flop.shares,
                    engagementRate: flop.engagementRate,
                    hookKind: flop.hookKind,
                    source: flop.source,
                    measuredAt: flop.measuredAt,
                  }
                : null,
              winningHookKind: hp.winningHookKind,
              winnerReason: hp.winnerReason,
              citedPosts,
              whatToMakeNext: nextIdeas,
            },
          ]
        }),
      ),
    )

    return {
      window: { from, to },
      engagementRateFormula: ENGAGEMENT_RATE_FORMULA,
      note: 'Platforms are evaluated separately and never summed. Every claim cites its measured posts.',
      platforms: perPlatform,
      couponActivity: {
        redemptions7d: recentRedemptions.length,
        verifiedStripeRedemptions7d: verifiedRedemptions.length,
        leadsCreated7d: verifiedRedemptions.filter((r) => !!r.leadId).length,
      },
      keywordActivity: { dmsLogged7d: recentLogs.length },
    }
  }
}

@Controller('api/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('catalog')
  catalog() {
    return ANALYTICS_CATALOG
  }

  @Get('series')
  series(@Query() q: SeriesQuery) {
    return this.analytics.series(q)
  }

  @Get('summary')
  summary(@Query() q: SummaryQuery) {
    return this.analytics.summary(q)
  }

  @Get('hooks')
  hooks(@Query() q: PlatformOptionalQuery) {
    return this.analytics.hookPerformance(q)
  }

  @Get('weekly-summary')
  weeklySummary(@Query() q: PlatformOptionalQuery) {
    return this.analytics.weeklySummary(q)
  }
}

@Module({ controllers: [AnalyticsController], providers: [AnalyticsService], exports: [AnalyticsService] })
export class AnalyticsModule {}
