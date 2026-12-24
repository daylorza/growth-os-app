import { BadRequestException, Body, Controller, Delete, Get, Headers, Injectable, Module, NotFoundException, Param, Patch, Post, UnauthorizedException } from '@nestjs/common'
import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  CreateCouponDto,
  CreateCouponRedemptionDto,
  StripeCheckoutWebhookDto,
  UpdateCouponDto,
  type Coupon,
  type CouponRedemption,
  type Lead,
} from '@growth-os/contracts'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService, stamp } from '../common/collection.service'
import { checkCoupon } from '../common/draft-only'
import { AuditService } from '../db/audit.service'
import { Store } from '../db/store'

const normalizeCode = (c: string) => c.trim().toUpperCase()

/**
 * Per-video coupon tracking & Stripe checkout redemption intake.
 * Every redemption increments the video's coupon count (idempotent on stripeSessionId) and
 * automatically creates a follow-up Lead record linked to the exact video and coupon code.
 */
@Injectable()
export class CouponsService extends CollectionService<Coupon> {
  protected readonly collectionName = 'coupons'
  protected readonly idPrefix = 'CP'

  constructor(store: Store, audit: AuditService) {
    super(store, audit)
  }

  protected defaults(): Omit<Coupon, 'id'> {
    return {
      code: '',
      series: '',
      contentItemId: '',
      offerName: '',
      discountPct: 50,
      stripeCouponId: '',
      stripePromoCodeId: '',
      active: true,
      redemptionCount: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    }
  }

  protected checkWrite(ctx: WriteContext, prev: Coupon | null, next: Coupon) {
    checkCoupon(ctx.actor, prev, next)
  }

  async create(ctx: WriteContext, input: Partial<Coupon>) {
    const code = normalizeCode(input.code ?? '')
    const existing = (await this.list()).find((c) => normalizeCode(c.code) === code)
    if (existing) throw new BadRequestException(`Coupon code ${code} already exists (${existing.id}).`)
    return super.create(ctx, { ...input, code, redemptionCount: 0 })
  }

  async update(ctx: WriteContext, id: string, changes: Partial<Coupon>) {
    if (changes.code) {
      const code = normalizeCode(changes.code)
      const clash = (await this.list()).find((c) => c.id !== id && normalizeCode(c.code) === code)
      if (clash) throw new BadRequestException(`Coupon code ${code} already exists (${clash.id}).`)
      return super.update(ctx, id, { ...changes, code })
    }
    return super.update(ctx, id, changes)
  }

  listRedemptions() {
    return this.store.collection<CouponRedemption>('coupon_redemptions').list()
  }

  private async nextSequentialId(collection: 'coupon_redemptions' | 'leads', prefix: string) {
    const existing = await this.store.collection<{ id: string }>(collection).list()
    const re = new RegExp(`^${prefix}-(\\d+)$`)
    const max = existing.reduce((m, d) => {
      const n = Number(re.exec(d.id)?.[1])
      return Number.isFinite(n) && n > m ? n : m
    }, 0)
    return `${prefix}-${String(max + 1).padStart(3, '0')}`
  }

  /**
   * Logs a coupon redemption, deduplicates on stripeSessionId, and enforces Stripe verification before
   * creating a Lead with revenue evidence (no attestation-only revenue).
   * - Verified Stripe webhook calls (`stripeVerified === true`) create/upgrade the Lead with revenue evidence.
   * - Manual entries without an already-verified Stripe checkout session stay `pending_stripe_verification`
   *   and NEVER create a revenue-evidenced Lead.
   */
  async recordRedemption(ctx: WriteContext, input: CreateCouponRedemptionDto, stripeVerified = false) {
    const code = normalizeCode(input.code)
    const coupons = await this.list()
    const coupon = coupons.find((c) => normalizeCode(c.code) === code)
    if (!coupon) throw new NotFoundException(`Coupon code ${code} not found.`)

    const redemptionsRepo = this.store.collection<CouponRedemption>('coupon_redemptions')
    const allRedemptions = await redemptionsRepo.list()
    const sessionId = input.stripeSessionId?.trim() ?? ''

    // If a redemption with this Stripe session already exists, deduplicate — or upgrade a pending manual entry once Stripe verifies it.
    if (sessionId) {
      const existing = allRedemptions.find((r) => r.stripeSessionId === sessionId)
      if (existing) {
        if (existing.verificationStatus === 'verified_stripe') {
          const lead = existing.leadId ? await this.store.collection<Lead>('leads').get(existing.leadId) : null
          return { redemption: existing, lead, deduplicated: true, verified: true }
        }
        if (stripeVerified) {
          const leadId = await this.nextSequentialId('leads', 'L')
          const evidence = `Stripe verified session ${sessionId}`
          const lead: Lead = {
            id: leadId,
            handle: input.customerHandle.trim() || existing.customerHandle,
            platform: 'other',
            type: 'client_inquiry',
            status: 'new',
            summary: `Redeemed ${coupon.code} (${coupon.discountPct}% off ${coupon.offerName})${coupon.contentItemId ? ` from video ${coupon.contentItemId}` : ''}.`,
            nextStep: 'Follow up on audit checkout and onboarding',
            source: `Coupon ${coupon.code}${coupon.contentItemId ? ` · ${coupon.contentItemId}` : ''}`,
            ...(input.amountPaid !== undefined ? { attributedRevenue: input.amountPaid } : {}),
            revenueEvidence: evidence,
            createdAt: (input.redeemedAt ?? existing.redeemedAt).slice(0, 10),
            _meta: stamp(ctx),
          }
          await this.store.collection<Lead>('leads').insert(lead)
          await this.audit.record(ctx, 'create', 'leads', leadId)
          const upgraded: CouponRedemption = {
            ...existing,
            ...(input.amountPaid !== undefined ? { amountPaid: input.amountPaid } : {}),
            ...(input.discountApplied !== undefined ? { discountApplied: input.discountApplied } : {}),
            leadId,
            source: 'stripe_webhook',
            verificationStatus: 'verified_stripe',
            verifiedAt: new Date().toISOString(),
            _meta: stamp(ctx, existing._meta),
          }
          await redemptionsRepo.replace(upgraded)
          await this.audit.record(ctx, 'update', 'coupon_redemptions', upgraded.id)
          const updatedCoupon: Coupon = { ...coupon, redemptionCount: (coupon.redemptionCount ?? 0) + 1, _meta: stamp(ctx, coupon._meta) }
          await this.store.collection<Coupon>('coupons').replace(updatedCoupon)
          return { redemption: upgraded, lead, deduplicated: false, verified: true }
        }
        return { redemption: existing, lead: null, deduplicated: true, verified: false }
      }
    }

    const redeemedAt = input.redeemedAt ?? new Date().toISOString()

    // Manual entries cannot fabricate revenue evidence or revenue-backed leads without Stripe verification.
    if (!stripeVerified) {
      const redemptionId = input.id ?? (await this.nextSequentialId('coupon_redemptions', 'CR'))
      const redemption: CouponRedemption = {
        id: redemptionId,
        couponId: coupon.id,
        code: coupon.code,
        contentItemId: coupon.contentItemId,
        customerHandle: input.customerHandle.trim(),
        stripeSessionId: sessionId,
        currency: (input.currency ?? 'usd').toLowerCase(),
        redeemedAt,
        leadId: '',
        source: 'manual',
        verificationStatus: 'pending_stripe_verification',
        _meta: stamp(ctx),
      }
      await redemptionsRepo.insert(redemption)
      await this.audit.record(ctx, 'create', 'coupon_redemptions', redemptionId)
      return {
        redemption,
        lead: null,
        deduplicated: false,
        verified: false,
        note: 'Pending Stripe verification: manual entry does not create a revenue-evidenced lead until Stripe confirms the checkout session.',
      }
    }

    const leadId = await this.nextSequentialId('leads', 'L')
    const evidence = sessionId ? `Stripe verified session ${sessionId}` : ''
    const canAttribute = ctx.actor.role === 'creator' && input.amountPaid !== undefined && !!evidence
    const lead: Lead = {
      id: leadId,
      handle: input.customerHandle.trim(),
      platform: 'other',
      type: 'client_inquiry',
      status: 'new',
      summary: `Redeemed ${coupon.code} (${coupon.discountPct}% off ${coupon.offerName})${coupon.contentItemId ? ` from video ${coupon.contentItemId}` : ''}.`,
      nextStep: 'Follow up on audit checkout and onboarding',
      source: `Coupon ${coupon.code}${coupon.contentItemId ? ` · ${coupon.contentItemId}` : ''}`,
      ...(canAttribute ? { attributedRevenue: input.amountPaid } : {}),
      revenueEvidence: evidence,
      createdAt: redeemedAt.slice(0, 10),
      _meta: stamp(ctx),
    }
    await this.store.collection<Lead>('leads').insert(lead)
    await this.audit.record(ctx, 'create', 'leads', leadId)

    const redemptionId = input.id ?? (await this.nextSequentialId('coupon_redemptions', 'CR'))
    const redemption: CouponRedemption = {
      id: redemptionId,
      couponId: coupon.id,
      code: coupon.code,
      contentItemId: coupon.contentItemId,
      customerHandle: input.customerHandle.trim(),
      stripeSessionId: sessionId,
      ...(input.amountPaid !== undefined ? { amountPaid: input.amountPaid } : {}),
      ...(input.discountApplied !== undefined ? { discountApplied: input.discountApplied } : {}),
      currency: (input.currency ?? 'usd').toLowerCase(),
      redeemedAt,
      leadId,
      source: 'stripe_webhook',
      verificationStatus: 'verified_stripe',
      verifiedAt: new Date().toISOString(),
      _meta: stamp(ctx),
    }
    await redemptionsRepo.insert(redemption)
    await this.audit.record(ctx, 'create', 'coupon_redemptions', redemptionId)

    const updatedCoupon: Coupon = { ...coupon, redemptionCount: (coupon.redemptionCount ?? 0) + 1, _meta: stamp(ctx, coupon._meta) }
    await this.store.collection<Coupon>('coupons').replace(updatedCoupon)
    return { redemption, lead, deduplicated: false, verified: true }
  }

  /**
   * Inbound Stripe webhook handler (checkout.session.completed). Pure inbound verification (HMAC-SHA256
   * when STRIPE_WEBHOOK_SECRET is configured); makes zero outbound network calls.
   */
  async handleStripeWebhook(body: StripeCheckoutWebhookDto, signature?: string) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
    if (!secret) {
      throw new BadRequestException('STRIPE_WEBHOOK_SECRET is not configured on this host; cannot verify Stripe webhook.')
    }
    if (!signature) throw new UnauthorizedException('Missing stripe-signature header.')
    const parts = Object.fromEntries(signature.split(',').map((p) => p.split('=')))
    const t = parts.t
    const v1 = parts.v1
    if (!t || !v1) throw new UnauthorizedException('Invalid stripe-signature header.')
    const expected = createHmac('sha256', secret).update(`${t}.${JSON.stringify(body)}`).digest('hex')
    const a = Buffer.from(v1, 'utf8')
    const b = Buffer.from(expected, 'utf8')
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Invalid Stripe webhook signature.')
    if (body.type !== 'checkout.session.completed') return { ignored: true, type: body.type }

    const obj = (body.data?.object ?? body.data) as Record<string, unknown>
    const metadata = (obj.metadata ?? {}) as Record<string, unknown>
    const totalDetails = (obj.total_details ?? {}) as Record<string, unknown>
    const customerDetails = (obj.customer_details ?? {}) as Record<string, unknown>
    const code = String(metadata.coupon_code ?? metadata.promo_code ?? obj.coupon_code ?? '').trim()
    if (!code) return { ignored: true, reason: 'No coupon_code in checkout session metadata.' }

    const customerHandle = String(metadata.handle ?? customerDetails.name ?? customerDetails.email ?? 'stripe-customer').trim()
    const stripeSessionId = String(obj.id ?? body.id ?? '').trim()
    if (!stripeSessionId) throw new BadRequestException('Stripe checkout session id is required.')
    const amountTotal = typeof obj.amount_total === 'number' ? Math.round(obj.amount_total) / 100 : undefined
    const discountAmount = typeof totalDetails.amount_discount === 'number' ? Math.round(totalDetails.amount_discount) / 100 : undefined
    const currency = typeof obj.currency === 'string' ? obj.currency : 'usd'

    const systemCtx: WriteContext = { actor: { role: 'creator', name: 'stripe-webhook' }, source: 'stripe-webhook' }
    return this.recordRedemption(
      systemCtx,
      {
        code,
        customerHandle,
        stripeSessionId,
        amountPaid: amountTotal,
        discountApplied: discountAmount,
        currency,
        source: 'stripe_webhook',
      },
      true,
    )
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
    return this.coupons.create(w, body as Partial<Coupon>)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateCouponDto) {
    return this.coupons.update(w, id, body as Partial<Coupon>)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.coupons.remove(w, id)
  }
}

@Controller('api/coupon-redemptions')
export class CouponRedemptionsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  list() {
    return this.coupons.listRedemptions()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateCouponRedemptionDto) {
    return this.coupons.recordRedemption(w, body)
  }
}

@Controller('api/webhooks')
export class StripeWebhookController {
  constructor(private readonly coupons: CouponsService) {}

  @Post('stripe-checkout')
  checkout(@Body() body: StripeCheckoutWebhookDto, @Headers('stripe-signature') sig?: string) {
    return this.coupons.handleStripeWebhook(body, sig)
  }
}

@Module({
  controllers: [CouponsController, CouponRedemptionsController, StripeWebhookController],
  providers: [CouponsService],
  exports: [CouponsService],
})
export class CouponsModule {}
