import type { INestApplication } from '@nestjs/common'
import { ROUTES } from '@growth-os/contracts'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, basic, bearer, contentItem, makeApp, routes } from './helpers'

const srcDir = join(__dirname, '..', 'src')
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : []
  })
const PLATFORM_HOSTS = /tiktok\.com|tiktokapis\.com|twitter\.com|api\.x\.com|upload\.x\.com|\/\/x\.com|instagram\.com|facebook\.com|graph\.|threads\.(net|com)|linkedin\.com|youtube\.com|googleapis\.com|buffer(app)?\.com/
const bufferFile = join(srcDir, 'worker', 'buffer-connector.ts')
/** The only Buffer mutations the connector may send: schedule, edit or cancel a creator-approved platform version. */
const BUFFER_MUTATIONS = ['createPost', 'deletePost', 'editPost']

describe('draft-only', () => {
  let app: INestApplication
  beforeAll(async () => {
    app = await makeApp()
  })
  afterAll(() => app.close())

  it('serves exactly the contract route table, and none of the routes publish, post, reply, send or message', () => {
    const actual = routes(app).map((r) => `${r.method} ${r.path}`)
    const contract = ROUTES.map((r) => `${r.method} ${r.path.replace(/\{(\w+)\}/g, ':$1')}`)
    expect([...actual].sort()).toEqual([...contract].sort())
    for (const r of actual) expect(r).not.toMatch(/publish|\/post\b|reply|send|message|tweet|\bdm\b|like|follow|share|upload/i)
  })

  it('only the webhook outbox and the workers make outbound calls; only the TikTok, Threads and Buffer connectors reach a platform', () => {
    const files = sourceFiles(srcDir)
    const outbound = files.filter((f) => /\bfetch\(|fetch as |from 'node:https?'|axios|undici/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(srcDir.length + 1))
    expect(outbound.sort()).toEqual(['events/events.module.ts', 'worker/http.ts', 'worker/threads-connector.ts', 'worker/tiktok-connector.ts'])
    expect(files.filter((f) => PLATFORM_HOSTS.test(readFileSync(f, 'utf8'))).map((f) => f.slice(srcDir.length + 1)).sort()).toEqual(['worker/buffer-connector.ts', 'worker/threads-connector.ts', 'worker/tiktok-connector.ts'])
  })

  it('the scheduler only calls this endpoint: no model or platform API', () => {
    const worker = readFileSync(join(srcDir, 'worker', 'dispatch-worker.ts'), 'utf8')
    expect(new Set([...worker.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))).toEqual(new Set(['127.0.0.1']))
    expect(worker).not.toMatch(/x\.ai|openai|anthropic/)
  })

  it('the TikTok connector calls only the OAuth token endpoint and Display API reads', () => {
    const src = readFileSync(join(srcDir, 'worker', 'tiktok-connector.ts'), 'utf8')
    const urls = new Set([...src.matchAll(/https:\/\/[a-z0-9.-]*tiktok[a-z0-9.-]*\.com[^'"`\s]*/gi)].map((m) => m[0]))
    expect(urls).toEqual(new Set(['https://www.tiktok.com/v2/auth/authorize/', 'https://open.tiktokapis.com/v2/oauth/token/', 'https://open.tiktokapis.com/v2/user/info/', 'https://open.tiktokapis.com/v2/video/list/']))
    expect(src).not.toMatch(/\/v2\/post\/|\/(publish|upload|comment|like|follow|message|dm)\//i)
    expect(new Set([...src.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))).toEqual(new Set(['www.tiktok.com', 'open.tiktokapis.com', '127.0.0.1', 'localhost']))
  })

  it('the Threads connector calls only the OAuth endpoints, the creator\'s post list and reply reads', () => {
    const src = readFileSync(join(srcDir, 'worker', 'threads-connector.ts'), 'utf8')
    const urls = new Set([...src.matchAll(/https:\/\/[a-z0-9.-]*threads\.(?:com|net)[^'"`\s]*/gi)].map((m) => m[0]))
    expect(urls).toEqual(new Set(['https://threads.com/oauth/authorize', 'https://graph.threads.com/oauth/access_token', 'https://graph.threads.com/access_token', 'https://graph.threads.com/refresh_access_token', 'https://graph.threads.com/v1.0/me/threads', 'https://graph.threads.com/v1.0/keyword_search', 'https://graph.threads.com/v1.0/']))
    // The media prefix is only ever followed by a post id and /conversation.
    expect([...src.matchAll(/THREADS\.media\}([^`]*)`/g)].map((m) => m[1])).toEqual(['${encodeURIComponent(postId)}/conversation'])
    expect(src).not.toMatch(/threads_(publish|content_publish|manage_replies|manage_insights)|manage_(pending_)?reply|\/repost|\/replies\b/i)
    expect(src).toMatch(/SCOPES = \['threads_basic', 'threads_read_replies'\]/)
    // The only POST to Threads is the authorization-code exchange; the other POST queues a draft in this endpoint.
    const posts = src.split('\n').filter((l) => l.includes("method: 'POST'"))
    expect(posts).toHaveLength(3)
    expect(posts.every((l) => /f\(THREADS\.token, \{ method: 'POST'|api\(f, '\/api\/engagement-queue', \{ method: 'POST'/.test(l))).toBe(true)
    expect(new Set([...src.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))).toEqual(new Set(['threads.com', 'graph.threads.com', '127.0.0.1', 'localhost']))
  })

  it('the Stripe connector only reads checkout sessions', () => {
    const src = readFileSync(join(srcDir, 'worker', 'stripe-connector.ts'), 'utf8')
    expect([...src.matchAll(/https:\/\/[^'"`\s]*stripe[^'"`\s]*/g)].map((m) => m[0])).toEqual(['https://api.stripe.com/v1/checkout/sessions'])
    // The one call to Stripe sets no method (GET); the one POST goes to this endpoint.
    expect([...src.matchAll(/f\(`\$\{SESSIONS\}[^`]*`, \{ (\w+)/g)].map((m) => m[1])).toEqual(['headers'])
    expect(src.split('\n').filter((l) => l.includes("method: 'POST'")).every((l) => l.includes("api(f, '/api/redemptions'"))).toBe(true)
  })

  it('the Buffer connector calls only api.buffer.com and this endpoint, and sends only schedule, edit or cancel mutations', () => {
    const src = readFileSync(bufferFile, 'utf8')
    expect(new Set([...src.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))).toEqual(new Set(['api.buffer.com', '127.0.0.1']))
    const mutations = [...src.matchAll(/mutation\s*\w*\s*(?:\([^)]*\))?\s*\{\s*(\w+)/g)].map((m) => m[1])
    expect(mutations.length).toBeGreaterThan(0)
    for (const m of mutations) expect(BUFFER_MUTATIONS).toContain(m)
  })

  it('agents cannot approve, schedule, kill or log content as published', async () => {
    const agent = as(app, bearer('creative'))
    const { body } = await agent.post('/api/content', { title: 'Hook test' })
    expect((await agent.patch(`/api/content/${body.id}`, { approval: 'approved' })).status).toBe(403)
    expect((await agent.patch(`/api/content/${body.id}`, { status: 'scheduled' })).status).toBe(403)
    expect((await agent.patch(`/api/content/${body.id}`, { status: 'killed' })).status).toBe(403)
    expect((await agent.patch(`/api/content/${body.id}`, { status: 'published', url: 'https://example.com/v/1' })).status).toBe(403)
    expect((await agent.post('/api/content', { title: 'x', approval: 'approved' })).status).toBe(403)
    expect((await agent.post(`/api/content-items/${body.id}/decision`, { decision: 'approve' })).status).toBe(403)
  })

  it('even the creator can only log published with approval and a live URL', async () => {
    const day = as(app, basic)
    const { body } = await day.post('/api/content', { title: 'Demo' })
    expect((await day.patch(`/api/content/${body.id}`, { status: 'published' })).status).toBe(400)
    expect((await day.patch(`/api/content/${body.id}`, { approval: 'approved', status: 'published' })).status).toBe(400)
    const ok = await day.patch(`/api/content/${body.id}`, { approval: 'approved', status: 'published', url: 'https://example.com/v/2' })
    expect(ok.status).toBe(200)
    expect(ok.body.publishedAt).toMatch(/^\d{4}-/)
  })

  it('agents draft replies but cannot approve them or log them as posted; sensitive comments are never approved', async () => {
    const agent = as(app, bearer('analyst'))
    const { body } = await agent.post('/api/engagement-queue', { comment: 'How did you build this?', draftReply: 'Thanks!' })
    expect(body.status).toBe('new')
    expect((await agent.patch(`/api/engagement-queue/${body.id}`, { status: 'drafted' })).status).toBe(200)
    expect((await agent.patch(`/api/engagement-queue/${body.id}`, { status: 'approved' })).status).toBe(403)
    expect((await agent.patch(`/api/engagement-queue/${body.id}`, { status: 'posted_by_day' })).status).toBe(403)
    const s = await agent.post('/api/engagement-queue', { comment: 'threat', category: 'sensitive', draftReply: 'x' })
    expect((await as(app, basic).patch(`/api/engagement-queue/${s.body.id}`, { status: 'approved' })).status).toBe(400)
  })

  it('the creative agent queues TikTok and Threads comments only, and cannot approve or log a reply', async () => {
    const creative = as(app, bearer('creative'))
    const t = await creative.post('/api/engagement-queue', { platform: 'threads', author: 'someone', comment: 'How?', draftReply: 'Thanks!' })
    expect(t.status).toBe(201)
    expect(t.body.status).toBe('new')
    expect((await creative.post('/api/engagement-queue', { platform: 'tiktok', comment: 'Nice' })).status).toBe(201)
    const ig = await creative.post('/api/engagement-queue', { platform: 'instagram', account: '@brand', author: 'someone', comment: 'Link?' })
    expect(ig.status).toBe(201)
    expect(ig.body).toMatchObject({ platform: 'instagram', account: '@brand' })
    expect((await creative.post('/api/audience/snapshots', { platform: 'instagram', date: '2026-01-01', source: 'x', metrics: {} })).status).toBe(400)
    expect((await creative.post('/api/engagement-queue', { platform: 'x', comment: 'Nice' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${t.body.id}`, { platform: 'x' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${t.body.id}`, { status: 'drafted' })).status).toBe(200)
    expect((await creative.patch(`/api/engagement-queue/${t.body.id}`, { status: 'approved' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${t.body.id}`, { status: 'posted_by_day' })).status).toBe(403)
  })

  it('the creative agent marks an approved reply sent only after the creator asked it to send that exact text', async () => {
    const day = as(app, basic)
    const creative = as(app, bearer('creative'))
    const { body: e } = await creative.post('/api/engagement-queue', { platform: 'tiktok', author: 'fan', comment: 'How?', draftReply: 'Here is how.' })
    const sent = (id = e.id, extra = {}) => creative.patch(`/api/engagement-queue/${id}`, { status: 'sent_by_agent', ...extra })
    expect((await sent()).status).toBe(403)
    expect((await day.patch(`/api/engagement-queue/${e.id}`, { status: 'approved' })).status).toBe(200)
    expect((await sent()).status).toBe(403)
    const ask = (text: string) => day.post('/api/handoffs', { contentItemId: 'AUDIT-2026-01-01', from: 'creator', to: 'creative', type: 'question', body: `Send exactly this text, once:\n\n${text}`, refs: [{ collection: 'engagement_queue', id: e.id }] })
    expect((await ask('An older reply.')).status).toBe(201)
    expect((await sent()).status).toBe(403)
    expect((await ask('Here is how.')).status).toBe(201)
    expect((await as(app, bearer('analyst')).patch(`/api/engagement-queue/${e.id}`, { status: 'sent_by_agent' })).status).toBe(403)
    expect((await day.patch(`/api/engagement-queue/${e.id}`, { status: 'sent_by_agent' })).status).toBe(403)
    expect((await sent(e.id, { draftReply: 'Something else.' })).status).toBe(400)
    const ok = await sent(e.id, { note: 'Sent by the creative agent, 2026-01-01 10:00' })
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ status: 'sent_by_agent', draftReply: 'Here is how.' })
  })

  it('agent drafts stay drafts until the creator decides', async () => {
    const id = await contentItem(app)
    const creative = as(app, bearer('creative'))
    expect((await creative.post('/api/hooks', { contentItemId: id, kind: 'opinion', text: 'Hot take', status: 'approved' })).status).toBe(403)
    const hook = await creative.post('/api/hooks', { contentItemId: id, kind: 'opinion', text: 'Hot take' })
    expect(hook.body.status).toBe('draft')
    expect((await creative.patch(`/api/hooks/${hook.body.id}`, { status: 'approved' })).status).toBe(403)
  })

  it('revenue only counts with evidence, and only the creator attributes it', async () => {
    const day = as(app, basic)
    const { body } = await as(app, bearer('analyst')).post('/api/leads', { summary: 'Inquiry' })
    expect((await as(app, bearer('analyst')).patch(`/api/leads/${body.id}`, { attributedRevenue: 100, revenueEvidence: 'invoice' })).status).toBe(403)
    expect((await day.patch(`/api/leads/${body.id}`, { attributedRevenue: 100 })).status).toBe(400)
    expect((await day.patch(`/api/leads/${body.id}`, { attributedRevenue: 100, revenueEvidence: 'Invoice #1' })).status).toBe(200)
  })

  it('only the creator deletes', async () => {
    const agent = as(app, bearer('creative'))
    const { body } = await agent.post('/api/tasks', { title: 'x' })
    expect((await agent.delete(`/api/tasks/${body.id}`)).status).toBe(403)
    expect((await as(app, basic).delete(`/api/tasks/${body.id}`)).status).toBe(200)
  })

  it('rejects unknown fields instead of storing them', async () => {
    expect((await as(app, basic).post('/api/content', { title: 'x', autoPost: true })).status).toBe(400)
  })

  it('blocks withdrawing content approval while a Buffer target is approved or scheduled', async () => {
    const day = as(app, basic)
    const dueAt = new Date(Date.now() + 3_600_000).toISOString()
    const { body } = await day.post('/api/content', { title: 'Live guard', approval: 'approved', status: 'approved', targets: [{ platform: 'threads', caption: 'hi', scheduledAt: dueAt }] })
    expect((await day.patch(`/api/content/${body.id}`, { targets: [{ ...body.targets[0], status: 'approved' }] })).status).toBe(200)
    expect((await day.patch(`/api/content/${body.id}`, { approval: 'changes_requested' })).status).toBe(400)
    expect((await day.post(`/api/content-items/${body.id}/decision`, { decision: 'request_changes' })).status).toBe(400)
  })

  it('locks approved and sent engagement items against agent mutation', async () => {
    const day = as(app, basic)
    const creative = as(app, bearer('creative'))
    const { body: e } = await creative.post('/api/engagement-queue', { platform: 'threads', account: '@brand', author: '@fan', comment: 'Nice', draftReply: 'Thanks!' })
    expect((await day.patch(`/api/engagement-queue/${e.id}`, { status: 'approved' })).status).toBe(200)
    // Agent cannot alter approved text, recipient, account, or channel while keeping status approved.
    expect((await creative.patch(`/api/engagement-queue/${e.id}`, { draftReply: 'Buy spam' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${e.id}`, { author: '@other' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${e.id}`, { account: '@other-account' })).status).toBe(403)
    expect((await creative.patch(`/api/engagement-queue/${e.id}`, { status: 'drafted' })).status).toBe(403)
    expect((await day.patch(`/api/engagement-queue/${e.id}`, { status: 'posted_by_day' })).status).toBe(200)
    // Sent replies stay immutable.
    expect((await creative.patch(`/api/engagement-queue/${e.id}`, { note: 'tamper' })).status).toBe(403)
    expect((await day.patch(`/api/engagement-queue/${e.id}`, { draftReply: 'Edited after sent' })).status).toBe(400)
  })

  it('backup import resets active Buffer targets safely and preserves existing bufferPostId', async () => {
    const day = as(app, basic)
    const dueAt = new Date(Date.now() + 3_600_000).toISOString()
    const res = await day.post('/api/migrations/import', {
      content: [
        {
          id: 'C-IMP-1',
          title: 'From backup',
          approval: 'approved',
          status: 'approved',
          targets: [
            { platform: 'threads', caption: 'hello', scheduledAt: dueAt, status: 'approved' },
            { platform: 'x', caption: 'already in buffer', scheduledAt: dueAt, status: 'scheduled', bufferPostId: 'bp-existing-1' },
          ],
        },
      ],
    })
    expect(res.status).toBe(201)
    const saved = await day.get('/api/content/C-IMP-1')
    expect(saved.body.targets[0]).toMatchObject({ platform: 'threads', status: 'draft', bufferPostId: '' })
    expect(saved.body.targets[1]).toMatchObject({ platform: 'x', status: 'failed', bufferPostId: 'bp-existing-1' })
    // Cannot reset back to draft while bufferPostId is preserved until cancelled.
    expect((await day.patch('/api/content/C-IMP-1', { targets: [saved.body.targets[0], { ...saved.body.targets[1], status: 'draft' }] })).status).toBe(400)
  })

  it('preserves unique random suffixes on decision handoff IDs for 44+ character content IDs', async () => {
    const day = as(app, basic)
    const longId = `C-${'LONG-CONTENT-ID-'.repeat(3)}01`
    expect(longId.length).toBeGreaterThanOrEqual(48)
    expect((await day.post('/api/content', { id: longId, title: 'Long ID item' })).status).toBe(201)
    const first = await day.post(`/api/content-items/${longId}/decision`, { decision: 'request_changes', note: 'First pass' })
    const second = await day.post(`/api/content-items/${longId}/decision`, { decision: 'request_changes', note: 'Second pass' })
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(first.body.handoff.id.length).toBeLessThanOrEqual(64)
    expect(second.body.handoff.id.length).toBeLessThanOrEqual(64)
    expect(first.body.handoff.id).not.toBe(second.body.handoff.id)
    expect(first.body.handoff.id).toMatch(/-[0-9a-f]{8}$/)
    expect(second.body.handoff.id).toMatch(/-[0-9a-f]{8}$/)
  })
})

describe('the platform-write guard', () => {
  const root = join(__dirname, '..', '..')
  const connector = 'server/src/worker/tiktok-connector.ts'
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'guard-'))
    for (const f of ['ci/no-platform-writes.sh', connector]) {
      mkdirSync(join(dir, f, '..'), { recursive: true })
      cpSync(join(root, f), join(dir, f))
    }
    execFileSync('git', ['init', '-q'], { cwd: dir })
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const guard = () => {
    execFileSync('git', ['add', '-A'], { cwd: dir })
    return spawnSync('bash', ['ci/no-platform-writes.sh'], { cwd: dir, encoding: 'utf8' })
  }

  it("bans TikTok's API for Business everywhere, the read-only TikTok connector included", () => {
    const call = `fetch('https://${['business-api', 'tiktok', 'com'].join('.')}/open_api/v1.3/business/video/publish/')\n`
    expect(guard().status).toBe(0)
    writeFileSync(join(dir, 'server/src/worker/new.ts'), call)
    expect(guard()).toMatchObject({ status: 1, stderr: expect.stringContaining('server/src/worker/new.ts:1:') })
    rmSync(join(dir, 'server/src/worker/new.ts'))
    appendFileSync(join(dir, connector), call)
    expect(guard()).toMatchObject({ status: 1, stderr: expect.stringContaining(connector) })
  })
})
