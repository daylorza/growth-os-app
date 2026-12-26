// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shell from '../components/Shell'
import { headline } from '../lib/audience'
import { periodChange } from '../lib/metrics'
import { setPrivateData } from '../lib/private'
import { nextId } from '../lib/rules'
import { markScript } from '../lib/scriptActions'
import { parseScripts } from '../lib/scripts'
import { blankContent, createBlankSeed, createSampleSeed, createSeed, EMPTY_PROFILE, realOnly, SAMPLE_PROFILE } from '../lib/seed'
import { getState, initStore, resetAll } from '../lib/store'
import type { FollowerSnapshot } from '../lib/types'
import AudienceGrowth from './AudienceGrowth'
import Overview from './Overview'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('../lib/scriptActions', () => ({ markScript: vi.fn(async () => null) }))

const real = () => createBlankSeed({ ...SAMPLE_PROFILE, creatorName: 'Sam', sample: false })
const snap = (over: Partial<FollowerSnapshot>): FollowerSnapshot => ({ id: 'S-1', platform: 'tiktok', date: '2026-01-10', count: 500, source: 'TikTok Studio', verified: true, ...over })

beforeEach(() => { localStorage.clear(); setPrivateData({}) })
afterEach(() => { cleanup(); setPrivateData({}) })

describe('one number per platform', () => {
  it('names the date and source, and says when it is stale', () => {
    expect(headline([snap({})], 'tiktok', '2026-01-12')).toEqual({ value: '500', note: 'Jan 10, 2026 · TikTok Studio', stale: false })
    expect(headline([snap({})], 'tiktok', '2026-02-12').stale).toBe(true)
    expect(headline([], 'x', '2026-01-12')).toEqual({ value: null, note: 'No snapshot yet', stale: false })
  })
  it('shows both counts when two readings disagree, and keeps "about" and a vague date', () => {
    const two = [snap({ id: 'a', reading: 'on the profile' }), snap({ id: 'b', count: 505, reading: 'in insights' })]
    expect(headline(two, 'tiktok', '2026-01-12')).toMatchObject({ value: '500 / 505', note: 'Jan 10, 2026 · 500 on the profile, 505 in insights' })
    expect(periodChange(two, 'tiktok', '2026-01-01', '2026-01-31')).toBeNull()
    expect(periodChange([snap({ id: 'c', date: '2026-01-02', count: 490 }), ...two, snap({ id: 'd', date: '2026-01-20', count: 510 })], 'tiktok', '2026-01-01', '2026-01-31')?.net).toBe(20)
    expect(headline([snap({ platform: 'x', approx: true, dateLabel: 'January 2026' })], 'x', '2026-03-01')).toMatchObject({ value: 'about 500', note: 'January 2026 · TikTok Studio', stale: true })
  })
  it('a newer private snapshot replaces an older one on Overview, and Audience repeats its figures as displayed', () => {
    setPrivateData({ snapshots: [snap({ periods: [{ label: '28 days', from: '2025-12-13', to: '2026-01-09', values: { Views: '9.9K' } }] })] })
    resetAll({ ...real(), snapshots: [snap({ id: 'old', date: '2025-11-01', count: 300 })] })
    render(<Overview />)
    expect(within(screen.getByRole('listitem', { name: 'TikTok' })).getByText('500')).toBeTruthy()
    expect(within(screen.getByRole('listitem', { name: 'X' })).getByText('UNKNOWN')).toBeTruthy()
    expect(screen.queryByText('300')).toBeNull()
    cleanup()
    render(<AudienceGrowth />)
    expect(screen.getByText('9.9K')).toBeTruthy()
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
    await waitFor(() => expect(markScript).toHaveBeenCalledWith('slate.md#0', 'r1', 'approved'))
    expect(getState()).toBe(before)
  })
})
