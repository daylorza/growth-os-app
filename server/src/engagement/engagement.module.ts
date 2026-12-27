import { ConflictException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService, stamp } from '../common/collection.service'
import { checkEngagement } from '../common/draft-only'
import {
  CREATIVE_ENGAGEMENT_PLATFORMS,
  CreateEngagementDto,
  groundingFor,
  keywordMatches,
  nextSlot,
  postMatches,
  sameRecipient,
  UpdateEngagementDto,
  type CampaignDelivery,
  type Engagement,
  type Handoff,
  type KeywordRule,
  type Resource,
  type Settings,
  type Singleton,
} from '@growth-os/contracts'
import { BriefModule, BriefService } from '../brief/brief.module'
import { currentTenant } from '../common/tenant'
import { AuditService } from '../db/audit.service'
import { Store } from '../db/store'

/** Comment queue with draft replies. Nothing here sends a reply; the creator posts it herself. */
@Injectable()
export class EngagementService extends CollectionService<Engagement> {
  protected readonly collectionName = 'engagement_queue'
  protected readonly idPrefix = 'E'
  private readonly locks = new Map<string, Promise<unknown>>()

  constructor(
    store: Store,
    audit: AuditService,
    private readonly brief: BriefService,
  ) {
    super(store, audit)
  }

  /** One at a time per workspace, so two approvals (or permits) never take the same stagger slot. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const key = currentTenant() ?? ''
    const run = (this.locks.get(key) ?? Promise.resolve()).then(fn, fn)
    this.locks.set(key, run.catch(() => undefined))
    return run
  }

  protected defaults(): Omit<Engagement, 'id'> {
    const now = new Date().toISOString()
    return { platform: 'tiktok', account: '', sourcePost: '', author: '', comment: '', keyword: '', category: 'question', draftReply: '', status: 'new', leadId: '', note: '', createdAt: now, updatedAt: now }
  }

  protected checkWrite(ctx: WriteContext, prev: Engagement | null, next: Engagement) {
    if (ctx.actor.role === 'creative' && ![prev?.platform ?? next.platform, next.platform].every((p) => (CREATIVE_ENGAGEMENT_PLATFORMS as readonly string[]).includes(p)))
      throw new ForbiddenException(`The creative agent queues ${CREATIVE_ENGAGEMENT_PLATFORMS.join(', ')} engagement only.`)
    checkEngagement(ctx.actor, prev, next)
  }

  /** The next free stagger slot, across approved replies and automatic campaign DMs. */
  async nextSlot(now = Date.now()) {
    const [items, deliveries, settings] = await Promise.all([
      this.list(),
      this.store.collection<CampaignDelivery>('campaign_deliveries').list(),
      this.store.collection<Singleton<Settings>>('settings').get('main'),
    ])
    return nextSlot([...items.filter((e) => e.status === 'approved' || e.status === 'sent_by_agent').map((e) => e.sendAfter), ...deliveries.map((d) => d.issuedAt)], now, settings?.value)
  }

  /** New items get their campaign keyword filled in. An outreach target is refused when this person was ever in the queue. */
  async create(ctx: WriteContext, input: Partial<Engagement>) {
    this.own(ctx)
    const { sendAfter: _ignored, ...rest } = input
    if (rest.kind === 'outreach') {
      return this.exclusive(async () => {
        const known = sameRecipient({ id: '', platform: rest.platform ?? 'tiktok', author: rest.author ?? '' }, await this.list())
        if (known.length) throw new ConflictException(`${rest.author} is already in the queue (${known.map((k) => `${k.id} ${k.status}`).join(', ')}). Outreach goes to new people only.`)
        return super.create(ctx, rest)
      })
    }
    if (!rest.keyword && rest.comment) {
      const rules = await this.store.collection<KeywordRule>('keywords').list({ active: true })
      rest.keyword = rules.filter((r) => keywordMatches(rest.comment!, r.keyword) && postMatches(r, rest.postUrl, rest.sourcePost)).map((r) => r.keyword).join(', ')
    }
    return super.create(ctx, rest)
  }

  /** The creative agent marks an item sent only after the creator asked it to send that exact text. */
  async update(ctx: WriteContext, id: string, changes: Partial<Engagement>) {
    const { sendAfter: _ignored, ...rest } = changes
    if (rest.status === 'approved') {
      return this.exclusive(async () => {
        const prev = await this.get(id)
        return super.update(ctx, id, { ...rest, ...(prev.status === 'approved' ? {} : { sendAfter: await this.nextSlot() }) })
      })
    }
    if (rest.status === 'sent_by_agent' && ctx.actor.role === 'creative') {
      const prev = await this.get(id)
      const asked = (await this.store.collection<Handoff>('handoffs').list({ to: 'creative' })).some(
        (h) => h.from === 'creator' && h.refs.some((r) => r.collection === 'engagement_queue' && r.id === id) && !!prev.draftReply.trim() && h.body.includes(prev.draftReply),
      )
      if (prev.status !== 'sent_by_agent' && !asked) throw new ForbiddenException(`The creator has not asked you to send this reply on ${id}.`)
      if (prev.status === 'approved' && prev.sendAfter && Date.parse(prev.sendAfter) > Date.now()) throw new ConflictException(`${id} is in the stagger queue until ${prev.sendAfter}. Replies go out a few at a time.`)
    }
    return super.update(ctx, id, rest)
  }

  /** The result of a permitted campaign DM. Only the campaigns service calls this, after checking the permit. */
  async recordAuto(ctx: WriteContext, id: string, d: CampaignDelivery) {
    const prev = await this.get(id)
    const ok = d.status === 'delivered'
    const note = ok ? `Campaign DM ${d.keyword} sent by ${ctx.actor.name} under permit ${d.id}, ${d.resultAt}` : `Campaign DM ${d.keyword} was not delivered (${d.id})${d.note ? `: ${d.note}` : ''}`
    const alreadyFinal = prev.status === 'posted_by_day' || prev.status === 'dismissed'
    const nextStatus = alreadyFinal ? prev.status : ok ? 'sent_by_agent' : 'escalated'
    const next: Engagement = { ...prev, ...(ok && !alreadyFinal ? { draftReply: d.text, channel: 'dm' as const } : {}), status: nextStatus, note: [prev.note, note].filter(Boolean).join(' · '), updatedAt: d.resultAt, _meta: stamp(ctx, prev._meta) }
    await this.repo.replace(next)
    await this.audit.record(ctx, 'update', this.collectionName, id)
  }

  async grounding(id: string) {
    const [e, engagements, keywords, resources, brief] = await Promise.all([
      this.get(id),
      this.list(),
      this.store.collection<KeywordRule>('keywords').list(),
      this.store.collection<Resource>('resources').list(),
      this.brief.get(),
    ])
    return groundingFor(e, { engagements, keywords, resources, brief })
  }
}

@Controller('api/engagement-queue')
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Get()
  list() {
    return this.engagement.list()
  }

  @Get(':id/grounding')
  grounding(@Param('id') id: string) {
    return this.engagement.grounding(id)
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

@Module({ imports: [BriefModule], controllers: [EngagementController], providers: [EngagementService], exports: [EngagementService] })
export class EngagementModule {}
