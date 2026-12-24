import type { INestApplication } from '@nestjs/common'
import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MemoryStore } from '../src/db/memory.store'
import { TenantStoreRegistry } from '../src/db/tenant-store'
import { as, basic, bearer, makeApp } from './helpers'

describe('growth engine: guards, pipelines, reply engine, coupons, analytics and multi-tenant layer', () => {
  let app: INestApplication

  beforeAll(async () => {
    app = await makeApp()
  })
  afterAll(() => app.close())

  it('enforces per-campaign keyword auto-send guards strictly on the server', async () => {
    const creator = as(app, basic)
    const creative = as(app, bearer('creative'))

    const { body: res } = await creator.post('/api/resources', {
      name: 'Agent Starter Kit',
      url: 'https://example.com/agent-kit',
      description: 'Free AI agent workflow starter kit',
    })
    expect(res.id).toMatch(/^RS-/)

    // Default autoSend is false; agents cannot create or enable keywords.
    expect((await creative.post('/api/keywords', { keyword: 'AGENT', autoSend: true })).status).toBe(403)

    // Creator cannot enable autoSend without active=true, DM delivery, resource, postUrls, and resource URL in template.
    const { body: kw } = await creator.post('/api/keywords', {
      keyword: 'AGENT',
      resourceId: res.id,
      approvedResource: `${res.name}: ${res.url}`,
      deliveryMethod: 'TikTok DM',
      cta: 'Comment AGENT',
      replyTemplate: 'Hey {name}, here is the kit: {resource_url}',
      active: true,
      postUrls: [],
    })
    expect(kw.autoSend).toBe(false)

    // Wildcard auto-send (empty postUrls) must be rejected.
    expect((await creator.patch(`/api/keywords/${kw.id}`, { autoSend: true })).status).toBe(400)

    // Add specific post URL, but break template (remove resource URL): rejected.
    expect(
      (
        await creator.patch(`/api/keywords/${kw.id}`, {
          postUrls: ['https://example.com/@creator/video/9001'],
          replyTemplate: 'Hey {name}, check my bio',
          autoSend: true,
        })
      ).status,
    ).toBe(400)

    // Restore valid template with resource URL, keep autoSend off: agent fulfillment MUST be refused (403).
    expect(
      (
        await creator.patch(`/api/keywords/${kw.id}`, {
          postUrls: ['https://example.com/@creator/video/9001'],
          replyTemplate: 'Hey {name}, here is the kit: {resource_url}',
          autoSend: false,
        })
      ).status,
    ).toBe(200)

    const exactMessage = 'Hey sam, here is the kit: https://example.com/agent-kit'
    expect(
      (
        await creative.post('/api/campaign-logs', {
          campaignId: kw.id,
          recipient: '@sam',
          platform: 'tiktok',
          postUrl: 'https://example.com/@creator/video/9001',
          messageText: exactMessage,
        })
      ).status,
    ).toBe(403)

    // Creator enables autoSend: true.
    expect((await creator.patch(`/api/keywords/${kw.id}`, { autoSend: true })).status).toBe(200)

    // Wrong post URL is refused (403).
    expect(
      (
        await creative.post('/api/campaign-logs', {
          campaignId: kw.id,
          recipient: '@sam',
          platform: 'tiktok',
          postUrl: 'https://example.com/@creator/video/9999',
          messageText: exactMessage,
        })
      ).status,
    ).toBe(403)

    // Altered message text is refused (403).
    expect(
      (
        await creative.post('/api/campaign-logs', {
          campaignId: kw.id,
          recipient: '@sam',
          platform: 'tiktok',
          postUrl: 'https://example.com/@creator/video/9001',
          messageText: 'Hey sam, buy my $999 course instead!',
        })
      ).status,
    ).toBe(403)

    // Exact DM on exact post succeeds and is logged with who, when, which post.
    const ok = await creative.post('/api/campaign-logs', {
      campaignId: kw.id,
      recipient: '@sam',
      platform: 'tiktok',
      postUrl: 'https://example.com/@creator/video/9001?ref=share',
      messageText: exactMessage,
    })
    expect(ok.status).toBe(201)
    expect(ok.body).toMatchObject({
      campaignId: kw.id,
      keyword: 'AGENT',
      resourceId: res.id,
      recipient: '@sam',
      messageText: exactMessage,
    })
    expect(ok.body.sentAt).toMatch(/^\d{4}-/)

    // Duplicate send to the same person (different spelling!) on the same post is refused (400).
    expect(
      (
        await creative.post('/api/campaign-logs', {
          campaignId: kw.id,
          recipient: 'Sam',
          platform: 'tiktok',
          postUrl: 'https://example.com/@creator/video/9001',
          messageText: 'Hey Sam, here is the kit: https://example.com/agent-kit',
        })
      ).status,
    ).toBe(400)
  })

  it('runs the reply engine: discovery dedupe across spellings, grounded drafts, and creator-only stagger queue', async () => {
    const creator = as(app, basic)
    const creative = as(app, bearer('creative'))

    // Seed an existing engagement item for Alex Dev @alexdev on Threads.
    await creative.post('/api/engagement-queue', {
      platform: 'threads',
      author: 'Alex Dev @alexdev',
      comment: 'Loved the breakdown',
      sourcePost: 'https://example.com/t/1',
      status: 'drafted',
    })

    // Discover two fresh Threads targets: one repeat contact (different spelling), two fresh contacts.
    const dup = await creative.post('/api/discovery-targets', {
      platform: 'threads',
      query: 'applied to 100 jobs',
      author: 'alexdev',
      postUrl: 'https://example.com/t/101',
      postText: 'I applied to 100 jobs this month and got 1 response',
    })
    expect(dup.status).toBe(201)
    expect(dup.body.priorContactIds.length).toBeGreaterThan(0)
    expect(dup.body.note).toContain('Dedupe warning')

    const fresh1 = await creative.post('/api/discovery-targets', {
      platform: 'threads',
      query: 'applied to 100 jobs',
      author: '@jordan_builds',
      postUrl: 'https://example.com/t/102',
      postText: 'Applied to 100 jobs and still tweaking my resume',
    })
    const fresh2 = await creative.post('/api/discovery-targets', {
      platform: 'threads',
      query: 'applied to 100 jobs',
      author: '@taylor_ops',
      postUrl: 'https://example.com/t/103',
      postText: 'Applied to 100 jobs with zero interviews',
    })
    expect(fresh1.body.priorContactIds).toEqual([])
    expect(fresh2.body.priorContactIds).toEqual([])

    // Ground drafts person-first with ZERO links and ZERO pitches; stays drafted (never auto-approved).
    const g1 = await creative.post(`/api/discovery-targets/${fresh1.body.id}/ground`, {})
    expect(g1.status).toBe(201)
    expect(g1.body.status).toBe('drafted')
    expect(g1.body.draftText).toContain('jordan_builds')
    expect(g1.body.draftText).not.toMatch(/https?:\/\/|www\./i)
    expect(g1.body.groundedNotes).toContain('no links')
    // Server strictly refuses discovery reply drafts containing a URL.
    expect(
      (
        await creative.patch(`/api/discovery-targets/${fresh1.body.id}`, {
          draftText: 'Check out my guide at https://example.com/guide',
        })
      ).status,
    ).toBe(400)
    await creative.post(`/api/discovery-targets/${fresh2.body.id}/ground`, {})
    await creative.post(`/api/discovery-targets/${dup.body.id}/ground`, {})

    // Agents cannot approve or stagger-queue targets.
    expect((await creative.patch(`/api/discovery-targets/${fresh1.body.id}`, { status: 'approved' })).status).toBe(403)
    expect((await creative.post('/api/discovery-targets/stagger', { batchSize: 1, intervalMinutes: 60 })).status).toBe(403)

    // Creator approves all three, then runs stagger queue (batchSize 1, interval 60 min): duplicate is skipped!
    await creator.patch(`/api/discovery-targets/${dup.body.id}`, { status: 'approved' })
    await creator.patch(`/api/discovery-targets/${fresh1.body.id}`, { status: 'approved' })
    await creator.patch(`/api/discovery-targets/${fresh2.body.id}`, { status: 'approved' })

    const startAt = '2026-12-25T15:00:00.000Z'
    const staggered = await creator.post('/api/discovery-targets/stagger', { batchSize: 1, intervalMinutes: 60, startAt })
    expect(staggered.status).toBe(201)
    expect(staggered.body.skippedDuplicates).toContain(dup.body.id)
    expect(staggered.body.queued).toHaveLength(2)
    expect(staggered.body.queued[0].staggerBatch).toBe(1)
    expect(staggered.body.queued[1].staggerBatch).toBe(2)
    const gapMinutes = (Date.parse(staggered.body.queued[1].staggerSlotAt) - Date.parse(staggered.body.queued[0].staggerSlotAt)) / 60_000
    expect(gapMinutes).toBe(60)
  })

  it('requires Stripe verification before a coupon redemption becomes a lead with revenue evidence (no attestation-only revenue)', async () => {
    const creator = as(app, basic)
    const creative = as(app, bearer('creative'))
    const worker = as(app, bearer('worker'))

    const { body: video } = await creator.post('/api/content', { title: 'REVAMP Ep 1: Automating intake', pillar: 'business' })
    expect((await creative.post('/api/coupons', { code: 'REVAMP01', offerName: 'AI Audit', discountPct: 50 })).status).toBe(403)

    const { body: coupon } = await creator.post('/api/coupons', {
      code: 'revamp01',
      series: 'REVAMP',
      contentItemId: video.id,
      offerName: 'AI Audit',
      discountPct: 50,
    })
    expect(coupon.code).toBe('REVAMP01')
    expect(coupon.redemptionCount).toBe(0)

    // Manual entry without Stripe verification stays pending_stripe_verification and creates NO revenue-evidenced lead!
    const manual = await creator.post('/api/coupon-redemptions', {
      code: 'REVAMP01',
      customerHandle: '@mayaclinic',
      stripeSessionId: 'cs_live_1001',
      amountPaid: 250,
      source: 'manual',
    })
    expect(manual.status).toBe(201)
    expect(manual.body.verified).toBe(false)
    expect(manual.body.lead).toBeNull()
    expect(manual.body.redemption.verificationStatus).toBe('pending_stripe_verification')
    expect(manual.body.redemption.leadId).toBe('')

    // Stripe webhook intake with mandatory HMAC verification upgrades the pending redemption and creates the verified lead.
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_12345'
    try {
      const payload = {
        id: 'evt_001',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_live_1001',
            amount_total: 25000,
            currency: 'usd',
            total_details: { amount_discount: 25000 },
            customer_details: { name: 'Maya Clinic', email: 'maya@example.com' },
            metadata: { coupon_code: 'REVAMP01', handle: '@mayaclinic' },
          },
        },
      }
      // Missing/bad signature rejected.
      expect((await worker.post('/api/webhooks/stripe-checkout', payload)).status).toBe(401)

      const ts = '1766534400'
      const sig = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${JSON.stringify(payload)}`).digest('hex')
      const ok = await worker.post('/api/webhooks/stripe-checkout', payload, { 'stripe-signature': `t=${ts},v1=${sig}` })
      expect(ok.status).toBe(201)
      expect(ok.body.deduplicated).toBe(false)
      expect(ok.body.verified).toBe(true)
      expect(ok.body.redemption.verificationStatus).toBe('verified_stripe')
      expect(ok.body.lead).toMatchObject({
        handle: '@mayaclinic',
        type: 'client_inquiry',
        attributedRevenue: 250,
        revenueEvidence: 'Stripe verified session cs_live_1001',
      })
      expect(ok.body.lead.source).toContain('REVAMP01')
      expect(ok.body.lead.source).toContain(video.id)

      // Replaying the same Stripe session is idempotent (no duplicate lead or double count).
      const replay = await worker.post('/api/webhooks/stripe-checkout', payload, { 'stripe-signature': `t=${ts},v1=${sig}` })
      expect(replay.status).toBe(201)
      expect(replay.body.deduplicated).toBe(true)

      const coupons = await creator.get('/api/coupons')
      expect(coupons.body.find((c: { id: string }) => c.id === coupon.id).redemptionCount).toBe(1)
    } finally {
      delete process.env.STRIPE_WEBHOOK_SECRET
    }
  })

  it('enforces hook format tagging at approval, raw metrics only, minimum 3 measured posts per format before naming a winner, and cited briefs', async () => {
    const creator = as(app, basic)
    const worker = as(app, bearer('worker'))
    const oldDate = new Date(Date.now() - 8 * 86_400_000).toISOString()

    // Untagged post with a question mark in title must NEVER be regex-guessed into "curiosity".
    const { body: untagged } = await creator.post('/api/content', {
      title: 'Why did this happen?',
      platform: 'tiktok',
      pillar: 'build',
      metrics: { views: 5000, likes: 200, comments: 20, shares: 30, source: 'TikTok Studio', measuredAt: '2026-12-20' },
    })
    await creator.patch(`/api/content/${untagged.id}`, { approval: 'approved', status: 'published', url: 'https://example.com/v/untagged', publishedAt: oldDate })

    // Helper to create, tag at approval via decision route, and walk Buffer target through draft -> approved -> scheduled -> sent with 7d checkpoints.
    const futureAt = new Date(Date.now() + 3_600_000).toISOString()
    const publishTagged = async (title: string, hookKind: 'outcome' | 'curiosity' | 'other', views: number, likes: number, comments: number, shares: number) => {
      const { body: item } = await creator.post('/api/content', { title, platform: 'tiktok', pillar: 'build', mediaUrl: 'https://cdn.example.com/clip.mp4' })
      const dec = await creator.post(`/api/content-items/${item.id}/decision`, { decision: 'approve', hookKind })
      expect(dec.status).toBe(201)
      const checkpoint = {
        source: 'buffer' as const,
        measuredAt: '2026-12-20T12:00:00.000Z',
        readAt: '2026-12-20T13:00:00.000Z',
        values: [
          { type: 'views', name: 'Views', value: views, unit: 'count' as const },
          { type: 'likes', name: 'Likes', value: likes, unit: 'count' as const },
          { type: 'comments', name: 'Comments', value: comments, unit: 'count' as const },
          { type: 'shares', name: 'Shares', value: shares, unit: 'count' as const },
        ],
      }
      const baseTarget = { platform: 'tiktok' as const, caption: title, scheduledAt: futureAt, bufferPostId: '', liveUrl: '', error: '' }
      expect((await creator.patch(`/api/content/${item.id}`, { targets: [{ ...baseTarget, status: 'draft' }] })).status).toBe(200)
      expect((await creator.patch(`/api/content/${item.id}`, { targets: [{ ...baseTarget, status: 'approved' }] })).status).toBe(200)
      expect((await creator.patch(`/api/content/${item.id}`, { targets: [{ ...baseTarget, status: 'scheduled', bufferPostId: `bp-${item.id}` }] })).status).toBe(200)
      expect(
        (
          await creator.patch(`/api/content/${item.id}`, {
            publishedAt: oldDate,
            targets: [
              {
                ...baseTarget,
                status: 'sent',
                bufferPostId: `bp-${item.id}`,
                liveUrl: `https://example.com/v/${item.id}`,
                metrics: checkpoint,
                metricCheckpoints: { '7d': checkpoint },
              },
            ],
          })
        ).status,
      ).toBe(200)
      return item
    }

    // With only 2 outcome + 2 curiosity posts (<3 minimum), winner MUST stay UNKNOWN and state exact shortfalls!
    const o1 = await publishTagged('Outcome 1', 'outcome', 8000, 400, 80, 120)
    await publishTagged('Outcome 2', 'outcome', 6000, 300, 60, 90)
    await publishTagged('Curiosity 1', 'curiosity', 2000, 40, 10, 10)
    await publishTagged('Curiosity 2', 'curiosity', 1800, 36, 9, 9)

    const belowMin = await creator.get('/api/analytics/hooks')
    expect(belowMin.status).toBe(200)
    expect(belowMin.body.platforms.tiktok.winningHookKind).toBe('UNKNOWN')
    expect(belowMin.body.platforms.tiktok.untaggedCount).toBe(1)
    expect(belowMin.body.platforms.tiktok.winnerReason).toContain('outcome: 1 more needed')
    expect(belowMin.body.platforms.tiktok.winnerReason).toContain('curiosity: 1 more needed')
    // No invented scores anywhere in the response.
    expect(JSON.stringify(belowMin.body)).not.toContain('hookScore')
    expect(JSON.stringify(belowMin.body)).not.toContain('viralVelocity')

    // Add the 3rd measured post for BOTH outcome and curiosity -> winner query can now honestly name outcome!
    await publishTagged('Outcome 3', 'outcome', 7000, 350, 70, 105)
    await publishTagged('Curiosity 3', 'curiosity', 2200, 44, 11, 11)

    const measured = await worker.post('/api/dispatch/measure-requests', {})
    expect(measured.status).toBe(201)
    expect(measured.body.sent).toContain(`H-MEASURE-${o1.id}-7d`)

    const hooks = await creator.get('/api/analytics/hooks')
    expect(hooks.status).toBe(200)
    expect(hooks.body.platforms.tiktok.winningHookKind).toBe('outcome')
    expect(hooks.body.platforms.tiktok.measuredPosts[0].contentItemId).toBe(o1.id)
    expect(hooks.body.platforms.tiktok.measuredPosts[0].engagementRate).toBe(7.5)
    expect(hooks.body.platforms.tiktok.measuredPosts[0].checkpoint).toBe('7d')
    expect(hooks.body.platforms.x.winningHookKind).toBe('UNKNOWN')
    expect(hooks.body.platforms.x.avgEngagementRate).toBe('UNKNOWN')

    // Weekly summary cites measured post IDs behind every claim.
    const weekly = await creator.get('/api/analytics/weekly-summary')
    expect(weekly.status).toBe(200)
    expect(weekly.body.platforms.tiktok.whatGrew.topPost.id).toBe(o1.id)
    expect(weekly.body.platforms.tiktok.citedPosts.length).toBeGreaterThanOrEqual(6)
    expect(weekly.body.platforms.tiktok.whatToMakeNext.join(' ')).toContain(o1.id)

    // Next brief from measured post cites exact metrics; next brief from unmeasured post states plainly it has no measurements.
    const nextMeasured = await creator.post(`/api/content-items/${o1.id}/next-brief`, {})
    expect(nextMeasured.status).toBe(201)
    expect(nextMeasured.body.sourceItemId).toBe(o1.id)
    expect(nextMeasured.body.selectedHook).toBe('outcome')
    expect(nextMeasured.body.claimSource).toContain('7d checkpoint')
    expect(nextMeasured.body.status).toBe('draft')
    expect(nextMeasured.body.approval).toBe('pending')

    const { body: unmeasured } = await creator.post('/api/content', { title: 'Unmeasured idea', platform: 'threads' })
    const nextUnmeasured = await creator.post(`/api/content-items/${unmeasured.id}/next-brief`, {})
    expect(nextUnmeasured.status).toBe(201)
    expect(nextUnmeasured.body.objective).toContain('Generated from no measurements')
    expect(nextUnmeasured.body.claimSource).toContain('UNKNOWN')
  })

  it('routes live API requests into an isolated tenant store via x-growth-tenant without leaking to default workspace', async () => {
    const creator = as(app, basic)
    const creative = as(app, bearer('creative'))

    const medSpaProfile = {
      creatorName: 'Dr. Elena',
      brandName: 'GLOW_MEDSPA',
      company: 'Glow Aesthetics',
      projectName: 'Booking Engine',
      handles: { tiktok: '@glowmedspa', threads: '@glowmedspa' },
      agents: { analyst: { name: 'Scout', role: 'Analytics' }, creative: { name: 'Quill', role: 'Creative' } },
      sample: false,
    }

    // Agents cannot create tenants.
    expect((await creative.post('/api/tenants', { id: 'glow-medspa', name: 'Glow Med Spa', industry: 'med_spa', profile: medSpaProfile })).status).toBe(403)

    // Disabling requireCreatorApproval is refused.
    expect(
      (
        await creator.post('/api/tenants', {
          id: 'unsafe-tenant',
          name: 'Unsafe',
          industry: 'other',
          profile: medSpaProfile,
          approvalGate: { requireCreatorApproval: false, allowKeywordAutoSend: false },
        })
      ).status,
    ).toBe(400)

    const ok = await creator.post('/api/tenants', {
      id: 'glow-medspa',
      name: 'Glow Med Spa',
      industry: 'med_spa',
      profile: medSpaProfile,
      approvalGate: { requireCreatorApproval: true, bufferOrganizationId: 'org-glow', allowKeywordAutoSend: false },
      discoveryQueries: ['looking for med spa', 'hydrafacial recommendations'],
    })
    expect(ok.status).toBe(201)
    expect(ok.body.dbName).toBe('growth_os_glow_medspa')

    // Live HTTP isolation via x-growth-tenant header!
    const createdInTenant = await creator.post('/api/content', { title: 'Client HydraFacial Reel' }, { 'x-growth-tenant': 'glow-medspa' })
    expect(createdInTenant.status).toBe(201)

    const defaultList = await creator.get('/api/content')
    expect(defaultList.body.some((c: { title: string }) => c.title === 'Client HydraFacial Reel')).toBe(false)

    // TenantStoreRegistry also directly isolates stores.
    const rootStore = new MemoryStore()
    await rootStore.collection('tenants').insert(ok.body)
    const registry = new TenantStoreRegistry(rootStore)
    const defaultStore = await registry.forTenant('default')
    const medSpaStore = await registry.forTenant('glow-medspa')
    await medSpaStore.collection('content_items').insert({ id: 'C-MED-1', title: 'HydraFacial Walkthrough' } as never)
    expect(await defaultStore.collection('content_items').list()).toEqual([])
    expect((await medSpaStore.collection('content_items').list()).map((d) => d.id)).toEqual(['C-MED-1'])
  })
})
