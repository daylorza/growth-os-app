// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shell from '../components/Shell'
import { headline } from '../lib/audience'
import { periodChange } from '../lib/metrics'
import { setPrivateData } from '../lib/private'
import { nextId } from '../lib/rules'
import { changeScript } from '../lib/scriptActions'
import { parseScripts } from '../lib/scripts'
import { blankContent, createBlankSeed, createSampleSeed, createSeed, EMPTY_PROFILE, realOnly, SAMPLE_PROFILE } from '../lib/seed'
import { readSnapshotFolders } from '../lib/snapshotFolders'
import { getState, initStore, resetAll, SnapshotFilesContext } from '../lib/store'
import type { FollowerSnapshot } from '../lib/types'
import AudienceGrowth from './AudienceGrowth'
import Overview from './Overview'
import Scripts from './Scripts'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('../lib/scriptActions', () => ({ changeScript: vi.fn(async () => null), scriptVersions: vi.fn(async () => []) }))

const real = () => createBlankSeed({ ...SAMPLE_PROFILE, creatorName: 'Sam', sample: false })
const snap = (over: Partial<FollowerSnapshot>): FollowerSnapshot => ({ id: 'S-1', platform: 'tiktok', date: '2026-01-10', count: 500, source: 'TikTok Studio', verified: true, ...over })

beforeEach(() => { localStorage.clear(); setPrivateData({}) })
afterEach(() => { cleanup(); setPrivateData({}) })

describe('one number per platform', () => {
  it('names the date and source, and says when it is stale', () => {
    expect(headline([snap({})], 'tiktok', '2026-01-12')).toEqual({ value: '500', note: 'Jan 10, 2026 · TikTok Studio', stale: false })
    expect(headline([snap({})], 'tiktok', '2026-01-24').stale).toBe(false)
    expect(headline([snap({})], 'tiktok', '2026-01-25').stale).toBe(true)
    expect(headline([], 'x', '2026-01-12')).toEqual({ value: null, note: 'No snapshot yet', stale: false })
  })
  it('shows both counts when two readings disagree, and keeps "about" and a vague date', () => {
    const two = [snap({ id: 'a', reading: 'on the profile' }), snap({ id: 'b', count: 505, reading: 'in insights' })]
    expect(headline(two, 'tiktok', '2026-01-12')).toMatchObject({ value: '500 / 505', note: 'Jan 10, 2026 · TikTok Studio, 500 on the profile, 505 in insights' })
    expect(periodChange(two, 'tiktok', '2026-01-01', '2026-01-31')).toBeNull()
    expect(periodChange([snap({ id: 'c', date: '2026-01-02', count: 490 }), ...two, snap({ id: 'd', date: '2026-01-20', count: 510 })], 'tiktok', '2026-01-01', '2026-01-31')?.net).toBe(20)
    expect(headline([snap({ platform: 'x', approx: true, dateLabel: 'January 2026' })], 'x', '2026-03-01')).toMatchObject({ value: 'about 500', note: 'January 2026 · TikTok Studio', stale: true })
  })
  it('says UNKNOWN when the newest snapshot could not read the count, with the last known one as history', () => {
    const h = headline([snap({}), snap({ id: 'S-2', date: '2026-01-11', count: undefined })], 'tiktok', '2026-01-12')
    expect(h).toEqual({ value: null, note: 'Jan 11, 2026 · TikTok Studio. Last known 500, Jan 10, 2026', stale: false })
  })
})

describe('snapshot files', () => {
  const folder = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshots-'))
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    return dir
  }
  const show = (files: ReturnType<typeof readSnapshotFolders>, page: 'overview' | 'audience') =>
    render(<SnapshotFilesContext.Provider value={files}>{page === 'overview' ? <Overview /> : <AudienceGrowth />}</SnapshotFilesContext.Provider>)

  it('a dropped file reaches Overview and Audience, per platform, with missing figures UNKNOWN', () => {
    const files = readSnapshotFolders([folder({
      'tiktok-snapshot-2026-01-10.md': 'Source: TikTok Studio\n- Followers: 500\n- Following: 31\n## Last 7 days, Jan 3 to Jan 9\n- Views: 9.9K\n- Net followers: +4',
      'threads-snapshot-2026-01-09.md': 'Source: Threads\n- Followers: 70',
      'notes.md': 'Followers: 1',
    })], '2026-01-12')
    expect(files.problems).toEqual([])
    resetAll({ ...real(), snapshots: [snap({ id: 'old', date: '2025-11-01', count: 300 })] })
    show(files, 'overview')
    expect(within(screen.getByRole('listitem', { name: 'TikTok' })).getByText('500')).toBeTruthy()
    expect(within(screen.getByRole('listitem', { name: 'TikTok' })).getByText('Jan 10, 2026 · TikTok Studio')).toBeTruthy()
    expect(within(screen.getByRole('listitem', { name: 'Threads' })).getByText('70')).toBeTruthy()
    expect(within(screen.getByRole('listitem', { name: 'X' })).getByText('UNKNOWN')).toBeTruthy()
    expect(screen.queryByText('300')).toBeNull()
    expect(screen.queryByText('570')).toBeNull()
    cleanup()
    show(files, 'audience')
    const week = within(screen.getByRole('region', { name: 'Last 7 days: Jan 3 to Jan 9, 2026' }))
    expect(week.getByText('9.9K')).toBeTruthy()
    expect(week.getAllByText('UNKNOWN')).toHaveLength(4)
    expect(week.queryByText('0')).toBeNull()
  })

  it('reports a file it cannot read, a future date and a missing folder, and counts a copy once', () => {
    const good = { 'x-snapshot-2026-01-10.md': 'Source: X\n- Followers: 90' }
    const files = readSnapshotFolders([folder(good), folder({ ...good, 'x-snapshot-10-01-2026.md': 'Followers: 1', 'x-snapshot-2026-02-01.md': 'Source: X\n- Followers: 99' }), '/nowhere'], '2026-01-12')
    expect(files.snapshots.map((s) => s.count)).toEqual([90])
    expect(files.problems).toHaveLength(3)
    resetAll(real())
    show(files, 'audience')
    expect(screen.getByText(/x-snapshot-2026-02-01\.md: the date is in the future/)).toBeTruthy()
  })
})

describe('real data or honestly empty', () => {
  it('starts empty, and shows the sample only when asked', () => {
    expect(createSeed()).toMatchObject({ profile: EMPTY_PROFILE, content: [], snapshots: [] })
    setPrivateData({ sample: true })
    expect(createSeed().profile.sample).toBe(true)
  })
  it('ignores a sample an older build saved in this browser', () => {
    localStorage.setItem('growth-os:v1', JSON.stringify(createSampleSeed()))
    initStore({ mode: 'local', private: {}, today: '2026-01-01' })
    expect(getState().profile.sample).toBe(false)
    expect(getState().content).toEqual([])
  })
  it('hides example records in a real workspace, keeps ones the creator changed, and never reuses their ids', () => {
    const demo = { ...blankContent('C-007', '2026-01-01'), demo: true }
    const meta = (updatedAt: string) => ({ createdBy: 'a', createdAt: 't1', updatedBy: 'a', updatedAt, updatedSource: '' })
    const s = realOnly({ ...real(), content: [{ ...demo, _meta: meta('t1') }, { ...demo, id: 'C-002', _meta: meta('t2') }, blankContent('C-001', '2026-01-01')] as never })
    expect(s.content.map((c) => c.id)).toEqual(['C-002', 'C-001'])
    expect(nextId('C', s.content)).toBe('C-008')
    expect(realOnly(createSampleSeed()).content.length).toBeGreaterThan(0)
  })
  it('labels the sample on every screen and offers no agents or hooks', () => {
    resetAll(createSampleSeed())
    render(<Shell>x</Shell>)
    expect(screen.getAllByText('SAMPLE').length).toBe(2)
    const nav = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(nav.getAllByRole('link').map((a) => a.textContent)).toEqual(['Overview', 'Audience', 'Scripts', 'Content Engine', 'Settings', expect.stringMatching(/^Inbox/), expect.stringMatching(/^Leads & Coupons/), 'Goals'])
  })
})

describe('scripts on Overview', () => {
  const scripts = parseScripts('slate.md', '# Slate\n\n## 1. First\n- Beats: a\n- First comment: "Why?"\n\n## 2. Second\nStatus: posted\n', 'r1')
  it('opens in one tap, and approving only marks the script', async () => {
    resetAll(real())
    const before = getState()
    render(<Overview scripts={{ source: 'folder', scripts, skipped: [] }} />)
    expect(screen.queryByRole('button', { name: /^Second/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^First/ }))
    const d = within(screen.getByRole('dialog'))
    expect(d.getByRole('button', { name: 'Copy first comment' })).toBeTruthy()
    fireEvent.click(d.getByRole('button', { name: 'Approve to film' }))
    await waitFor(() => expect(changeScript).toHaveBeenCalledWith('slate.md#0', 'r1', { kind: 'status', status: 'approved' }))
    expect(getState()).toBe(before)
  })

  it('a rejected script leaves the lists and waits behind the filter, where it can be put back', async () => {
    resetAll(real())
    const view = { source: 'folder' as const, scripts: parseScripts('slate.md', '# Slate\n\n## 1. First\n- Beats: a\n\n## 2. Second\nStatus: rejected\nWas: approved\n- Beats: b\n\n## 3. Third\nStatus: redo\nRedo: Shorter hook\n- Beats: c\n', 'r1'), skipped: [] }
    render(<Overview scripts={view} />)
    expect(screen.queryByRole('button', { name: /^Second/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Third.*Redo: Shorter hook/ })).toBeTruthy()
    cleanup()
    render(<Scripts view={view} />)
    expect(screen.queryByRole('button', { name: /^Second/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Rejected 1' }))
    fireEvent.click(screen.getByRole('button', { name: /^Second/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Put back' }))
    await waitFor(() => expect(changeScript).toHaveBeenLastCalledWith('slate.md#1', 'r1', { kind: 'restore' }))
  })

  it('saves an edit against the version it started from, and never drops unsaved text', async () => {
    resetAll(real())
    const view = (rev: string) => ({ source: 'folder' as const, scripts: scripts.map((s) => ({ ...s, rev })), skipped: [] })
    const { rerender } = render(<Scripts view={view('r1')} />)
    fireEvent.click(screen.getByRole('button', { name: /^First/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const box = screen.getByRole('textbox', { name: 'Script' }) as HTMLTextAreaElement
    expect(box.value).toBe(scripts[0].source)
    fireEvent.change(box, { target: { value: `${box.value}\n- New line` } })
    rerender(<Scripts view={view('r2')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByText(/not saved/)).toBeTruthy()
    vi.mocked(changeScript).mockResolvedValueOnce('The file changed since you opened it.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(changeScript).toHaveBeenLastCalledWith('slate.md#0', 'r1', { kind: 'edit', text: `${scripts[0].source}\n- New line` }))
    await waitFor(() => expect(screen.getByText(/The file changed/)).toBeTruthy())
    expect((screen.getByRole('textbox', { name: 'Script' }) as HTMLTextAreaElement).value).toContain('- New line')
  })

  it('a redo needs a note', async () => {
    resetAll(real())
    render(<Scripts view={{ source: 'folder', scripts, skipped: [] }} />)
    fireEvent.click(screen.getByRole('button', { name: /^First/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
    const ask = screen.getByRole('button', { name: 'Ask for a redo' }) as HTMLButtonElement
    expect(ask.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: /should .* change/ }), { target: { value: 'Shorter' } })
    fireEvent.click(ask)
    await waitFor(() => expect(changeScript).toHaveBeenLastCalledWith('slate.md#0', 'r1', { kind: 'redo', note: 'Shorter' }))
  })
})
