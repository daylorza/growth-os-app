import { Body, Controller, ForbiddenException, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'
import { checkEngagement } from '../common/draft-only'
import { CREATIVE_ENGAGEMENT_PLATFORMS, CreateEngagementDto, UpdateEngagementDto, type Engagement, type Handoff, type KeywordRule, type Resource } from '@growth-os/contracts'
import { scopedDraft } from './campaign'

/** Comment queue with draft replies. Nothing here sends a reply; the creator posts it herself. */
@Injectable()
export class EngagementService extends CollectionService<Engagement> {
  protected readonly collectionName = 'engagement_queue'
  protected readonly idPrefix = 'E'

  protected defaults(): Omit<Engagement, 'id'> {
    const now = new Date().toISOString()
    return { platform: 'tiktok', account: '', sourcePost: '', author: '', comment: '', keyword: '', category: 'question', draftReply: '', status: 'new', leadId: '', note: '', createdAt: now, updatedAt: now }
  }

  protected checkWrite(ctx: WriteContext, prev: Engagement | null, next: Engagement) {
    if (ctx.actor.role === 'creative' && ![prev?.platform ?? next.platform, next.platform].every((p) => (CREATIVE_ENGAGEMENT_PLATFORMS as readonly string[]).includes(p)))
      throw new ForbiddenException(`The creative agent queues ${CREATIVE_ENGAGEMENT_PLATFORMS.join(', ')} engagement only.`)
    checkEngagement(ctx.actor, prev, next)
  }

  private async match(input: Partial<Engagement>) {
    return scopedDraft(input, await this.store.collection<KeywordRule>('keywords').list(), await this.store.collection<Resource>('resources').list(), await this.list())
  }

  async create(ctx: WriteContext, input: Partial<Engagement>) {
    const item = { ...input, channel: input.channel ?? 'comment' as const }
    if (ctx.actor.role === 'creator' && !input.reviewAfter && input.platform && input.channel === 'comment' && (!input.status || ['new', 'drafted'].includes(input.status))) {
      const draft = await this.match(input)
      if (draft && (!input.draftReply || input.draftReply === draft.draftReply)) return super.create(ctx, { ...item, ...draft, status: 'drafted' })
    }
    return super.create(ctx, item)
  }

  /** A receipt records external delivery; this service never delivers a message. */
  async update(ctx: WriteContext, id: string, changes: Partial<Engagement>) {
    if (changes.status === 'sent_by_agent' && ctx.actor.role === 'creative') {
      const prev = await this.get(id)
      if (prev.campaignId) {
        const draft = await this.match(prev)
        if (!changes.deliveryProof?.trim() || !draft || draft.campaignId !== prev.campaignId || draft.draftReply !== prev.draftReply ||
          prev.channel !== 'dm' || prev.keyword !== draft.keyword || prev._meta?.createdRole !== 'creator')
          throw new ForbiddenException('This receipt does not match a current, authorized campaign DM.')
        return super.update(ctx, id, changes)
      }
      const { platform, account = '', author, sourcePost, channel = 'comment', draftReply } = prev
      const evidence = JSON.stringify({ platform, account, author, sourcePost, channel, draftReply })
      const asked = (await this.store.collection<Handoff>('handoffs').list({ to: 'creative' })).some(
        h => h.from === 'creator' && h._meta?.createdRole === 'creator' && h.refs.some(r => r.collection === 'engagement_queue' && r.id === id)
          && h.body.startsWith('Verify external delivery only.') && h.body.endsWith(`\n${evidence}`),
      )
      if (!asked || !changes.deliveryProof?.trim())
        throw new ForbiddenException('Delivery requires the creator request and a receipt.')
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
