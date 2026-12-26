import type { INestApplication } from '@nestjs/common'
import { SCRIPT_VERSIONS_KEPT, scriptRev, type Script } from '@growth-os/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, basic, bearer, contentItem, makeApp } from './helpers'

const TEXT = '# Pick\r\n\r\n- Hook: "Café ☕ | <b>x</b>"\r\n\r\n```\n  kept\n```\n'

describe('script files', () => {
  let app: INestApplication
  beforeAll(async () => { app = await makeApp() })
  afterAll(() => app.close())
  const put = (body: object, auth = bearer('scripts')) => as(app, auth).put('/api/scripts/file', body)
  const files = async () => ((await as(app, bearer('scripts')).get('/api/scripts')).body as Script[]).filter((s) => s.file)

  it('stores a file as written, one record per name, and a repeat changes nothing', async () => {
    const first = await put({ file: 'pick.md', text: TEXT, base: '', inFolder: true })
    expect(first.body).toMatchObject({ status: 'added', script: { body: TEXT, rev: scriptRev(TEXT), folderRev: scriptRev(TEXT), status: 'draft' } })
    expect((await put({ file: 'pick.md', text: TEXT, base: '', inFolder: true })).body.status).toBe('unchanged')
    const next = await put({ file: 'pick.md', text: 'two', base: scriptRev(TEXT), keep: true })
    expect(next.body).toMatchObject({ status: 'updated', script: { body: 'two', folderRev: scriptRev(TEXT), previous: [{ body: TEXT }] } })
    // The same name in both of macOS's spellings is one file.
    await put({ file: 'caf\u00e9.md', text: 'a', base: '' })
    await put({ file: 'cafe\u0301.md', text: 'b', base: scriptRev('a') })
    expect((await files()).map((f) => f.body).sort()).toEqual(['b', 'two'])
  })

  it('refuses the second of two edits at once, and loses neither', async () => {
    await put({ file: 'race.md', text: 'start', base: '' })
    const both = await Promise.all(['left', 'right'].map((text) => put({ file: 'race.md', text, base: scriptRev('start'), keep: true })))
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await files()).find((f) => f.file === 'race.md')!.previous!.map((v) => v.body)).toEqual(['start'])
  })

  it('hides a removed file without deleting it, and keeps a bounded history', async () => {
    let base = ''
    for (let i = 0; i < SCRIPT_VERSIONS_KEPT + 3; i++) {
      await put({ file: 'long.md', text: `v${i}`, base, keep: true })
      base = scriptRev(`v${i}`)
    }
    const r = await put({ file: 'long.md', text: `v${SCRIPT_VERSIONS_KEPT + 2}`, base, gone: true })
    expect(r.body.script).toMatchObject({ gone: true, body: `v${SCRIPT_VERSIONS_KEPT + 2}` })
    expect(r.body.script.previous).toHaveLength(SCRIPT_VERSIONS_KEPT)
  })

  it('refuses names outside the folder and files that are too large', async () => {
    for (const file of ['../x.md', '/x.md', 'a/b/c.md', '.hidden.md', 'a/.md', 'x.txt', 'a\\b.md']) expect((await put({ file, text: 'x', base: '' })).status, file).toBe(400)
    expect((await put({ file: 'big.md', text: 'é'.repeat(200_000), base: '' })).status).toBe(400)
  })

  it('only the creator writes files, and an agent cannot approve one through the draft route', async () => {
    for (const role of ['analyst', 'creative', 'worker'] as const) expect((await put({ file: 'pick.md', text: 'x', base: scriptRev('two') }, bearer(role))).status, role).toBe(403)
    const { id } = (await files()).find((f) => f.file === 'pick.md')!
    expect((await as(app, bearer('creative')).patch(`/api/scripts/${id}`, { body: '---\nstatus: approved\n---' })).status).toBe(400)
    expect((await put({ file: 'pick.md', text: 'from the dashboard', base: scriptRev('two') }, basic)).status).toBe(200)
  })

  it('the sync key reaches script files and nothing else', async () => {
    const id = await contentItem(app)
    const sync = as(app, bearer('scripts'))
    for (const path of ['/api/state', '/api/content', '/api/session', '/api/profile']) expect((await sync.get(path)).status, path).toBe(403)
    expect((await sync.patch(`/api/content/${id}`, { approval: 'approved' })).status).toBe(403)
    expect((await sync.post(`/api/content-items/${id}/decision`, { decision: 'approve' })).status).toBe(403)
    expect((await sync.post('/api/scripts', { contentItemId: id, body: 'x' })).status).toBe(403)
  })

  it('changes no content item, sends no event, and stays out of the draft list', async () => {
    const before = (await as(app, basic).get('/api/state')).body
    const events = (await as(app, basic).get('/api/events')).body
    await put({ file: 'quiet.md', text: '---\nstatus: approved\n---\n# Quiet', base: '' }, basic)
    const after = (await as(app, basic).get('/api/state')).body
    expect(after.content).toEqual(before.content)
    expect(after.drafts.scripts).toEqual([])
    expect((await as(app, basic).get('/api/events')).body).toEqual(events)
  })
})
