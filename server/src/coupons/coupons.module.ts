import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { CreateCouponDto, CreateRedemptionDto, UNKNOWN, UpdateCouponDto, toMetric, type Coupon, type Redemption } from '@growth-os/contracts'
import { createHash } from 'node:crypto'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'
import { AuditService } from '../db/audit.service'
import { Store } from '../db/store'
import { LeadsModule, LeadsService } from '../leads/leads.module'

/** One code per video, so a redemption says which video earned it. */
@Injectable()
export class CouponsService extends CollectionService<Coupon> {
  protected readonly collectionName = 'coupons'
  protected readonly idPrefix = 'CO'

  protected defaults(): Omit<Coupon, 'id'> {
    return { code: '', contentItemId: '', offer: '', percentOff: UNKNOWN, active: true }
  }

  private async clean(input: Partial<Coupon>, selfId?: string): Promise<Partial<Coupon>> {
    const next = { ...input, ...(input.code ? { code: input.code.trim().toUpperCase() } : {}), ...('percentOff' in input ? { percentOff: toMetric(input.percentOff) } : {}) }
    if (next.contentItemId && !(await this.store.collection('content_items').get(next.contentItemId))) throw new BadRequestException(`Content item ${next.contentItemId} does not exist.`)
    if (next.code && (await this.list({ code: next.code })).some((c) => c.id !== selfId)) throw new ConflictException(`${next.code} already belongs to another video.`)
    return next
  }

  async create(ctx: WriteContext, input: Partial<Coupon>) {
    this.own(ctx)
    return super.create(ctx, await this.clean(input))
  }

  async update(ctx: WriteContext, id: string, changes: Partial<Coupon>) {
    this.own(ctx)
    return super.update(ctx, id, await this.clean(changes, id))
  }
}

@Injectable()
export class RedemptionsService extends CollectionService<Redemption> {
  protected readonly collectionName = 'redemptions'
  protected readonly idPrefix = 'RD'

  constructor(
    store: Store,
    audit: AuditService,
    private readonly coupons: CouponsService,
    private readonly leads: LeadsService,
  ) {
    super(store, audit)
  }

  protected defaults(): Omit<Redemption, 'id'> {
    return { couponId: '', code: '', contentItemId: '', customer: '', amount: UNKNOWN, currency: '', at: new Date().toISOString(), source: '', externalId: '', leadId: '' }
  }

  /** Records a redemption once, ties it to the code's video, and opens a lead to follow up. */
  async redeem(ctx: WriteContext, input: CreateRedemptionDto) {
    this.own(ctx)
    const code = input.code.trim().toUpperCase()
    const coupon = (await this.coupons.list({ code }))[0]
    if (!coupon) throw new BadRequestException(`No coupon ${code}. Add it to its video first.`)
    const externalId = input.externalId?.trim() ?? ''
    const id = externalId ? `RD-${createHash('sha256').update(externalId).digest('hex').slice(0, 16)}` : undefined
    const known = id && (await this.repo.get(id))
    if (known && known.leadId) return known
    const amount = toMetric(input.amount)
    let r = known
    if (!r) {
      try {
        r = await this.create(ctx, { ...(id ? { id } : {}), couponId: coupon.id, code, contentItemId: coupon.contentItemId, customer: input.customer ?? '', amount, currency: (input.currency ?? '').toUpperCase(), ...(input.at ? { at: input.at } : {}), source: input.source, externalId })
      } catch (e) {
        if (id && e instanceof ConflictException) r = await this.repo.get(id)
        if (!r) throw e
        if (r.leadId) return r
      }
    }
    const paid = r.amount === UNKNOWN ? `amount ${UNKNOWN}` : `${r.amount} ${r.currency}`.trim()
    const lead = await this.leads.create(ctx, {
      ...(id ? { id: `L-${id}` } : {}),
      handle: r.customer,
      platform: 'other',
      type: 'client_inquiry',
      summary: `Redeemed ${code}${coupon.offer ? ` (${coupon.offer})` : ''}, ${paid}.`,
      nextStep: 'Follow up on the redemption',
      source: `Coupon ${code} · ${coupon.contentItemId}`,
      createdAt: r.at.slice(0, 10),
      ...(typeof r.amount === 'number' && r.externalId ? { attributedRevenue: r.amount, revenueEvidence: `${r.source} ${r.externalId}, ${r.currency}` } : {}),
    }).catch((e) => {
      // The lead was opened by an earlier attempt that stopped before linking it.
      if (id && e instanceof ConflictException) return { id: `L-${id}` }
      throw e
    })
    return this.update(ctx, r.id, { leadId: lead.id })
  }
}

@Controller('api/coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  list() {
    return this.coupons.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateCouponDto) {
    return this.coupons.create(w, body)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateCouponDto) {
    return this.coupons.update(w, id, body)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.coupons.remove(w, id)
  }
}

@Controller('api/redemptions')
export class RedemptionsController {
  constructor(private readonly redemptions: RedemptionsService) {}

  @Get()
  list() {
    return this.redemptions.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateRedemptionDto) {
    return this.redemptions.redeem(w, body)
  }
}

@Module({ imports: [LeadsModule], controllers: [CouponsController, RedemptionsController], providers: [CouponsService, RedemptionsService], exports: [CouponsService, RedemptionsService] })
export class CouponsModule {}
