import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService, RuleViolation, stamp } from '../common/collection.service'
import { checkCampaignFulfillment, checkEngagement, postKey } from '../common/draft-only'
import { CREATIVE_ENGAGEMENT_PLATFORMS, CreateEngagementDto, UpdateEngagementDto, type CampaignLog, type Engagement, type Handoff, type KeywordRule, type Resource } from '@growth-os/contracts'

/** Comment queue with draft replies. Single inbox of record across TikTok, Threads, Instagram, and X. */
@Injectable()
export class EngagementService extends CollectionService<Engagement> {
  protected readonly collectionName = 'engagement_queue'
  protected readonly idPrefix = 'E'

  protected defaults(): Omit<Engagement, 'id'> {
    const now = new Date().toISOString()
    return { platform: 'tiktok', account: '', sourcePost: '', author: '', comment: '', keyword: '', category: 'question', draftReply: '', inboxSource: 'manual', status: 'new', leadId: '', note: '', createdAt: now, updatedAt: now }
  }

  protected checkWrite(ctx: WriteContext, prev: Engagement | null, next: Engagement) {
    if (ctx.actor.role === 'creative' && ![prev?.platform ?? next.platform, next.platform].every((p) => (CREATIVE_ENGAGEMENT_PLATFORMS as readonly string[]).includes(p)))
      throw new ForbiddenException(`The creative agent queues ${CREATIVE_ENGAGEMENT_PLATFORMS.join(', ')} engagement only.`)
    checkEngagement(ctx.actor, prev, next)
  }

  /**
   * The creative agent marks an item sent only after EITHER:
   * 1) The creator explicitly approved and asked it via handoff to send that exact text, OR
   * 2) The item matches an active keyword campaign with creator-enabled autoSend=true, on one of that
   *    campaign's exact postUrls, with the campaign's exact DM text (which is then recorded in campaign_logs).
   */
  async update(ctx: WriteContext, id: string, changes: Partial<Engagement>) {
    if (changes.status === 'sent_by_agent' && ctx.actor.role === 'creative') {
      const prev = await this.get(id)
      if (prev.status !== 'sent_by_agent') {
        const asked = (await this.store.collection<Handoff>('handoffs').list({ to: 'creative' })).some(
          (h) => h.from === 'creator' && h.refs.some((r) => r.collection === 'engagement_queue' && r.id === id) && !!prev.draftReply.trim() && h.body.includes(prev.draftReply),
        )
        if (!asked) {
          const keywords = await this.store.collection<KeywordRule>('keywords').list()
          const matchingCampaign = keywords.find(
            (k) =>
              k.active &&
              k.autoSend &&
              prev.keyword.trim() &&
              prev.keyword.toUpperCase().includes(k.keyword.toUpperCase()) &&
              k.postUrls.some((u) => postKey(u) === postKey(prev.sourcePost)),
          )
          if (!matchingCampaign) throw new ForbiddenException(`The creator has not asked you to send this reply on ${id}.`)
          const resource = matchingCampaign.resourceId ? await this.store.collection<Resource>('resources').get(matchingCampaign.resourceId) : null
          const existingLogs = await this.store.collection<CampaignLog>('campaign_logs').list()
          try {
            checkCampaignFulfillment(ctx.actor, matchingCampaign, resource, { recipient: prev.author, postUrl: prev.sourcePost, messageText: prev.draftReply }, existingLogs)
          } catch (e) {
            if (e instanceof RuleViolation) throw e.kind === 'forbidden' ? new ForbiddenException(e.message) : new BadRequestException(e.message)
            throw e
          }
          const logId = `CL-${String(existingLogs.length + 1).padStart(3, '0')}`
          const log: CampaignLog = {
            id: logId,
            campaignId: matchingCampaign.id,
            keyword: matchingCampaign.keyword,
            resourceId: matchingCampaign.resourceId,
            recipient: prev.author,
            platform: prev.platform,
            postUrl: prev.sourcePost,
            messageText: prev.draftReply,
            sentAt: new Date().toISOString(),
            sentBy: ctx.actor.name,
            engagementId: id,
            _meta: stamp(ctx),
          }
          await this.store.collection<CampaignLog>('campaign_logs').insert(log)
        }
      }
    }
    return super.update(ctx, id, changes)
  }
}

@Controller('api/engagement-queue')
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Get()
  list() {
    return this.engagement.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateEngagementDto) {
    return this.engagement.create(w, body)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateEngagementDto) {
    return this.engagement.update(w, id, { ...body, updatedAt: new Date().toISOString() })
  }
}

@Module({ controllers: [EngagementController], providers: [EngagementService], exports: [EngagementService] })
export class EngagementModule {}
