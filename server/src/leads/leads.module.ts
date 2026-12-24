import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'
import { checkLead } from '../common/draft-only'
import { CreateLeadDto, UpdateLeadDto, type ContentItem, type Lead } from '@growth-os/contracts'

@Injectable()
export class LeadsService extends CollectionService<Lead> {
  protected readonly collectionName = 'leads'
  protected readonly idPrefix = 'L'

  protected defaults(): Omit<Lead, 'id'> {
    return { handle: '', platform: 'other', type: 'client_inquiry', status: 'new', summary: '', nextStep: '', source: '', revenueEvidence: '', createdAt: new Date().toISOString().slice(0, 10) }
  }

  protected checkWrite(ctx: WriteContext, prev: Lead | null, next: Lead) {
    if (prev && (next.couponCode !== prev.couponCode || next.checkoutId !== prev.checkoutId || next.contentItemId !== prev.contentItemId))
      throw new ForbiddenException('Checkout evidence cannot be reassigned.')
    checkLead(ctx.actor, prev, next)
  }

  async create(ctx: WriteContext, input: Partial<Lead>) {
    if (!input.couponCode && !input.checkoutId && !input.contentItemId) return super.create(ctx, input)
    if (ctx.actor.role !== 'creator') throw new ForbiddenException('Only the creator imports checkout evidence.')
    if (!input.couponCode || !input.checkoutId?.startsWith('cs_live_')) throw new BadRequestException('A redemption requires a code and live checkout session.')
    const videos = await this.store.collection<ContentItem>('content_items').list({ couponCode: input.couponCode })
    if (videos.length !== 1 || videos[0].demo) throw new BadRequestException('No unique video for this code.')
    if ((await this.list({ checkoutId: input.checkoutId })).length) throw new ConflictException('Checkout already recorded.')
    const video = videos[0]
    if (input.contentItemId && input.contentItemId !== video.id) throw new BadRequestException('This code belongs to a different video.')
    return super.create(ctx, {
      ...input, contentItemId: video.id, platform: video.platform, source: 'Stripe Checkout', status: 'new',
      summary: `${input.couponCode} / ${video.title}`, nextStep: 'Follow up on the audit', revenueEvidence: input.checkoutId,
    })
  }

  async remove(ctx: WriteContext, id: string) {
    if ((await this.get(id)).checkoutId) throw new BadRequestException('Park the lead to retain the checkout receipt.')
    return super.remove(ctx, id)
  }
}

@Controller('api/leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list() {
    return this.leads.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateLeadDto) {
    return this.leads.create(w, body)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateLeadDto) {
    return this.leads.update(w, id, body)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.leads.remove(w, id)
  }
}

@Module({ controllers: [LeadsController], providers: [LeadsService], exports: [LeadsService] })
export class LeadsModule {}
