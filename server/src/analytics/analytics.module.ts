import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common'
import type { WriteContext } from '../common/actor'
import {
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

  /** Extracts observed views and engagement rate for a content item on one platform. Never fabricates 0. */
  private observedPostMetrics(item: ContentItem, platform: Platform): { views: number | null; engagementRate: number | null; sharesPer1k: number | null; source: string } {
    const target = (item.targets ?? []).find((t) => t.platform === platform && t.status === 'sent' && t.metrics?.values.length)
    if (target?.metrics) {
      const find = (types: string[]) => target.metrics!.values.find((v) => types.includes(v.type.toLowerCase()))?.value ?? null
      const views = find(['views', 'impressions', 'reach'])
      const er = find(['engagementrate', 'engagement_rate'])
      const shares = find(['shares', 'reposts', 'retweets'])
      const reactions = find(['likes', 'reactions'])
      const comments = find(['comments', 'replies'])
      const computedEr =
        er !== null ? er : views && views > 0 && (reactions !== null || comments !== null || shares !== null)
          ? Math.round((((reactions ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 1000) / 10
          : null
      const sharesPer1k = shares !== null && views && views > 0 ? Math.round((shares / views) * 10000) / 10 : null
      return { views, engagementRate: computedEr, sharesPer1k, source: 'buffer' }
    }
    if (item.platform === platform && item.metrics) {
      const views = typeof item.metrics.views === 'number' ? item.metrics.views : null
      const shares = typeof item.metrics.shares === 'number' ? item.metrics.shares : null
      const comments = typeof item.metrics.comments === 'number' ? item.metrics.comments : null
      const saves = typeof item.metrics.saves === 'number' ? item.metrics.saves : null
      const engagementRate =
        views && views > 0 && (shares !== null || comments !== null || saves !== null)
          ? Math.round((((shares ?? 0) + (comments ?? 0) + (saves ?? 0)) / views) * 1000) / 10
          : null
      const sharesPer1k = shares !== null && views && views > 0 ? Math.round((shares / views) * 10000) / 10 : null
      return { views, engagementRate, sharesPer1k, source: item.metrics.source || 'manual' }
    }
    return { views: null, engagementRate: null, sharesPer1k: null, source: '' }
  }

  /**
   * Hook format performance query: ties post-level metrics back to the brief and hook kind that produced them,
   * strictly per-platform (never summed across platforms). Missing metrics stay UNKNOWN.
   */
  async hookPerformance(q: PlatformOptionalQuery) {
    const platforms = q.platform ? [q.platform] : [...PLATFORMS]
    const items = (await this.store.collection<ContentItem>('content_items').list()).filter((c) => !c.demo)

    const byPlatform = Object.fromEntries(
      platforms.map((platform) => {
        const relevant = items.filter((c) => c.status === 'published' && (c.platform === platform || (c.targets ?? []).some((t) => t.platform === platform && t.status === 'sent')))
        const rows = relevant.map((c) => {
          const m = this.observedPostMetrics(c, platform)
          const hookKind = c.selectedHook ?? (c.hookOutcome ? 'outcome' : c.hookCuriosity ? 'curiosity' : c.hookOpinion ? 'opinion' : 'curiosity')
          const hookText = hookKind === 'outcome' ? c.hookOutcome : hookKind === 'opinion' ? c.hookOpinion : c.hookCuriosity
          return { item: c, hookKind, hookText: hookText || c.title || 'Untitled', ...m }
        })
        const viewVals = rows.map((r) => r.views).filter((v): v is number => v !== null && v > 0).sort((a, b) => a - b)
        const medianViews = viewVals.length ? viewVals[Math.floor(viewVals.length / 2)] : null

        const scored = rows.map((r) => {
          const viralVelocity = r.views !== null && medianViews && viewVals.length >= 2 ? Math.round((r.views / medianViews) * 10) / 10 : null
          const hookScore =
            r.views !== null || r.engagementRate !== null
              ? Math.min(100, Math.round((Math.min(1, (r.engagementRate ?? 0) / 10) * 55 + Math.min(1, (viralVelocity ?? 1) / 3) * 45) * 10) / 10)
              : null
          return {
            contentItemId: r.item.id,
            title: r.item.title || 'Untitled',
            platform,
            pillar: r.item.pillar,
            hookKind: r.hookKind,
            hookText: r.hookText,
            views: r.views ?? UNKNOWN,
            engagementRate: r.engagementRate ?? UNKNOWN,
            sharesPer1k: r.sharesPer1k ?? UNKNOWN,
            viralVelocity: viralVelocity ?? UNKNOWN,
            hookScore: hookScore ?? UNKNOWN,
            source: r.source || UNKNOWN,
          }
        })

        const byHookKind = HOOK_KINDS.map((kind) => {
          const subset = scored.filter((s) => s.hookKind === kind)
          const viewsNums = subset.map((s) => s.views).filter((v): v is number => typeof v === 'number')
          const erNums = subset.map((s) => s.engagementRate).filter((v): v is number => typeof v === 'number')
          const scoreNums = subset.map((s) => s.hookScore).filter((v): v is number => typeof v === 'number')
          return {
            kind,
            count: subset.length,
            measuredCount: viewsNums.length,
            avgViews: viewsNums.length ? Math.round(viewsNums.reduce((a, b) => a + b, 0) / viewsNums.length) : UNKNOWN,
            avgEngagementRate: erNums.length ? Math.round((erNums.reduce((a, b) => a + b, 0) / erNums.length) * 10) / 10 : UNKNOWN,
            avgHookScore: scoreNums.length ? Math.round((scoreNums.reduce((a, b) => a + b, 0) / scoreNums.length) * 10) / 10 : UNKNOWN,
          }
        })

        const rankedKinds = byHookKind.filter((k) => typeof k.avgHookScore === 'number').sort((a, b) => (b.avgHookScore as number) - (a.avgHookScore as number))
        const winningHookKind: (typeof HOOK_KINDS)[number] | typeof UNKNOWN = rankedKinds[0]?.kind ?? UNKNOWN

        const topHooks = [...scored]
          .filter((s) => typeof s.hookScore === 'number')
          .sort((a, b) => (b.hookScore as number) - (a.hookScore as number))
          .slice(0, 10)

        const allScores = scored.map((s) => s.hookScore).filter((v): v is number => typeof v === 'number')
        const allEr = scored.map((s) => s.engagementRate).filter((v): v is number => typeof v === 'number')
        const allVel = scored.map((s) => s.viralVelocity).filter((v): v is number => typeof v === 'number')

        return [
          platform,
          {
            platform,
            winningHookKind: winningHookKind as string,
            avgHookScore: allScores.length ? Math.round((allScores.reduce((a, b) => a + b, 0) / allScores.length) * 10) / 10 : UNKNOWN,
            avgEngagementRate: allEr.length ? Math.round((allEr.reduce((a, b) => a + b, 0) / allEr.length) * 10) / 10 : UNKNOWN,
            avgViralVelocity: allVel.length ? Math.round((allVel.reduce((a, b) => a + b, 0) / allVel.length) * 10) / 10 : UNKNOWN,
            measuredViewsTotal: viewVals.length ? viewVals.reduce((a, b) => a + b, 0) : UNKNOWN,
            byHookKind,
            topHooks,
          },
        ] as const
      }),
    )

    return {
      scopedPlatform: q.platform ?? 'per_platform_only',
      note: 'Platforms are never summed together. Missing metrics remain UNKNOWN.',
      platforms: byPlatform,
    }
  }

  /**
   * Per-platform weekly summary: what grew, what flopped, what to make next.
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
    const recentLogs = campaignLogs.filter((l) => l.sentAt.slice(0, 10) >= from)
    const latestReport = [...reports].sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]

    const perPlatform = Object.fromEntries(
      await Promise.all(
        platforms.map(async (platform) => {
          const sum = await this.summary({ platform, from, to })
          const hp = hooksData.platforms[platform]
          const top = hp.topHooks[0] ?? null
          const flop = hp.topHooks.length >= 2 ? hp.topHooks.at(-1)! : null
          const nextIdeas: string[] = []
          if (hp.winningHookKind !== UNKNOWN) {
            nextIdeas.push(`Double down on ${hp.winningHookKind} hooks on ${platform} (top score ${top?.hookScore ?? UNKNOWN}).`)
          } else {
            nextIdeas.push(`Log 24h/72h/7d metrics for at least two ${platform} posts so hook format winners can be queried.`)
          }
          if (latestReport?.repeatedQuestions) {
            nextIdeas.push(`Answer recurring audience question: ${latestReport.repeatedQuestions.slice(0, 120)}`)
          }
          return [
            platform,
            {
              platform,
              window: { from, to },
              whatGrew: {
                followerNet: sum.metrics.followers.net,
                followerGrowthPct: sum.metrics.followers.growthPct,
                topPost: top ? { id: top.contentItemId, title: top.title, views: top.views, hookKind: top.hookKind, hookScore: top.hookScore } : null,
              },
              whatFlopped: flop ? { id: flop.contentItemId, title: flop.title, views: flop.views, hookKind: flop.hookKind, hookScore: flop.hookScore } : null,
              winningHookKind: hp.winningHookKind,
              whatToMakeNext: nextIdeas,
            },
          ]
        }),
      ),
    )

    return {
      window: { from, to },
      note: 'Platforms are evaluated separately and never summed.',
      platforms: perPlatform,
      couponActivity: { redemptions7d: recentRedemptions.length, leadsCreated7d: recentRedemptions.filter((r) => !!r.leadId).length },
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
