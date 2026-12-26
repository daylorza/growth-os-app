import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Script, ScriptFileDto } from '@growth-os/contracts'
import { scriptRev } from '@growth-os/contracts/dist/src/scriptFile.js'
import { beforeEach, describe, expect, it } from 'vitest'
import { readVersions } from './scriptsFolder'
import { syncScripts, type SyncOptions } from './scriptsSync'

const A = '# A\n- Hook: "a"\n'
const B = '# B\n- Hook: "b"\n'
const approved = (t: string) => `---\nstatus: approved\n---\n${t}`

/** Stands in for PUT /api/scripts/file; the real rules are tested in server/test/script-files.spec.ts. */
class Server {
  files = new Map<string, Script>()
  writes = 0
  list = async () => structuredClone([...this.files.values()])
  save = async ({ file, text, base, inFolder, gone }: ScriptFileDto) => {
    const prev = this.files.get(file)
    const rev = scriptRev(text)
    if (rev !== prev?.rev && (prev?.rev ?? '') !== base) throw new Error('409')
    this.writes++
    this.files.set(file, { id: file, contentItemId: '', status: 'draft', createdAt: '', file, body: text, rev, folderRev: inFolder ? rev : (prev?.folderRev ?? ''), gone: !!gone })
  }
  /** An edit in the deployed dashboard. */
  edit = (file: string, text: string) => this.save({ file, text, base: this.files.get(file)!.rev! })
}

describe('scripts sync', () => {
  let dir: string
  let api: Server
  let lines: string[]
  const put = (file: string, text: string) => writeFileSync(join(dir, file), text)
  const read = (file: string) => readFileSync(join(dir, file), 'utf8')
  const sync = (over: Partial<SyncOptions> = {}) => syncScripts({ dir, api, log: (l) => lines.push(l), ...over })
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'sync-'))
    api = new Server()
    put('a.md', A)
    put('b.md', B)
    put('notes.md', '# Private notes')
    lines = []
    await sync()
  })

  it('sends only scripts, and a second run changes nothing', async () => {
    expect([...api.files.keys()]).toEqual(['a.md', 'b.md'])
    api.writes = 0
    expect(await sync()).toEqual({ sent: 0, written: 0, removed: 0, conflicts: [] })
    expect(api.writes).toBe(0)
  })

  it('moves each change the way it goes: folder to server, dashboard to folder', async () => {
    put('a.md', approved(A))
    await api.edit('b.md', B.replace('"b"', '"better"'))
    expect(await sync()).toMatchObject({ sent: 1, written: 1, conflicts: [] })
    expect(api.files.get('a.md')!.body).toBe(approved(A))
    expect(read('b.md')).toContain('better')
    expect(readVersions(dir, 'b.md').map((v) => v.text)).toEqual([B])
    expect(await sync()).toMatchObject({ sent: 0, written: 0 })
  })

  it('touches neither side when both changed, until she picks one', async () => {
    put('a.md', `${A}mac`)
    await api.edit('a.md', `${A}dash`)
    expect((await sync()).conflicts).toEqual(['a.md'])
    expect([read('a.md'), api.files.get('a.md')!.body]).toEqual([`${A}mac`, `${A}dash`])
    await sync({ keep: { side: 'server', file: 'a.md' } })
    expect(read('a.md')).toBe(`${A}dash`)
    expect(readVersions(dir, 'a.md')[0].text).toBe(`${A}mac`)
    expect((await sync()).conflicts).toEqual([])

    put('a.md', `${A}mac 2`)
    await api.edit('a.md', `${A}dash 2`)
    await sync({ keep: { side: 'mac', file: 'a.md' } })
    expect(api.files.get('a.md')!.body).toBe(`${A}mac 2`)
    await expect(sync({ keep: { side: 'mac', file: 'nope.md' } })).rejects.toThrow(/no script file/)
  })

  it('hides a deleted or renamed file, brings a returned one back, and never deletes', async () => {
    renameSync(join(dir, 'a.md'), join(dir, 'c.md'))
    expect(await sync()).toMatchObject({ sent: 1, removed: 1 })
    expect(lines.join('\n')).toContain('renamed to c.md')
    expect(api.files.get('a.md')).toMatchObject({ gone: true, body: A })
    expect(await sync()).toMatchObject({ sent: 0, removed: 0 })
    put('a.md', A)
    await sync()
    expect(api.files.get('a.md')!.gone).toBe(false)
  })

  it('a file deleted here but changed in the dashboard is a conflict, and can be restored', async () => {
    rmSync(join(dir, 'a.md'))
    await api.edit('a.md', approved(A))
    expect((await sync()).conflicts).toEqual(['a.md'])
    await sync({ keep: { side: 'server', file: 'a.md' } })
    expect(read('a.md')).toBe(approved(A))
  })

  it('an empty or missing folder never empties the server', async () => {
    for (const f of ['a.md', 'b.md']) rmSync(join(dir, f))
    await expect(sync()).rejects.toThrow(/no scripts in it/)
    await expect(sync({ dir: '/nope' })).rejects.toThrow()
    expect([...api.files.values()].some((f) => f.gone)).toBe(false)
  })

  it('leaves a file it cannot read alone, instead of treating it as deleted', async () => {
    put('a.md', `${A}${'x'.repeat(300_001)}`)
    expect(await sync()).toMatchObject({ removed: 0, conflicts: [] })
    expect(lines.join('\n')).toContain('left alone')
    expect(api.files.get('a.md')!.gone).toBe(false)
  })

  it('a dry run writes nothing on either side', async () => {
    put('a.md', approved(A))
    put('new.md', '# New\n- Hook: "n"')
    await api.edit('b.md', approved(B))
    api.writes = 0
    expect(await sync({ dryRun: true })).toMatchObject({ sent: 2, written: 1 })
    expect(api.writes).toBe(0)
    expect(read('b.md')).toBe(B)
    expect(existsSync(join(dir, '.versions'))).toBe(false)
  })

  it('refuses to write a name outside the folder', async () => {
    api.files.set('../x.md', { ...api.files.get('a.md')!, file: '../x.md', rev: 'other' })
    await expect(sync({ keep: { side: 'server', file: '../x.md' } })).rejects.toThrow(/not a name/)
  })
})
