import type { INestApplication } from '@nestjs/common'
import { campaignDm, hookWinner, nextBrief, nextSlot, ungrounded, type ContentItem, type Grounding, type PublishTarget } from '@growth-os/contracts'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/bootstrap'
import { loadConfig } from '../src/config'
import { MemoryStore } from '../src/db/memory.store'
import { inbox, inboxItems, readChanges, sync, type InboxItem } from '../src/worker/buffer-connector'
import { pull as stripePull, redemptionFrom, type Session } from '../src/worker/stripe-connector'
import { discover, targets, writeToken } from '../src/worker/threads-connector'
import { as, basic, bearer, contentItem, CREATOR, makeApp, testConfig, TOKENS } from './helpers'

const HOUR = 3_600_000
const POST = 'https://example.com/@me/post/1'
const day = (app: INestApplication) => as(app, basic)
const creative = (app: INestApplication) => as(app, bearer('creative'))

/** A campaign that is ready for auto-send, still switched off. */
async function campaign(app: INestApplication, over: object = {}) {
  const res = await day(app).post('/api/resources', { name: 'Agent guide', url: 'https://example.com/guide' })
  const k = await day(app).post('/api/keywords', { keyword: 'AGENT', approvedResource: 'Agent guide', deliveryMethod: 'DM', cta: 'Comment AGENT', replyTemplate: 'Hey {name}, here is the guide: {link}', active: true, resourceId: res.body.id, postUrls: [POST], ...over })
  expect(k.status).toBe(201)
  return { id: k.body.id as string, resourceId: res.body.id as string, dm: campaignDm(k.body, res.body) }
}
const comment = async (app: INestApplication, over: object = {}) => (await creative(app).post('/api/engagement-queue', { platform: 'threads', author: '@fan', comment: 'AGENT please', sourcePost: POST, ...over })).body.id as string
const switchOn = (app: INestApplication, c: { id: string; dm: string }, auth = basic) => as(app, auth).post(`/api/keywords/${c.id}/auto-delivery`, { on: true, text: c.dm })
const permit = (app: INestApplication, engagementId: string) => creative(app).post('/api/campaign-deliveries/permits', { engagementId })

describe('auto-send guard', () => {
  let app: INestApplication
  beforeEach(async () => {
    app = await makeApp()
    await day(app).put('/api/settings', { campaignStart: '2026-01-01', tiktokGoal: 1000, weeklyTikTokTarget: 5, planChecks: {}, replyGapMinutes: 5 })
  })
  afterEach(() => app.close())

  it('is off by default and refuses every permit until the creator switches it on', async () => {
    const c = await campaign(app)
    expect((await day(app).get('/api/keywords')).body[0].autoSend).toBe(false)
    const r = await permit(app, await comment(app))
    expect(r.status).toBe(403)
    expect(r.body.message).toMatch(/Auto-send is off/)
    expect((await day(app).get('/api/campaign-deliveries')).body).toEqual([])
    expect(c.dm).toBe('Hey {name}, here is the guide: https://example.com/guide')
  })

  it('only the creator signed in can switch it on: not an agent, the scheduler, or the creator\'s own script key', async () => {
    const c = await campaign(app)
    for (const role of ['analyst', 'creative', 'worker', 'creator'] as const) expect((await switchOn(app, c, bearer(role))).status, role).toBe(403)
    // No back door through the normal campaign routes or a backup.
    expect((await day(app).patch(`/api/keywords/${c.id}`, { autoSend: true })).status).toBe(400)
    expect((await day(app).post('/api/keywords', { keyword: 'JOB', autoSend: true })).status).toBe(400)
    await day(app).post('/api/migrations/import', { keywords: [{ id: 'K-900', keyword: 'JOB', autoSend: true, autoSendText: 'x', autoSendAt: 'now' }] })
    expect((await day(app).get('/api/keywords')).body.every((k: { autoSend: boolean }) => !k.autoSend)).toBe(true)
    expect((await switchOn(app, c)).body).toMatchObject({ autoSend: true, autoSendText: c.dm })
    // Anyone holding the creator's key may still switch it off.
    expect((await as(app, bearer('creator')).post(`/api/keywords/${c.id}/auto-delivery`, { on: false })).body.autoSend).toBe(false)
  })

  it('needs the exact DM the creator read, a resource, the posts, DM delivery and an active campaign', async () => {
    const c = await campaign(app)
    expect((await switchOn(app, { ...c, dm: 'Something else' })).status).toBe(400)
    expect((await day(app).post(`/api/keywords/${c.id}/auto-delivery`, { on: true })).status).toBe(400)
    for (const over of [{ postUrls: [] }, { active: false }, { deliveryMethod: 'comment' }, { replyTemplate: '' }, { resourceId: '' }]) {
      const b = await campaign(app, over)
      expect((await switchOn(app, b)).status, JSON.stringify(over)).toBe(400)
    }
  })

  it('permits exactly that DM on that campaign\'s posts, once per person, and logs who, when and which post', async () => {
    const c = await campaign(app)
    await switchOn(app, c)
    const id = await comment(app)
    const p = await permit(app, id)
    expect(p.status).toBe(201)
    expect(p.body).toMatchObject({ campaignId: c.id, recipient: '@fan', postUrl: POST, text: 'Hey fan, here is the guide: https://example.com/guide', status: 'issued', issuedTo: 'creative-agent' })
    const result = (body: object) => creative(app).post(`/api/campaign-deliveries/${p.body.id}/result`, body)
    expect((await result({ result: 'delivered', text: `${p.body.text} P.S. buy now` })).status).toBe(400)
    expect((await result({ result: 'delivered', text: p.body.text })).status).toBe(201)
    expect((await result({ result: 'delivered', text: p.body.text })).status).toBe(409)
    const e = (await day(app).get('/api/engagement-queue')).body.find((x: { id: string }) => x.id === id)
    expect(e).toMatchObject({ status: 'sent_by_agent', channel: 'dm', draftReply: p.body.text, note: expect.stringContaining(p.body.id) })
    const [log] = (await day(app).get('/api/campaign-deliveries')).body
    expect(log).toMatchObject({ recipient: '@fan', postUrl: POST, status: 'delivered', issuedAt: expect.stringMatching(/^\d{4}-/), resultAt: expect.stringMatching(/^\d{4}-/) })
    // The same person under another spelling gets nothing more.
    const again = await permit(app, await comment(app, { author: 'Fan Name @fan' }))
    expect([403, 409]).toContain(again.status)
  })

  it('refuses the wrong post, a missing keyword, sensitive items and people already answered', async () => {
    const c = await campaign(app)
    await switchOn(app, c)
    const why = async (over: object) => {
      const r = await permit(app, await comment(app, over))
      expect(r.status, JSON.stringify(over)).toBe(403)
      return r.body.message as string
    }
    expect(await why({ author: '@a', sourcePost: 'https://example.com/@me/post/2' })).toMatch(/not one of/)
    expect(await why({ author: '@b', comment: 'nice video', keyword: 'AGENT' })).toMatch(/No active campaign/)
    expect(await why({ author: '@c', category: 'sensitive' })).toMatch(/Sensitive/)
    expect(await why({ author: '' })).toMatch(/Nobody/)
    await comment(app, { author: '@d', comment: 'hello', status: 'dismissed' })
    expect(await why({ author: '@d' })).toMatch(/Already in contact/)
    for (const role of ['analyst', 'worker', 'creator'] as const) expect((await as(app, bearer(role)).post('/api/campaign-deliveries/permits', { engagementId: 'E-001' })).status).toBe(403)
  })

  it('any change to the campaign or its resource stops it until the creator switches it on again', async () => {
    const c = await campaign(app)
    await switchOn(app, c)
    await day(app).patch(`/api/resources/${c.resourceId}`, { url: 'https://example.com/other' })
    expect((await permit(app, await comment(app))).body.message).toMatch(/changed since/)
    await day(app).patch(`/api/resources/${c.resourceId}`, { url: 'https://example.com/guide' })
    await day(app).patch(`/api/keywords/${c.id}`, { replyTemplate: 'New words {link}' })
    expect((await day(app).get('/api/keywords')).body[0]).toMatchObject({ autoSend: false, autoSendText: '' })
  })

  it('staggers: the next permit waits its turn, and two at once never share a slot', async () => {
    const c = await campaign(app)
    await switchOn(app, c)
    const [a, b] = [await comment(app, { author: '@one' }), await comment(app, { author: '@two' })]
    const rs = await Promise.all([permit(app, a), permit(app, b)])
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409])
    expect(rs.find((r) => r.status === 409)!.body.message).toMatch(/stagger queue/)
  })

  it('an undelivered DM comes back to the creator and is never retried', async () => {
    const c = await campaign(app)
    await switchOn(app, c)
    const id = await comment(app)
    const p = await permit(app, id)
    await creative(app).post(`/api/campaign-deliveries/${p.body.id}/result`, { result: 'not_delivered', text: p.body.text, note: 'DMs closed' })
    expect((await day(app).get('/api/engagement-queue')).body[0]).toMatchObject({ status: 'escalated', note: expect.stringContaining('DMs closed') })
    expect((await permit(app, id)).status).toBe(403)
  })
})

describe('reply engine', () => {
  let app: INestApplication
  beforeAll(async () => {
    app = await makeApp()
  })
  afterAll(() => app.close())

  it('gives approved replies stagger slots and refuses a reply marked sent before its slot', async () => {
    const ids = await Promise.all(['@s1', '@s2', '@s3'].map((author) => comment(app, { author, comment: 'How?', draftReply: `Like this, ${author}` })))
    const approved = await Promise.all(ids.map((id) => day(app).patch(`/api/engagement-queue/${id}`, { status: 'approved', sendAfter: '2020-01-01T00:00:00Z' })))
    const slots = approved.map((r) => Date.parse(r.body.sendAfter)).sort((a, b) => a - b)
    expect(slots[1] - slots[0]).toBeGreaterThanOrEqual(12 * 60_000)
    expect(slots[2] - slots[1]).toBeGreaterThanOrEqual(12 * 60_000)
    const last = approved.find((r) => Date.parse(r.body.sendAfter) === slots[2])!.body
    await day(app).post('/api/handoffs', { contentItemId: 'AUDIT-2026-01-01', from: 'creator', to: 'creative', type: 'question', body: `Send: ${last.draftReply}`, refs: [{ collection: 'engagement_queue', id: last.id }] })
    expect((await creative(app).patch(`/api/engagement-queue/${last.id}`, { status: 'sent_by_agent' })).status).toBe(409)
  })

  it('caps replies in any 24 hours', () => {
    const now = Date.parse('2026-01-02T12:00:00Z')
    const taken = Array.from({ length: 3 }, (_, i) => new Date(now - (3 - i) * HOUR).toISOString())
    expect(nextSlot(taken, now, { replyDailyCap: 3, replyGapMinutes: 10 })).toBe('2026-01-03T09:00:00.000Z')
    expect(nextSlot(taken, now, { replyDailyCap: 4, replyGapMinutes: 10 })).toBe('2026-01-02T12:00:00.000Z')
  })

  it('refuses outreach to anyone who was ever in the queue, under any spelling', async () => {
    const out = (author: string) => creative(app).post('/api/engagement-queue', { kind: 'outreach', platform: 'threads', author, comment: 'I applied to 100 jobs', searchTerm: 'applied to 100 jobs' })
    expect((await out('@newperson')).status).toBe(201)
    expect((await out('New Person @newperson')).status).toBe(409)
    expect((await out('S1 @s1')).status).toBe(409)
  })

  it('grounds a draft in history, campaign, resource and verified facts only, and flags what nothing backs up', async () => {
    const c = await campaign(app)
    await day(app).patch('/api/brief', { fields: [{ key: 'offers', value: 'Audit at 50% off', verified: true }, { key: 'approvedClaims', value: 'Used by 900 teams', verified: false }] })
    await comment(app, { author: '@again', comment: 'First question', draftReply: 'First answer', status: 'dismissed' })
    const id = await comment(app, { author: '@again' })
    const g = (await creative(app).get(`/api/engagement-queue/${id}/grounding`)).body as Grounding
    expect(g).toMatchObject({ campaign: { id: c.id }, resource: { url: 'https://example.com/guide' }, facts: [{ key: 'offers', value: 'Audit at 50% off' }], boundaries: 'UNKNOWN' })
    expect(g.history.map((h) => h.comment)).toEqual(['First question'])
    expect(ungrounded('Get 50% off: https://example.com/guide', g)).toEqual([])
    expect(ungrounded('Used by 900 teams, see https://evil.example/x', g)).toEqual(['Link not in your resources: https://evil.example/x', 'Number with no source: 900'])
  })

  it('discovery asks once a day, and only with search terms', async () => {
    const ask = () => as(app, bearer('worker')).post('/api/dispatch/target-discovery', {})
    expect((await ask()).body).toMatchObject({ created: false, handoff: null })
    await day(app).put('/api/settings', { campaignStart: '2026-01-01', tiktokGoal: 1000, weeklyTikTokTarget: 5, planChecks: {}, searchTerms: ['applied to 100 jobs'] })
    expect((await ask()).body).toMatchObject({ created: true, handoff: { to: 'creative', body: expect.stringContaining('"applied to 100 jobs"') } })
    expect((await ask()).body.created).toBe(false)
    expect((await as(app, bearer('creative')).post('/api/dispatch/target-discovery', {})).status).toBe(403)
  })
})

describe('coupons and leads', () => {
  let app: INestApplication
  beforeAll(async () => {
    app = await makeApp()
  })
  afterAll(() => app.close())

  it('ties one code to one video, and turns a redemption into a lead exactly once', async () => {
    const video = await contentItem(app, 'Episode 1')
    expect((await creative(app).post('/api/coupons', { code: 'X50', contentItemId: video })).status).toBe(403)
    expect((await day(app).post('/api/coupons', { code: 'ep1-50', contentItemId: 'C-404' })).status).toBe(400)
    const c = await day(app).post('/api/coupons', { code: 'ep1-50', contentItemId: video, offer: 'Audit', percentOff: 50 })
    expect(c.body).toMatchObject({ code: 'EP1-50', percentOff: 50 })
    expect((await day(app).post('/api/coupons', { code: 'EP1-50', contentItemId: video })).status).toBe(409)
    const body = { code: 'ep1-50', customer: 'buyer@example.com', amount: 250, currency: 'usd', source: 'Stripe checkout', externalId: 'cs_1' }
    const r = await as(app, bearer('creator')).post('/api/redemptions', body)
    expect(r.body).toMatchObject({ contentItemId: video, amount: 250, currency: 'USD', leadId: expect.stringMatching(/^L-/) })
    expect((await day(app).post('/api/redemptions', body)).body.id).toBe(r.body.id)
    expect((await day(app).get('/api/leads')).body).toEqual([expect.objectContaining({ id: r.body.leadId, handle: 'buyer@example.com', status: 'new', attributedRevenue: 250, source: `Coupon EP1-50 · ${video}` })])
    expect((await day(app).post('/api/redemptions', { code: 'NOPE', source: 'x' })).status).toBe(400)
    // By hand, without an amount: UNKNOWN, and no revenue claimed.
    const manual = await day(app).post('/api/redemptions', { code: 'EP1-50', source: 'Told me on a call' })
    expect(manual.body.amount).toBe('UNKNOWN')
    expect((await day(app).get('/api/leads')).body.find((l: { id: string }) => l.id === manual.body.leadId)).not.toHaveProperty('attributedRevenue')
  })

  it('reads Stripe amounts by currency and never guesses one', () => {
    const s = (over: Partial<Session>): Session => ({ id: 'cs', created: 1_700_000_000, amount_total: 5000, currency: 'usd', payment_status: 'paid', discounts: [{ promotion_code: { code: 'ep1' } }], ...over })
    expect(redemptionFrom(s({}))).toMatchObject({ code: 'EP1', amount: 50, currency: 'USD' })
    expect(redemptionFrom(s({ currency: 'jpy' }))!.amount).toBe(5000)
    expect(redemptionFrom(s({ amount_total: null }))!.amount).toBe('UNKNOWN')
    expect(redemptionFrom(s({ discounts: [] }))).toBeNull()
  })

  it('records only paid checkouts that used one of the codes, and a re-run adds nothing', async () => {
    Object.assign(process.env, { STRIPE_RESTRICTED_KEY: 'rk', GROWTH_OS_CREATOR_KEY: 'k', GROWTH_OS_API: 'http://127.0.0.1:9' })
    const redemptions: { externalId: string; leadId: string }[] = []
    const session = (id: string, code: string | null, payment_status = 'paid') => ({ id, created: 1, amount_total: 100, currency: 'usd', payment_status, livemode: id !== 'test', discounts: code ? [{ promotion_code: { code } }] : [] })
    const f = async (url: string, init: { method?: string; body?: string } = {}) => {
      const body = url.startsWith('https://api.stripe.com') ? { data: [session('a', 'EP1'), session('b', 'OTHER'), session('c', null), session('d', 'EP1', 'unpaid'), session('test', 'EP1')], has_more: false } : url.endsWith('/api/coupons') ? [{ code: 'EP1' }] : redemptions
      if (init.method === 'POST') redemptions.push({ ...JSON.parse(init.body!), leadId: 'L-1' })
      return { ok: true, status: 200, text: async () => JSON.stringify(body) }
    }
    expect(await stripePull(f)).toEqual({ checked: 3, recorded: 1, otherCodes: 1, problems: [] })
    expect((await stripePull(f)).recorded).toBe(0)
    for (const k of ['STRIPE_RESTRICTED_KEY', 'GROWTH_OS_CREATOR_KEY', 'GROWTH_OS_API']) delete process.env[k]
  })
})

describe('checkpoints and hooks', () => {
  const at = '2026-11-10T12:00:00.000Z'
  const t = (over: Partial<PublishTarget> = {}): PublishTarget => ({ platform: 'threads', caption: 'x', scheduledAt: at, status: 'sent', bufferPostId: 'bp', liveUrl: 'https://example.com/p', error: '', ...over })
  const read = (hours: number, target = t(), views = 100) => {
    const ms = Date.parse(at) + hours * HOUR
    return readChanges(target, { id: 'bp', status: 'sent', metrics: [{ type: 'views', name: 'Views', value: views, unit: 'count' }], metricsUpdatedAt: new Date(ms).toISOString() }, ms)!
  }

  it('freezes 24h, 72h and 7 day numbers, keeps the first read, and leaves a missed one absent', () => {
    const h24 = read(25)
    expect(h24.checkpoints).toEqual({ h24: { measuredAt: '2026-11-11T13:00:00.000Z', ageHours: 25, values: [expect.objectContaining({ value: 100 })] } })
    expect(read(37, t({ checkpoints: h24.checkpoints }), 999)).not.toHaveProperty('checkpoints')
    expect(Object.keys(read(80, t({ checkpoints: h24.checkpoints })).checkpoints!)).toEqual(['h24', 'h72'])
    expect(read(55)).not.toHaveProperty('checkpoints')
    expect(Object.keys(read(170).checkpoints!)).toEqual(['d7'])
    // A day late is a missed checkpoint: a post read at 96 hours is not compared with one read at 72.
    for (const late of [48, 96, 192]) expect(read(late)).not.toHaveProperty('checkpoints')
  })

  it("counts a post's age from when Buffer sent it, not from when it was meant to go out", () => {
    const sentAt = '2026-11-10T18:00:00.000Z'
    const report = (hours: number, target = t()) => {
      const ms = Date.parse(at) + hours * HOUR
      return readChanges(target, { id: 'bp', status: 'sent', sentAt, metrics: [{ type: 'views', name: 'Views', value: 100, unit: 'count' }], metricsUpdatedAt: new Date(ms).toISOString() }, ms)!
    }
    expect(report(25)).toEqual({ sentAt })
    expect(report(31)).toMatchObject({ sentAt, checkpoints: { h24: { ageHours: 25 } } })
    expect(report(31, t({ sentAt }))).not.toHaveProperty('sentAt')
  })

  it("never keeps Buffer's 0 as a number: Buffer sends 0 for a metric the platform left out", () => {
    const ms = Date.parse(at) + 25 * HOUR
    const values = (views: number) => [{ type: 'views', name: 'Views', value: views, unit: 'count' as const }, { type: 'reach', name: 'Reach', value: 0, unit: 'count' as const }]
    const got = (views: number) => readChanges(t(), { id: 'bp', status: 'sent', metrics: values(views), metricsUpdatedAt: new Date(ms).toISOString() }, ms)!
    expect(got(300).checkpoints!.h24!.values).toEqual([expect.objectContaining({ type: 'views', value: 300 })])
    expect(got(0)).not.toHaveProperty('checkpoints')
    expect(got(0).metrics!.values).toEqual([])
  })

  const post = (id: string, leadHook: ContentItem['leadHook'], views: number) => ({ id, title: id, status: 'published', format: 'Demo', pillar: 'build', audience: '', objective: '', hookCuriosity: `${id} c`, hookOpinion: `${id} o`, hookOutcome: '', leadHook, targets: [t({ checkpoints: { h24: { measuredAt: at, ageHours: 24, values: [{ type: 'views', name: 'Views', value: views, unit: 'count' }] } } })] })

  it('says UNKNOWN until two hook formats have three posts each, then names the winner', () => {
    const few = [post('C-1', 'curiosity', 100), post('C-2', 'opinion', 10)]
    expect(hookWinner(few, 'threads', 'h24')).toMatchObject({ winner: null, answer: expect.stringMatching(/^UNKNOWN/) })
    expect(hookWinner(few, 'threads', 'h24').rows[0]).toMatchObject({ score: null, velocity: null, engagementRate: null })
    const enough = [100, 200, 300].map((v, i) => post(`C-1${i}`, 'curiosity', v)).concat([10, 20, 30].map((v, i) => post(`C-2${i}`, 'opinion', v)))
    expect(hookWinner(enough, 'threads', 'h24')).toMatchObject({ winner: 'curiosity', kinds: [{ kind: 'curiosity', posts: 3, medianReach: 200 }, { kind: 'opinion', medianReach: 20 }, { kind: 'outcome', posts: 0, medianReach: null }] })
    // Another platform is never mixed in.
    expect(hookWinner(enough, 'tiktok', 'h24').rows).toEqual([])
  })

  it('names no winner on a tie', () => {
    const tied = [1, 2, 3].flatMap((i) => [post(`C-1${i}`, 'curiosity', 100), post(`C-2${i}`, 'opinion', 100)])
    expect(hookWinner(tied, 'threads', 'h24')).toMatchObject({ winner: null, answer: 'No difference yet at 24h: the top two hook formats tie.' })
  })

  it('compares one metric per platform, and leaves out zeros and reads taken too late', () => {
    const with_ = (id: string, platform: PublishTarget['platform'], type: string, value: number, ageHours = 74) =>
      ({ ...post(id, 'curiosity', 1), targets: [t({ platform, checkpoints: { h72: { measuredAt: at, ageHours, values: [{ type, name: type, value, unit: 'count' }] } } })] })
    const reach = (p: PublishTarget['platform'], ...xs: ReturnType<typeof with_>[]) => hookWinner(xs, p, 'h72').rows.map((r) => [r.contentItemId, r.reach])
    // On X, views count video plays only. Impressions are what every X post has.
    expect(reach('x', with_('C-1', 'x', 'impressions', 500), with_('C-2', 'x', 'views', 900))).toEqual([['C-1', 500], ['C-2', null]])
    expect(reach('threads', with_('C-1', 'threads', 'views', 500), with_('C-2', 'threads', 'impressions', 900), with_('C-3', 'threads', 'views', 0))).toEqual([['C-1', 500], ['C-2', null], ['C-3', null]])
    expect(reach('threads', with_('C-1', 'threads', 'views', 500, 110))).toEqual([])
  })

  it('writes the next brief from the best measured post, citing it, or nothing', () => {
    expect(nextBrief([post('C-1', 'curiosity', 100)], 'threads')).toBeNull()
    expect(nextBrief([post('C-1', 'curiosity', 100), post('C-2', 'opinion', 10)], 'threads')).toMatchObject({ leadHook: 'curiosity', hook: 'C-1 c', learnedFrom: 'C-1 · threads · 24h' })
  })
})

describe('the pipeline end to end', () => {
  let app: INestApplication
  let base: string
  beforeAll(async () => {
    app = await makeApp()
    await app.listen(0, '127.0.0.1')
    base = `http://127.0.0.1:${app.getHttpServer().address().port}`
    Object.assign(process.env, { BUFFER_API_KEY: 'k', GROWTH_OS_CREATOR_KEY: TOKENS.creator, GROWTH_OS_API: base, BUFFER_ORGANIZATION_ID: 'org' })
  })
  afterAll(async () => {
    for (const k of ['BUFFER_API_KEY', 'GROWTH_OS_CREATOR_KEY', 'GROWTH_OS_API', 'BUFFER_ORGANIZATION_ID']) delete process.env[k]
    await app.close()
  })

  it('idea to approval to Buffer to live to 24h, 72h, 7 days to the next brief', async () => {
    const posts = new Map<string, { dueAt: string; text: string }>()
    let clock = Date.now()
    /** Buffer publishes at the due time; the first post does ten times better. */
    const f = (async (url: string, init: RequestInit = {}) => {
      if (url.startsWith(base)) return fetch(url, init)
      const { query, variables } = JSON.parse(init.body as string) as { query: string; variables: { input: { id: string; text: string; dueAt: string } } }
      const { input } = variables
      let data: object = { channels: [{ id: 'ch', name: 'th', service: 'threads' }] }
      if (query.includes('createPost')) {
        const id = `bp-${posts.size + 1}`
        posts.set(id, input)
        data = { createPost: { post: { id, dueAt: input.dueAt, status: 'scheduled' } } }
      } else if (query.includes('post(input')) {
        const p = posts.get(input.id)!
        const live = clock >= Date.parse(p.dueAt)
        data = { post: { id: input.id, status: live ? 'sent' : 'scheduled', externalLink: live ? `https://example.com/p/${input.id}` : null, metrics: live ? [{ type: 'views', name: 'Views', value: input.id === 'bp-1' ? 1000 : 100, unit: 'count' }] : null, metricsUpdatedAt: new Date(clock).toISOString(), sentAt: live ? p.dueAt : null } }
      }
      return new Response(JSON.stringify({ data }))
    }) as unknown as Parameters<typeof sync>[0]

    const dueAt = new Date(clock + 2 * HOUR).toISOString()
    const ids: string[] = []
    for (const title of ['Winner', 'Other']) {
      const made = await creative(app).post('/api/content-items', { title, hookCuriosity: `${title} hook`, leadHook: 'curiosity', talkingPoints: '1', targets: [{ platform: 'threads', caption: title, scheduledAt: dueAt }] })
      ids.push(made.body.id)
      const targets = [{ ...made.body.targets[0], status: 'approved' }]
      expect((await creative(app).patch(`/api/content/${made.body.id}`, { targets })).status).toBe(403)
      expect((await day(app).patch(`/api/content/${made.body.id}`, { approval: 'approved', status: 'approved' })).status).toBe(200)
      expect((await day(app).patch(`/api/content/${made.body.id}`, { targets })).status).toBe(200)
    }
    expect((await sync(f, clock)).scheduled).toHaveLength(2)
    clock += 3 * HOUR
    expect((await sync(f, clock)).sent).toHaveLength(2)
    for (const h of [25, 73, 169]) {
      clock = Date.parse(dueAt) + h * HOUR
      expect((await sync(f, clock)).problems).toEqual([])
    }
    const item = (await day(app).get(`/api/content/${ids[0]}`)).body as ContentItem
    expect(item).toMatchObject({ status: 'published', url: 'https://example.com/p/bp-1' })
    expect(Object.keys(item.targets![0].checkpoints!)).toEqual(['h24', 'h72', 'd7'])
    expect(item.targets![0].sentAt).toBe(dueAt)
    expect((await day(app).patch(`/api/content/${ids[0]}`, { targets: [{ ...item.targets![0], sentAt: new Date(clock).toISOString() }] })).status).toBe(400)
    // The hook it opened with is what was measured, so it cannot be relabelled once the numbers are in.
    expect((await day(app).patch(`/api/content/${ids[0]}`, { leadHook: 'opinion' })).status).toBe(400)
    expect((await day(app).patch(`/api/content/${ids[0]}`, { hookCuriosity: 'Another hook' })).status).toBe(400)
    // A recorded checkpoint is evidence: not even the creator rewrites it.
    const forged = [{ ...item.targets![0], checkpoints: { ...item.targets![0].checkpoints, h24: { measuredAt: dueAt, ageHours: 24, values: [] } } }]
    expect((await day(app).patch(`/api/content/${ids[0]}`, { targets: forged })).status).toBe(400)
    expect((await creative(app).get('/api/insights/next-brief?platform=threads')).body.brief).toMatchObject({ title: 'Follow-up: Winner', learnedFrom: `${ids[0]} · threads · 7 days` })
    expect((await day(app).get('/api/insights/hooks?platform=threads&checkpoint=d7')).body.rows).toHaveLength(2)
    expect((await day(app).get('/api/insights/weekly')).body.platforms.map((p: { platform: string }) => p.platform)).toEqual(['tiktok', 'x', 'threads'])
    // Example posts never count as results.
    await day(app).patch(`/api/content/${ids[1]}`, { demo: true })
    expect((await day(app).get('/api/insights/hooks?platform=threads&checkpoint=d7')).body.rows).toHaveLength(1)
    // Demo follower snapshots never count in weekly insights either.
    await day(app).post('/api/audience/snapshots', { platform: 'threads', date: '2026-11-01', source: 'demo', metrics: { followers: 100 }, demo: true })
    await day(app).post('/api/audience/snapshots', { platform: 'threads', date: '2026-11-07', source: 'demo', metrics: { followers: 999 }, demo: true })
    const wk = (await day(app).get('/api/insights/weekly?from=2026-11-01&to=2026-11-07')).body.platforms.find((p: { platform: string }) => p.platform === 'threads')
    expect(wk.followers).toBeNull()
  })

  it("queues Buffer's inbox once, matches campaigns by the post, and leaves out what was answered there", async () => {
    const node = (id: string, over: Partial<InboxItem> = {}): InboxItem => ({ id, text: `text ${id}`, publicUrl: `https://example.com/c/${id}`, serviceType: 'threads', status: 'unreplied', isOwnEngagement: false, author: { username: `u${id}` }, postId: 'bp-1', ...over })
    const nodes = [node('1'), node('2', { status: 'replied' }), node('3', { isOwnEngagement: true }), node('4', { isHidden: true }), node('5', { serviceType: 'linkedin' }), node('6', { text: null })]
    const f = (async (url: string, init: RequestInit = {}) => {
      if (url.startsWith(base)) return fetch(url, init)
      const type = (JSON.parse(init.body as string) as { variables: { input: { engagementType: string } } }).variables.input.engagementType
      return new Response(JSON.stringify({ data: { engagementInboxByChannelIds: { edges: type === 'comment' ? nodes.map((n) => ({ node: n })) : [], pageInfo: { hasNextPage: false, endCursor: null } } } }))
    }) as unknown as Parameters<typeof inbox>[0]
    expect(await inbox(f)).toEqual({ read: 6, queued: 2, problems: [] })
    expect((await inbox(f)).queued).toBe(0)
    const q = (await day(app).get('/api/engagement-queue')).body
    expect(q).toEqual([expect.objectContaining({ author: '@u1', platform: 'threads', status: 'new', postUrl: 'https://example.com/p/bp-1' }), expect.objectContaining({ author: '@u2', status: 'dismissed', note: expect.stringContaining('Already replied in Buffer') })])
    // The Threads connector saw the same comment first.
    expect(inboxItems([node('7')], new Map(), [{ platform: 'threads', author: 'u7', comment: 'text 7' }])).toEqual([])
  })
})

describe('Threads search', () => {
  const post = (username: string, over = {}) => ({ term: 'applied to 100 jobs', post: { id: username, username, text: 'I applied to 100 jobs', permalink: `https://example.com/@${username}/post/1`, ...over } })

  it('keeps new people only: one post each, never the creator, never someone in the queue', () => {
    const out = targets([post('me'), post('known'), post('new1'), post('NEW1'), post('new2', { text: '' }), post('new3')], '@me', [{ platform: 'threads', author: 'Known Person @known' }])
    expect(out.map((o) => o.author)).toEqual(['@new1', '@new3'])
    expect(out[0]).toMatchObject({ kind: 'outreach', searchTerm: 'applied to 100 jobs' })
    expect(out[0]).not.toHaveProperty('draftReply')
  })

  it('stays off until it is switched on, and says so when Meta only returns the creator\'s own posts', async () => {
    await expect(discover()).rejects.toThrow(/search is off/)
    const dir = mkdtempSync(join(tmpdir(), 'th-'))
    Object.assign(process.env, { THREADS_KEYWORD_SEARCH: '1', THREADS_TOKEN_FILE: join(dir, 't.json'), GROWTH_OS_CREATOR_KEY: 'k', GROWTH_OS_API: 'http://127.0.0.1:9' })
    writeToken({ accessToken: 'a', userId: 'u', issuedAt: Date.now(), expiresAt: Date.now() + 40 * 24 * HOUR })
    const f = vi.fn(async (url: string) => ({ ok: true, status: 200, text: async () => JSON.stringify(url.includes('keyword_search') ? { data: [post('me').post] } : url.endsWith('/settings') ? { searchTerms: ['a'] } : url.endsWith('/profile') ? { handles: { threads: '@me' } } : []) }))
    expect(await discover(f)).toMatchObject({ found: 1, queued: 0, problems: [expect.stringContaining('not approved')] })
    for (const k of ['THREADS_KEYWORD_SEARCH', 'THREADS_TOKEN_FILE', 'GROWTH_OS_CREATOR_KEY', 'GROWTH_OS_API']) delete process.env[k]
  })
})

describe('client workspaces', () => {
  const env = { GROWTH_OS_USER: CREATOR.user, GROWTH_OS_PASS: CREATOR.pass }
  const file = (list: unknown) => {
    const p = join(mkdtempSync(join(tmpdir(), 'tenants-')), 'tenants.json')
    writeFileSync(p, JSON.stringify(list))
    return p
  }
  const client = { id: 'spa', env: { GROWTH_OS_USER: 'spa-owner', GROWTH_OS_PASS: 'spa-owner-password-1', GROWTH_OS_CREATIVE_KEY: 'spa-creative-key-0001' } }
  const auth = `Basic ${Buffer.from('spa-owner:spa-owner-password-1').toString('base64')}`

  it('a second workspace is configuration: its own login, keys, webhooks and database', () => {
    expect(loadConfig({ ...env, GROWTH_OS_TENANTS_FILE: file([client]) }).tenants).toMatchObject([{ id: 'spa', mongoDb: 'growth_os_spa', creatorUser: 'spa-owner', webhooks: {} }])
    expect(loadConfig(env).tenants).toEqual([])
    expect(() => loadConfig({ ...env, GROWTH_OS_TENANTS_FILE: file([{ ...client, id: 'main' }]) })).toThrow(/Workspace id/)
    expect(() => loadConfig({ ...env, GROWTH_OS_TENANTS_FILE: file([client, { ...client, id: 'other' }]) })).toThrow(/must be different|its own/)
    expect(() => loadConfig({ ...env, GROWTH_OS_TENANTS_FILE: file([{ id: 'spa', env: {} }]) })).toThrow(/required/)
  })

  it('never shows or changes one workspace from another, and events reach only that workspace\'s agents', async () => {
    const { tenants } = loadConfig({ ...env, GROWTH_OS_TENANTS_FILE: file([client]) })
    // Any call to the main workspace's webhook would fail loudly here.
    const app = await createApp({ ...testConfig, tenants, webhooks: { creative: { url: 'http://127.0.0.1:1/main-agent', key: '' } } }, new MemoryStore(), false, new Map([['spa', new MemoryStore()]]))
    await app.init()
    const mine = await contentItem(app, 'Mine')
    const spa = as(app, auth)
    expect((await spa.get('/api/content')).body).toEqual([])
    expect((await spa.get(`/api/content/${mine}`)).status).toBe(404)
    const theirs = await as(app, 'Bearer spa-creative-key-0001').post('/api/content-items', { title: 'Theirs' })
    await spa.post(`/api/content-items/${theirs.body.id}/decision`, { decision: 'approve' })
    expect((await spa.get('/api/events')).body.map((e: { status: string }) => e.status)).toEqual(['no_listener'])
    expect((await day(app).get('/api/content')).body.map((c: { title: string }) => c.title)).toEqual(['Mine'])
    expect((await day(app).get('/api/events')).body).toEqual([])
    // Interleaved requests keep their own workspace.
    const seen = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? spa : day(app)).get('/api/content')))
    expect(seen.map((r) => r.body[0].title)).toEqual(Array.from({ length: 20 }, (_, i) => (i % 2 ? 'Theirs' : 'Mine')))
    await app.close()
  })
})
