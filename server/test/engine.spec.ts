import type { INestApplication } from '@nestjs/common'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { as, basic, bearer, makeApp } from './helpers'
import { discoveryDrafts } from '../src/worker/threads-connector'
import { communityItems } from '../src/worker/buffer-connector'
import { paidCheckout, pullCheckouts } from '../src/worker/stripe-reader'
import { integrationStatus } from '../src/state/state.module'
import { loadConfig } from '../src/config'

let app: INestApplication
it('isolates a configured client database and reports connector configuration without credentials', () => {
  const env = { GROWTH_OS_USER: 'test', GROWTH_OS_PASS: 'x'.repeat(24) }
  expect(loadConfig(env).mongoDb).toBe('growth_os')
  expect(loadConfig({ ...env, GROWTH_OS_CLIENT_ID: 'client_a' }).mongoDb).toBe('growth_os_client_a')
  expect(() => loadConfig({ ...env, GROWTH_OS_CLIENT_ID: '../shared' })).toThrow()
  expect(integrationStatus(env)).toEqual({ community: 'Off', discovery: 'Off' })
  const enabled = { ...env, THREADS_DISCOVERY: '1', BUFFER_COMMUNITY_CHANNELS: 'channel' }
  expect(integrationStatus(enabled, () => false)).toEqual({ community: 'Waiting on host setup', discovery: 'Waiting on host setup' })
  expect(integrationStatus({ ...enabled, GROWTH_OS_CREATOR_KEY: 'test', BUFFER_API_KEY: 'test' }, () => true)).toEqual({ community: 'On', discovery: 'On' })
})
it('requires an explicit format before approval and locks the published tag', async () => {
  const owner = as(app, basic)
  const id = (await owner.post('/api/content', { title: 'A question?' })).body.id
  const path = `/api/content/${id}`
  expect((await owner.post(`/api/content-items/${id}/decision`, { decision: 'approve' })).status).toBe(400)
  expect((await owner.patch(path, { approval: 'approved' })).status).toBe(400)
  expect((await owner.patch(path, { approval: 'approved', status: 'published', url: 'https://example.org/1', hookKind: 'other' })).status).toBe(200)
  expect((await owner.patch(path, { hookKind: 'curiosity' })).status).toBe(400)
})

it('rejects links even when a discovery draft is edited after intake', async () => {
  const owner = as(app, basic)
  const post = await owner.post('/api/engagement-queue', { platform: 'threads', channel: 'comment', draftReply: 'How did it go?' })
  expect((await owner.patch(`/api/engagement-queue/${post.body.id}`, { draftReply: 'Try example.org/guide' })).status).toBe(400)
  const delayed = await owner.post('/api/engagement-queue', { platform: 'threads', channel: 'comment', reviewAfter: new Date().toISOString(), draftReply: 'Where did you get stuck?' })
  expect((await owner.patch(`/api/engagement-queue/${delayed.body.id}`, { channel: 'dm', draftReply: 'https://example.org/guide' })).status).toBe(400)
})
beforeAll(async () => { app = await makeApp() })
afterAll(() => app.close())
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('reads Stripe pages without customer data or payment writes, importing each new session once', async () => {
  vi.stubEnv('STRIPE_READ_KEY', 'test-reader')
  vi.stubEnv('GROWTH_OS_CREATOR_KEY', 'test-workspace')
  vi.stubEnv('GROWTH_OS_API', 'http://127.0.0.1:9')
  const saved: object[] = []
  const read: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const auth = new Headers(init?.headers).get('authorization')
    if (url.hostname === 'api.stripe.com') {
      expect(auth).toBe('Bearer test-reader')
      expect(init?.method).toBe('GET')
      const last = url.searchParams.get('starting_after') === 'cs_live_1'
      return Response.json({ has_more: !last, data: [{ id: last ? 'cs_live_2' : 'cs_live_1', livemode: true, status: 'complete', payment_status: 'paid',
        customer_details: { email: 'never@example.org' }, discounts: [{ promotion_code: { code: 'CLIP' } }] }] })
    }
    expect(auth).toBe('Bearer test-workspace')
    if (url.pathname === '/api/content') return Response.json([{ couponCode: 'CLIP' }])
    expect(url.pathname).toBe('/api/leads')
    if (init?.method === 'POST') saved.push(JSON.parse(String(init.body)))
    return Response.json([{ checkoutId: 'cs_live_1' }, ...saved])
  }
  expect(await pullCheckouts(read)).toEqual({ added: 1 })
  expect(await pullCheckouts(read)).toEqual({ added: 0 })
  expect(saved).toEqual([{ checkoutId: 'cs_live_2', couponCode: 'CLIP' }])
})

it('skips stale, own and known targets, then stages contextual drafts in pairs', () => {
  const now = Date.now()
  const posts = ['me', 'known', 'first', 'first', 'second', 'third', 'stale'].map((username, i) => ({
    id: String(i), username, text: 'I need a job', permalink: `https://example.org/post/${i}`,
    timestamp: new Date(i === 6 ? now - 90000000 : now).toISOString(),
  }))
  const drafts = discoveryDrafts(posts, [{ platform: 'threads', author: 'Someone @KNOWN' }], 'me', now)
  expect(drafts.map(d => d.author)).toEqual(['@first', '@second', '@third'])
  expect(drafts[0].draftReply).toContain('interviews')
  for (const draft of drafts) expect(draft.draftReply).not.toMatch(/https?:|www\.|guide|resource/i)
  expect(Date.parse(drafts[2].reviewAfter)).toBe(now + 1800000)
})

it('maps a Community comment to its parent post and does not duplicate a native read', () => {
  const comment = { id: '1', channelId: 'a', postId: 'p', author: { username: 'guest' }, text: 'Job', publicUrl: 'https://example.org/reply' }
  const channels = [{ id: 'a', name: 'brand', service: 'instagram' }]
  const links = new Map([['p', 'https://example.org/post/1']])
  const items = communityItems([comment, { ...comment, id: '2', isOwnEngagement: true }], channels, links, [])
  expect(items).toMatchObject([{ platform: 'instagram', account: 'brand', channel: 'comment', sourcePost: 'https://example.org/post/1' }])
  expect(communityItems([comment], channels, links, items)).toHaveLength(0)
})

it('only credits paid live checkout sessions carrying an assigned promotion', () => {
  const session = { id: 'cs_live_1', payment_status: 'paid', livemode: true, status: 'complete', discounts: [{ promotion_code: { code: 'clip50' } }] }
  expect(paidCheckout(session, ['CLIP50'])).toMatchObject({ checkoutId: session.id, couponCode: 'CLIP50' })
  for (const bad of [{ livemode: false }, { payment_status: 'unpaid' }, { discounts: [] }])
    expect(paidCheckout({ ...session, ...bad }, ['CLIP50'])).toBeUndefined()
  expect(paidCheckout(session, ['OTHER'])).toBeUndefined()
})

it('limits campaign receipts to a creator-sourced comment, the exact scoped DM and external proof', async () => {
  const owner = as(app, basic)
  const agent = as(app, bearer('creative'))
  const url = 'https://example.org/guide'
  const sourcePost = 'https://example.org/post/42'
  const resource = await owner.post('/api/resources', { name: 'Guide', url })
  const rule = { keyword: 'JOB', active: true, deliveryMethod: 'DM', resourceId: resource.body.id, replyTemplate: `Hi {name}, ${url}`, postUrls: [sourcePost] }
  const campaign = await owner.post('/api/keywords', rule)
  expect(campaign.body.autoSend).toBe(false)
  const path = `/api/keywords/${campaign.body.id}`
  expect((await agent.patch(path, { autoSend: true })).status).toBe(403)
  expect((await owner.patch(path, { autoSend: true, postUrls: [] })).status).toBe(400)
  expect((await owner.patch(path, { autoSend: true, replyTemplate: `${url}.evil` })).status).toBe(400)
  expect((await owner.patch(path, { autoSend: true })).status).toBe(200)
  const input = { platform: 'threads', channel: 'comment', author: '@alex', sourcePost, comment: 'Job please!' }
  const queue = '/api/engagement-queue'
  for (const changes of [{ sourcePost: `${sourcePost}0` }, { comment: 'jobless' }, { channel: 'dm', keyword: 'JOB', author: '@unexpected' }, { category: 'sensitive' }]) {
    const bad = await owner.post(queue, { ...input, ...changes })
    expect(bad.body.campaignId).toBeUndefined()
  }
  const forged = await agent.post(queue, { ...input, author: '@other' })
  expect(forged.body.campaignId).toBeUndefined()
  const item = await owner.post(queue, input)
  for (const author of ['ALEX', '@a.lex', 'a_LEX']) expect((await owner.post(queue, { ...input, author })).body.campaignId).toBeUndefined()
  expect(item.body).toMatchObject({ campaignId: campaign.body.id, channel: 'dm', status: 'drafted', draftReply: `Hi alex, ${url}` })
  const receipt = { status: 'sent_by_agent', deliveryProof: 'external-thread-42' }
  const target = `${queue}/${item.body.id}`
  for (const change of [{ channel: 'comment' }, { sourcePost: `${sourcePost}0` }, { draftReply: 'wrong' }, { author: 'other' }, { deliveryProof: '' }])
    expect((await agent.patch(target, { ...receipt, ...change })).status).toBeGreaterThanOrEqual(400)
  await owner.patch(path, { autoSend: false })
  expect((await agent.patch(target, receipt)).status).toBe(403)
  await owner.patch(path, { autoSend: true })
  const sent = await agent.patch(target, receipt)
  expect(sent.body).toMatchObject({ ...receipt, sourcePost, _meta: { updatedBy: 'creative-agent', updatedAt: expect.any(String) } })
  expect((await agent.patch(target, { note: 'rewrite' })).status).toBe(403)
  expect((await owner.post(queue, { ...input, author: 'Alex @ALEX' })).body.campaignId).toBeUndefined()
  expect((await owner.patch(path, { replyTemplate: `New text ${url}` })).body.autoSend).toBe(false)
})

it('keeps agent edits from changing approved recipients or scheduling new versions', async () => {
  const owner = as(app, basic)
  const agent = as(app, bearer('creative'))
  const e = await owner.post('/api/engagement-queue', { status: 'approved', draftReply: 'Yes', author: 'guest' })
  expect((await agent.patch(`/api/engagement-queue/${e.body.id}`, { author: 'other' })).status).toBe(403)
  const targets = [{ platform: 'threads', scheduledAt: new Date(Date.now() + 3600000).toISOString() }]
  expect((await agent.post('/api/content', { targets })).status).toBe(403)
  const batch = await owner.post('/api/engagement-queue', { author: 'later', reviewAfter: targets[0].scheduledAt, draftReply: 'Thanks!' })
  expect((await agent.patch(`/api/engagement-queue/${batch.body.id}`, { reviewAfter: new Date().toISOString() })).status).toBe(403)
  expect((await owner.patch(`/api/engagement-queue/${batch.body.id}`, { status: 'approved' })).status).toBe(400)
})

it('keeps one lead per paid checkout, bound to a single video and creator-owned code', async () => {
  const creator = as(app, basic)
  const analyst = as(app, bearer('analyst'))
  const couponCode = 'CLIP50'
  const video = await creator.post('/api/content', { title: 'Test', couponCode })
  expect(video.status).toBe(201)
  expect((await creator.post('/api/content', { couponCode })).status).toBe(409)
  expect((await analyst.patch(`/api/content/${video.body.id}`, { couponCode: 'OTHER' })).status).toBe(403)
  const redemption = { couponCode, checkoutId: 'cs_live_example', handle: 'contact' }
  expect((await analyst.post('/api/leads', redemption)).status).toBe(403)
  expect((await creator.post('/api/leads', { ...redemption, couponCode: 'MISSING' })).status).toBe(400)
  expect((await creator.post('/api/leads', { ...redemption, contentItemId: 'C-999' })).status).toBe(400)
  vi.stubEnv('STRIPE_READ_KEY', '')
  expect((await creator.post('/api/leads', redemption)).status).toBe(503)
  vi.stubEnv('STRIPE_READ_KEY', 'test-reader')
  const session = { id: redemption.checkoutId, livemode: true, status: 'complete', payment_status: 'paid', discounts: [{ promotion_code: { code: couponCode } }] }
  for (const bad of [{ id: 'cs_live_other' }, { payment_status: 'unpaid' }, { livemode: false }, { discounts: [] }]) {
    vi.stubGlobal('fetch', async () => Response.json({ ...session, ...bad }))
    expect((await creator.post('/api/leads', redemption)).status).toBe(400)
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toContain('/checkout/sessions/cs_live_example?')
    expect(init.method).toBe('GET')
    return Response.json(session)
  })
  const lead = await creator.post('/api/leads', redemption)
  expect(lead.body).toMatchObject({ ...redemption, contentItemId: video.body.id, status: 'new' })
  expect((await creator.post('/api/leads', redemption)).status).toBe(409)
  expect((await analyst.patch(`/api/leads/${lead.body.id}`, { checkoutId: 'cs_live_other' })).status).toBe(403)
  expect((await creator.delete(`/api/content/${video.body.id}`)).status).toBe(400)
})

it('requests the 7 day read only once', async () => {
  const video = await as(app, basic).post('/api/content', { hookKind: 'other', approval: 'approved', status: 'published', url: 'https://example.org/v', publishedAt: new Date(Date.now() - 169 * 3600000).toISOString() })
  const run = () => as(app, bearer('worker')).post('/api/dispatch/measure-requests', {})
  expect((await run()).body.sent).toContain(`H-MEASURE-${video.body.id}-168h`)
  expect((await run()).body.sent).toEqual([])
})
