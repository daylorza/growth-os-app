import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fromContent, isScriptFile, parseScripts, withStatus } from './scripts'
import { loadScripts, saveStatus } from './scripts.server'
import { blankContent } from './seed'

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
    expect(withStatus(SINGLE, 0, 'approved')).toBe(`---\nstatus: approved\n---\n\n${SINGLE}`)
    const twice = withStatus(withStatus(SINGLE, 0, 'approved'), 0, 'filmed')
    expect(twice).toBe(`---\nstatus: filmed\n---\n\n${SINGLE}`)
    const slate = withStatus(SLATE, 1, 'approved')
    expect(parseScripts('s.md', slate).map((s) => s.status)).toEqual(['outline ready', 'approved'])
    expect(slate.replace('\n\nStatus: approved', '')).toBe(SLATE)
    expect(withStatus(slate, 1, 'filmed')).toBe(slate.replace('Status: approved', 'Status: filmed'))
    expect(withStatus(SINGLE.replaceAll('\n', '\r\n'), 0, 'approved')).toBe(`---\r\nstatus: approved\r\n---\r\n\r\n${SINGLE.replaceAll('\n', '\r\n')}`)
  })

  it('knows a script from a note', () => {
    expect(isScriptFile('morning-pick.md', '# Pick\n- Hook: "x"')).toBe(true)
    expect(isScriptFile('builder-prompt.md', '# Prompt\nBuild it.')).toBe(false)
    expect(isScriptFile('compare-series/a-vs-b-outline.md', '# A vs B')).toBe(true)
    expect(isScriptFile('retired/old-script.md', '# Old\n- Hook: "x"')).toBe(false)
    expect(isScriptFile('retired/old-script.md', '---\nstatus: idea\n---\n# Old')).toBe(true)
  })

  it('without a folder, content items with a script body are the scripts', () => {
    const c = { ...blankContent('C-001', '2026-01-01'), title: 'Post' }
    expect(fromContent([c])).toEqual([])
    expect(fromContent([{ ...c, talkingPoints: '- Beats: one\n- First comment: "Hi?"', approval: 'approved' }])[0]).toMatchObject({ file: 'C-001', title: 'Post', status: 'approved', firstComment: { text: 'Hi?', final: true } })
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
  afterEach(() => vi.unstubAllEnvs())

  it('shows a new file without an import, and lists what it leaves out', () => {
    const dir = folder()
    expect(loadScripts(dir)).toMatchObject({ source: 'folder', skipped: ['notes.md'] })
    writeFileSync(join(dir, 'morning.md'), '# Morning pick\n- Hook: "New"')
    expect(loadScripts(dir).scripts.map((s) => s.title)).toContain('Morning pick')
  })

  it('approves in the file, refuses a changed file, and never leaves the folder', () => {
    const dir = folder()
    const s = loadScripts(dir).scripts[0]
    expect(saveStatus(s.id, s.rev, 'approved', dir)).toBeNull()
    expect(loadScripts(dir).scripts[0]).toMatchObject({ id: s.id, status: 'approved' })
    expect(saveStatus(s.id, s.rev, 'filmed', dir)).toMatch(/changed since/)
    expect(saveStatus('../slate.md#0', s.rev, 'filmed', dir)).toMatch(/no longer/)
    expect(readFileSync(join(dir, 'slate.md'), 'utf8')).toContain('Status: approved')
  })

  it('says so when the folder is missing, and stays shut for the sample and an empty preview', () => {
    expect(loadScripts('/nope/not/here').error).toMatch(/could not be read/)
    vi.stubEnv('GROWTH_OS_SCRIPTS_DIR', folder())
    expect(loadScripts().source).toBe('folder')
    vi.stubEnv('GROWTH_OS_IGNORE_PRIVATE', '1')
    expect(loadScripts()).toMatchObject({ source: 'none', scripts: [] })
    vi.stubEnv('GROWTH_OS_SAMPLE', '1')
    expect(loadScripts().source).toBe('sample')
    vi.stubEnv('GROWTH_OS_API', 'http://127.0.0.1:1')
    vi.stubEnv('GROWTH_OS_SCRIPTS_DIR', '')
    expect(loadScripts().source).toBe('content')
  })
})
