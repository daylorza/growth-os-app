import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scriptRev } from '@growth-os/contracts/dist/src/scriptFile.js'
import { applyChange, isScriptFile, parseScripts, withMarks, withSource } from './scripts'
import { loadScripts, loadVersions, saveChange } from './scripts.server'

vi.mock('next/headers', () => ({ headers: async () => new Headers() }))

const SLATE = `# Slate, one day

Notes for everyone.

## 1. First idea

- Hook: "Open."
- Beats: one, two.
- First comment: "Which one?"

## 2. Second idea

- Hook: "Later."
- First comment: guide link.

## Filming order

1. First idea
`
const SINGLE = `# Script: Two builders, one prompt

## Hook

1. "Only one survives."

## Beats

1. The setup.

## Caption, beat per line

Line one.
Line two.

## First comment, same minute

Vote here.

## Notes

Hold the shot.
`

describe('reading script files', () => {
  it('reads one script per file: title from the first heading, caption and first comment from their headings', () => {
    const [s, ...more] = parseScripts('a.md', SINGLE)
    expect(more).toEqual([])
    expect(s).toMatchObject({ id: 'a.md#0', title: 'Two builders, one prompt', status: 'outline ready', caption: { text: 'Line one.\nLine two.', final: true }, firstComment: { text: 'Vote here.', final: true } })
  })

  it('splits a numbered slate, and marks an unquoted first comment as a note', () => {
    const all = parseScripts('slate.md', SLATE)
    expect(all.map((s) => [s.id, s.title, s.series, s.status])).toEqual([['slate.md#0', 'First idea', 'Slate, one day', 'outline ready'], ['slate.md#1', 'Second idea', 'Slate, one day', 'idea']])
    expect(all.map((s) => s.firstComment)).toEqual([{ text: 'Which one?', final: true }, { text: 'guide link.', final: false }])
    expect(all[1].body).not.toContain('Filming order')
  })

  it('takes status, series and order from front matter, and never invents a status', () => {
    expect(parseScripts('b.md', '---\nstatus: filmed\nseries: Bot tips\norder: 1\n---\n# B')[0]).toMatchObject({ status: 'filmed', series: 'Bot tips', order: 1, body: '' })
    expect(parseScripts('b.md', '---\nstatus: nearly\n---\n# B')[0].status).toBe('idea')
  })

  it('an outline that says "Confirm first" is still an idea', () => {
    expect(parseScripts('c.md', '# C\n- Confirm first: which part.\n- Beats: a')[0].status).toBe('idea')
  })

  it('changes the status line and nothing else', () => {
    const twice = withMarks(withMarks(SINGLE, 0, { status: 'approved' }), 0, { status: 'filmed' })
    expect(twice).toBe(`---\nstatus: filmed\n---\n\n${SINGLE}`)
    const slate = withMarks(SLATE, 1, { status: 'approved' })
    expect(parseScripts('s.md', slate).map((s) => s.status)).toEqual(['outline ready', 'approved'])
    expect(slate.replace('\n\nStatus: approved', '')).toBe(SLATE)
    expect(withMarks(slate, 1, { status: 'filmed' })).toBe(slate.replace('Status: approved', 'Status: filmed'))
    expect(withMarks(SINGLE.replaceAll('\n', '\r\n'), 0, { status: 'approved' })).toBe(`---\r\nstatus: approved\r\n---\r\n\r\n${SINGLE.replaceAll('\n', '\r\n')}`)
  })

  it('reject remembers the status, putting it back restores it, and a redo carries its note', () => {
    const note = 'Open on the "result": cut to 30s'
    for (const [file, text] of [['a.md', withMarks(SINGLE, 0, { status: 'approved' })], ['s.md', withMarks(SLATE, 0, { status: 'approved' })]]) {
      const at = (t: string) => parseScripts(file, t)[0]
      const rejected = applyChange(text, at(text), { kind: 'status', status: 'rejected' })
      expect(rejected.keep).toBe(false)
      expect(at(rejected.text)).toMatchObject({ status: 'rejected', was: 'approved', body: at(text).body })
      expect(applyChange(rejected.text, at(rejected.text), { kind: 'restore' }).text).toBe(text)
      const redo = applyChange(text, at(text), { kind: 'redo', note: `${note}\nplease` })
      expect(redo.keep).toBe(true)
      expect(at(redo.text)).toMatchObject({ status: 'redo', note: `${note} please`, body: at(text).body })
      // Rejecting and putting back a redo keeps the ask; approving clears it.
      const again = applyChange(redo.text, at(redo.text), { kind: 'status', status: 'rejected' }).text
      expect(applyChange(again, at(again), { kind: 'restore' }).text).toBe(redo.text)
      expect(applyChange(redo.text, at(redo.text), { kind: 'status', status: 'approved' }).text).toBe(text)
      expect(() => applyChange(text, at(text), { kind: 'redo', note: '  ' })).toThrow(/what to change/)
    }
  })

  it('leaves the words Was: and Redo: alone when they are part of the script', () => {
    const s = parseScripts('a.md', '# A\n- Hook: "x"\n\nRedo: the intro in one take.\nWas: a mess.')[0]
    expect(s).toMatchObject({ note: '', was: null })
    expect(s.body).toContain('Redo: the intro in one take.')
  })

  it('an edit replaces one script and keeps every other character of the file', () => {
    const [first, second] = parseScripts('s.md', SLATE)
    const next = withSource('s.md', SLATE, 0, first.source.replace('"Open."', '"Closed."'))
    expect(next).toBe(SLATE.replace('"Open."', '"Closed."'))
    expect(parseScripts('s.md', next)[1].source).toBe(second.source)
    const crlf = `---\r\nstatus: idea\r\n---\r\n${SINGLE.replaceAll('\n', '\r\n')}`
    expect(withSource('a.md', crlf, 0, parseScripts('a.md', crlf)[0].source.replace('Hold the shot.', 'Move.'))).toBe(crlf.replace('Hold the shot.', 'Move.'))
    for (const s of [first, second]) expect(withSource('s.md', SLATE, Number(s.id.at(-1)), s.source)).toBe(SLATE)
  })

  it('refuses an edit that would split, join, empty or hide a script', () => {
    const [first] = parseScripts('s.md', SLATE)
    expect(() => withSource('s.md', SLATE, 0, `${first.source}\n\n## 9. Another\n- Hook: "x"`)).toThrow(/numbered heading/)
    expect(() => withSource('s.md', SLATE, 0, first.source.replace('## 1. ', ''))).toThrow(/numbered heading/)
    expect(() => withSource('s.md', SLATE, 0, `${first.source}\n\n## Notes\nx`)).toThrow(/numbered heading/)
    expect(() => withSource('a.md', SINGLE, 0, '# A\n## 1. x\n## 2. y')).toThrow(/split the file/)
    expect(() => withSource('a.md', SINGLE, 0, ' \n')).toThrow(/empty/)
    expect(() => withSource('a.md', '# A\n- Hook: "x"', 0, '# A\nWords.')).toThrow(/hook/)
  })

  it('knows a script from a note', () => {
    expect(isScriptFile('morning-pick.md', '# Pick\n- Hook: "x"')).toBe(true)
    expect(isScriptFile('builder-prompt.md', '# Prompt\nBuild it.')).toBe(false)
    expect(isScriptFile('compare-series/a-vs-b-outline.md', '# A vs B')).toBe(true)
    expect(isScriptFile('retired/old-script.md', '# Old\n- Hook: "x"')).toBe(false)
    expect(isScriptFile('retired/old-script.md', '---\nstatus: idea\n---\n# Old')).toBe(true)
  })
})

describe('the scripts folder', () => {
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), 'scripts-'))
    writeFileSync(join(dir, 'slate.md'), SLATE)
    writeFileSync(join(dir, 'notes.md'), '# Notes')
    mkdirSync(join(dir, 'retired'))
    writeFileSync(join(dir, 'retired', 'old.md'), SINGLE)
    return dir
  }
  const read = (dir: string, file = 'slate.md') => readFileSync(join(dir, file), 'utf8')
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('shows a new file without an import, and lists what it leaves out', async () => {
    const dir = folder()
    expect(await loadScripts(dir)).toMatchObject({ source: 'folder', skipped: ['notes.md'] })
    writeFileSync(join(dir, 'morning.md'), '# Morning pick\n- Hook: "New"')
    expect((await loadScripts(dir)).scripts.map((s) => s.title)).toContain('Morning pick')
  })

  it('approves in the file, refuses a changed file, and never leaves the folder', async () => {
    const dir = folder()
    const s = (await loadScripts(dir)).scripts[0]
    expect(await saveChange(s.id, s.rev, { kind: 'status', status: 'approved' }, dir)).toBeNull()
    expect((await loadScripts(dir)).scripts[0]).toMatchObject({ id: s.id, status: 'approved' })
    expect(await saveChange(s.id, s.rev, { kind: 'status', status: 'filmed' }, dir)).toMatch(/changed since/)
    expect(await saveChange('../slate.md#0', s.rev, { kind: 'status', status: 'filmed' }, dir)).toMatch(/no longer/)
    expect(read(dir)).toContain('Status: approved')
    // Marking a script replaces none of its words, so there is nothing to keep.
    expect(await loadVersions('slate.md', dir)).toEqual([])
  })

  it('reads and writes through the link in the private folder, and says so when the link leads nowhere', async () => {
    const dir = folder()
    const priv = mkdtempSync(join(tmpdir(), 'private-'))
    vi.stubEnv('GROWTH_OS_PRIVATE_DIR', priv)
    expect((await loadScripts()).source).toBe('none')
    symlinkSync(dir, join(priv, 'scripts'))
    const s = (await loadScripts()).scripts[0]
    expect(await saveChange(s.id, s.rev, { kind: 'status', status: 'approved' })).toBeNull()
    expect(read(dir)).toContain('Status: approved')
    expect(lstatSync(join(priv, 'scripts')).isSymbolicLink()).toBe(true)
    renameSync(dir, `${dir}-moved`)
    expect((await loadScripts()).error).toMatch(/could not be read/)
  })

  it('keeps the version before an edit or a redo, and does not list it as a script', async () => {
    const dir = folder()
    const s = (await loadScripts(dir)).scripts.find((x) => x.id === 'slate.md#0')!
    expect(await saveChange(s.id, s.rev, { kind: 'redo', note: 'Shorter.' }, dir)).toBeNull()
    const asked = (await loadScripts(dir)).scripts.find((x) => x.id === s.id)!
    expect(asked).toMatchObject({ status: 'redo', note: 'Shorter.' })
    expect(await saveChange(s.id, asked.rev, { kind: 'edit', text: asked.source.replace('Open.', 'Shut.') }, dir)).toBeNull()
    const kept = await loadVersions('slate.md', dir)
    expect(kept.map((v) => v.text)).toEqual([expect.stringContaining('Redo: Shorter.'), SLATE])
    expect(Number.isNaN(Date.parse(kept[0].replacedAt))).toBe(false)
    expect(read(dir)).toContain('"Shut."')
    expect((await loadScripts(dir)).scripts).toHaveLength(2)
    expect(await loadVersions('../slate.md', dir)).toEqual([])
  })

  it('leaves a file it could damage alone', async () => {
    const dir = folder()
    writeFileSync(join(dir, 'latin-script.md'), Buffer.from([0x23, 0x20, 0xe9]))
    expect((await loadScripts(dir)).skipped).toEqual(['latin-script.md', 'notes.md'])
  })

  it('says so when the folder is missing, and stays shut for the sample and an empty preview', async () => {
    expect((await loadScripts('/nope/not/here')).error).toMatch(/could not be read/)
    vi.stubEnv('GROWTH_OS_SCRIPTS_DIR', folder())
    expect((await loadScripts()).source).toBe('folder')
    vi.stubEnv('GROWTH_OS_IGNORE_PRIVATE', '1')
    expect(await loadScripts()).toMatchObject({ source: 'none', scripts: [] })
    vi.stubEnv('GROWTH_OS_SAMPLE', '1')
    expect((await loadScripts()).source).toBe('sample')
  })

  it('without a folder, reads and writes the copy on the server, the same way', async () => {
    vi.stubEnv('GROWTH_OS_API', 'http://api.test')
    vi.stubEnv('GROWTH_OS_IGNORE_PRIVATE', '1')
    const rev = scriptRev(SLATE)
    const calls: { method?: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      if (init.body) calls.push({ method: init.method, body: JSON.parse(String(init.body)) })
      return Response.json([{ id: 'SC-001', contentItemId: 'C-1', body: 'a draft' }, { file: 'gone.md', body: SINGLE, rev: 'x', gone: true }, { file: 'slate.md', body: SLATE, rev, folderRev: 'older', previous: [{ body: 'v1', rev: 'r', replacedAt: '2026-01-01T00:00:00Z' }] }])
    }))
    const v = await loadScripts()
    expect(v.source).toBe('server')
    expect(v.scripts.map((s) => [s.id, s.unsynced])).toEqual([['slate.md#0', true], ['slate.md#1', true]])
    expect(await saveChange('slate.md#0', rev, { kind: 'redo', note: 'Shorter.' })).toBeNull()
    expect(calls).toEqual([{ method: 'PUT', body: { file: 'slate.md', text: withMarks(SLATE, 0, { status: 'redo', note: 'Shorter.' }), base: rev, keep: true } }])
    expect(await saveChange('slate.md#0', 'stale', { kind: 'restore' })).toMatch(/changed since/)
    expect(await loadVersions('slate.md')).toEqual([{ text: 'v1', replacedAt: '2026-01-01T00:00:00Z' }])
  })
})
