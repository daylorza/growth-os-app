import { Controller, Get, Injectable, Module, Query } from '@nestjs/common'
import { HookQuery, hookWinner, nextBrief, PLATFORMS, WeekQuery, weekSummary } from '@growth-os/contracts'
import { isComparable } from '../analytics/analytics.module'
import { AudienceModule, AudienceService } from '../audience/audience.module'
import { ContentModule, ContentService } from '../content/content.module'

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Analytics as answers: every number comes from a recorded checkpoint or snapshot, one platform at a time. */
@Injectable()
export class InsightsService {
  constructor(
    private readonly content: ContentService,
    private readonly audience: AudienceService,
  ) {}

  /** Example posts are not results. */
  private async posts() {
    return (await this.content.list()).filter((c) => !c.demo)
  }

  async hooks(q: HookQuery) {
    return hookWinner(await this.posts(), q.platform, q.checkpoint ?? 'h72')
  }

  async nextBrief(q: HookQuery) {
    return { platform: q.platform, brief: nextBrief(await this.posts(), q.platform) }
  }

  async weekly(q: WeekQuery) {
    const to = q.to ?? day(Date.now())
    const from = q.from ?? day(Date.parse(to) - 6 * 86_400_000)
    const [content, snapshots] = await Promise.all([this.posts(), this.audience.list()])
    const counts = snapshots.flatMap((s) => (!s.demo && typeof s.metrics.followers === 'number' && isComparable(s) ? [{ platform: s.platform, date: s.date, count: s.metrics.followers }] : []))
    return { from, to, platforms: PLATFORMS.map((p) => weekSummary(content, counts, p, from, to)) }
  }
}

@Controller('api/insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('hooks')
  hooks(@Query() q: HookQuery) {
    return this.insights.hooks(q)
  }

  @Get('next-brief')
  nextBrief(@Query() q: HookQuery) {
    return this.insights.nextBrief(q)
  }

  @Get('weekly')
  weekly(@Query() q: WeekQuery) {
    return this.insights.weekly(q)
  }
}

@Module({ imports: [ContentModule, AudienceModule], controllers: [InsightsController], providers: [InsightsService] })
export class InsightsModule {}
