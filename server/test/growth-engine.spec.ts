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

    // Ground drafts using workspace resources/campaigns; stays drafted (never auto-approved).
    const g1 = await creative.post(`/api/discovery-targets/${fresh1.body.id}/ground`, {})
    expect(g1.status).toBe(201)
    expect(g1.body.status).toBe('drafted')
    expect(g1.body.draftText).toContain('jordan_builds')
    expect(g1.body.groundedNotes).toContain('Grounded')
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

  it('tracks per-video coupons, Stripe redemptions, and automatically creates follow-up leads', async () => {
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

    // Stripe webhook intake with HMAC verification enabled.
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
      expect(ok.body.lead).toMatchObject({
        handle: '@mayaclinic',
        type: 'client_inquiry',
        attributedRevenue: 250,
        revenueEvidence: 'Stripe session cs_live_1001',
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

  it('closes the content pipeline: 7-day measurement, hook analytics query, weekly summary, and next-brief generation', async () => {
    const creator = as(app, basic)
    const worker = as(app, bearer('worker'))

    const oldDate = new Date(Date.now() - 8 * 86_400_000).toISOString()
    const { body: p1 } = await creator.post('/api/content', {
      title: 'Demo hook winner',
      platform: 'tiktok',
      pillar: 'build',
      selectedHook: 'outcome',
      hookOutcome: 'Watch this agent clear 40 replies in 2 minutes',
      metrics: { views: 8500, shares: 120, comments: 45, saves: 90, source: 'TikTok Studio' },
    })
    await creator.patch(`/api/content/${p1.id}`, { approval: 'approved', status: 'published', url: 'https://example.com/v/1', publishedAt: oldDate })

    const { body: p2 } = await creator.post('/api/content', {
      title: 'Curiosity hook test',
      platform: 'tiktok',
      pillar: 'build',
      selectedHook: 'curiosity',
      hookCuriosity: 'Why most solo builders stall at 300 views',
      metrics: { views: 1200, shares: 8, comments: 4, saves: 6, source: 'TikTok Studio' },
    })
    await creator.patch(`/api/content/${p2.id}`, { approval: 'approved', status: 'published', url: 'https://example.com/v/2', publishedAt: oldDate })

    // Measure requests include 24h, 72h, AND 7d!
    const measured = await worker.post('/api/dispatch/measure-requests', {})
    expect(measured.status).toBe(201)
    expect(measured.body.sent).toContain(`H-MEASURE-${p1.id}-7d`)

    // Hook analytics query identifies outcome as the winning hook format on TikTok, never sums X/Threads (which stay UNKNOWN).
    const hooks = await creator.get('/api/analytics/hooks')
    expect(hooks.status).toBe(200)
    expect(hooks.body.platforms.tiktok.winningHookKind).toBe('outcome')
    expect(hooks.body.platforms.tiktok.topHooks[0].contentItemId).toBe(p1.id)
    expect(hooks.body.platforms.x.winningHookKind).toBe('UNKNOWN')
    expect(hooks.body.platforms.x.avgHookScore).toBe('UNKNOWN')

    // Weekly summary reports what grew, what flopped, what to make next per platform.
    const weekly = await creator.get('/api/analytics/weekly-summary')
    expect(weekly.status).toBe(200)
    expect(weekly.body.platforms.tiktok.whatGrew.topPost.id).toBe(p1.id)
    expect(weekly.body.platforms.tiktok.whatFlopped.id).toBe(p2.id)

    // Generate next brief directly from winner; always stays draft & pending approval.
    const next = await creator.post(`/api/content-items/${p1.id}/next-brief`, {})
    expect(next.status).toBe(201)
    expect(next.body.sourceItemId).toBe(p1.id)
    expect(next.body.selectedHook).toBe('outcome')
    expect(next.body.status).toBe('draft')
    expect(next.body.approval).toBe('pending')
  })

  it('supports multi-tenant client workspaces via configuration with isolated stores and enforced approval gates', async () => {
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

    // TenantStoreRegistry isolates tenant data completely.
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
