import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post } from '@nestjs/common'
import {
  AutoDeliveryDto,
  autoSendError,
  autoSendRefusal,
  campaignDm,
  DeliveryPermitDto,
  DeliveryResultDto,
  fillTemplate,
  keywordMatches,
  personKey,
  samePerson,
  type CampaignDelivery,
} from '@growth-os/contracts'
import { createHash } from 'node:crypto'
import { Writer, type WriteContext } from '../common/actor'
import { stamp } from '../common/collection.service'
import { AuditService } from '../db/audit.service'
import { DuplicateIdError, Store } from '../db/store'
import { EngagementModule, EngagementService } from '../engagement/engagement.module'
import { KeywordsService, ResourcesService, WorkspaceModule } from '../workspace/workspace.module'

const deliveryId = (campaignId: string, platform: string, author: string) => {
  const hash = createHash('sha256').update(`${campaignId}\0${platform}\0${personKey(author)}`).digest('hex').slice(0, 16)
  return `DL-${campaignId.slice(0, 24)}-${platform.slice(0, 12)}-${hash}`
}

/**
 * Automatic campaign DMs. This API still contacts nobody: when the creator has switched a campaign on, it hands the
 * creative agent a single-use permit for that campaign's exact DM to one person who commented the keyword on one of
 * that campaign's posts. Everything else is refused, and every permit and result is kept.
 */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly store: Store,
    private readonly audit: AuditService,
    private readonly keywords: KeywordsService,
    private readonly resources: ResourcesService,
    private readonly engagement: EngagementService,
  ) {}

  private get repo() {
    return this.store.collection<CampaignDelivery>('campaign_deliveries')
  }

  async list() {
    return (await this.repo.list()).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
  }

  private resourceOf(id: string) {
    return id ? this.resources.get(id).catch(() => null) : Promise.resolve(null)
  }

  /** The creator reads the exact DM and switches it on herself. A script's key cannot, even the creator's own. */
  async switchAuto(ctx: WriteContext, id: string, on: boolean, text = '') {
    const rule = await this.keywords.get(id)
    if (!on) return this.keywords.setAutoSend(ctx, id, null)
    if (ctx.actor.role !== 'creator' || ctx.actor.via !== 'login') throw new ForbiddenException('Only the creator, signed in to the dashboard, can switch auto-send on.')
    const resource = await this.resourceOf(rule.resourceId)
    const error = autoSendError(rule, resource)
    if (error) throw new BadRequestException(error)
    const dm = campaignDm(rule, resource)
    if (text !== dm) throw new BadRequestException('The DM changed since you read it. Read it again before switching auto-send on.')
    return this.keywords.setAutoSend(ctx, id, dm)
  }

  async permit(ctx: WriteContext, engagementId: string) {
    return this.engagement.exclusive(async () => {
      const e = await this.engagement.get(engagementId)
      const all = await this.engagement.list()
      // Only campaigns whose keyword is in the comment itself; what an agent typed in the keyword field does not count.
      const matching = (await this.keywords.list()).filter((r) => r.active && keywordMatches(e.comment, r.keyword))
      if (!matching.length) throw new ForbiddenException('No active campaign has a keyword in this comment.')
      let refusal = ''
      for (const rule of matching) {
        const resource = await this.resourceOf(rule.resourceId)
        const no = autoSendRefusal(rule, resource, e, all)
        if (no) {
          refusal ||= no
          continue
        }
        const before = (await this.repo.list({ campaignId: rule.id })).find((d) => d.platform === e.platform && samePerson(d.recipient, e.author))
        if (before) throw new ConflictException(`${before.recipient} already has a ${rule.keyword} permit (${before.id}, ${before.status}). One DM per person.`)
        const slot = await this.engagement.nextSlot()
        if (Date.parse(slot) > Date.now()) throw new ConflictException(`The stagger queue is full until ${slot}. Ask again then.`)
        const now = new Date().toISOString()
        const d: CampaignDelivery = {
          id: deliveryId(rule.id, e.platform, e.author),
          campaignId: rule.id,
          keyword: rule.keyword,
          engagementId: e.id,
          platform: e.platform,
          recipient: e.author,
          postUrl: e.postUrl || e.sourcePost,
          text: fillTemplate(rule.autoSendText!, e.author),
          status: 'issued',
          issuedAt: now,
          issuedTo: ctx.actor.name,
          resultAt: '',
          note: '',
          _meta: stamp(ctx),
        }
        try {
          await this.repo.insert(d)
        } catch (err) {
          if (err instanceof DuplicateIdError) throw new ConflictException(`${e.author} already has a ${rule.keyword} permit. One DM per person.`)
          throw err
        }
        await this.audit.record(ctx, 'create', 'campaign_deliveries', d.id)
        return d
      }
      throw new ForbiddenException(refusal)
    })
  }

  async result(ctx: WriteContext, id: string, body: DeliveryResultDto) {
    return this.engagement.exclusive(async () => {
      const d = await this.repo.get(id)
      if (!d) throw new NotFoundException(`${id} not found.`)
      if (d.issuedTo !== ctx.actor.name) throw new ForbiddenException('This permit belongs to another key.')
      if (d.status !== 'issued') throw new ConflictException(`${id} is already recorded as ${d.status}.`)
      if (body.text !== d.text) throw new BadRequestException('The text differs from the permit. Only the exact campaign DM is allowed.')
      const next: CampaignDelivery = { ...d, status: body.result, resultAt: new Date().toISOString(), note: body.note ?? '', _meta: stamp(ctx, d._meta) }
      await this.repo.replace(next)
      await this.audit.record(ctx, 'update', 'campaign_deliveries', id)
      await this.engagement.recordAuto(ctx, d.engagementId, next)
      return next
    })
  }
}

@Controller()
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get('api/campaign-deliveries')
  list() {
    return this.campaigns.list()
  }

  @Post('api/keywords/:id/auto-delivery')
  auto(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: AutoDeliveryDto) {
    return this.campaigns.switchAuto(w, id, body.on, body.text)
  }

  @Post('api/campaign-deliveries/permits')
  permit(@Writer() w: WriteContext, @Body() body: DeliveryPermitDto) {
    return this.campaigns.permit(w, body.engagementId)
  }

  @Post('api/campaign-deliveries/:id/result')
  result(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: DeliveryResultDto) {
    return this.campaigns.result(w, id, body)
  }
}

@Module({ imports: [EngagementModule, WorkspaceModule], controllers: [CampaignsController], providers: [CampaignsService], exports: [CampaignsService] })
export class CampaignsModule {}

