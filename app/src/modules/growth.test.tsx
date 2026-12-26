// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shell from '../components/Shell'
import { velocity } from '../lib/audience'
import { done, firstOpen, startItem } from '../lib/pipeline'
import { diff } from '../lib/remote'
import { blankContent, createBlankSeed, createSampleSeed, SAMPLE_PROFILE } from '../lib/seed'
import { sinceYesterday } from '../lib/since'
import { getState, patch, resetAll } from '../lib/store'
import { emptySnapshot } from '../lib/tiktok'
import type { AppState, ContentItem, PublishTarget } from '../lib/types'
import { waitingOn } from '../lib/waiting'
import { weekSlots } from '../lib/week'
import ContentStudio from './ContentStudio'
import EngagementHub from './EngagementHub'
import Overview from './Overview'

let query = ''
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(query) }))
Element.prototype.scrollIntoView = () => undefined

const real = (over: Partial<AppState> = {}): AppState => ({ ...createBlankSeed({ ...SAMPLE_PROFILE, sample: false, creatorName: 'Sam' }), ...over })
const target = (over: Partial<PublishTarget> = {}): PublishTarget => ({ platform: 'threads', caption: 'Hello', scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), status: 'draft', bufferPostId: '', liveUrl: '', error: '', ...over })
const item = (over: Partial<ContentItem> = {}): ContentItem => ({ ...blankContent('C-001', '2026-01-01'), title: 'Post', ...over })

afterEach(() => {
  cleanup()
  query = ''
})

describe('waiting on the creator', () => {
  it('lists everything that needs a yes, and nothing an agent or Buffer has', () => {
    const s = real({
      content: [
        item({ id: 'C-1', status: 'needs_review' }),
        item({ id: 'C-2', status: 'approved', approval: 'approved', targets: [target(), target({ platform: 'x', status: 'failed', error: 'No media' })] }),
        item({ id: 'C-3', status: 'draft', approval: 'changes_requested' }),
        item({ id: 'C-4', status: 'scheduled', approval: 'approved', targets: [target({ status: 'scheduled' })] }),
        item({ id: 'C-5', status: 'idea' }),
      ],
      deliveries: [{ id: 'DL-1', campaignId: 'K-1', keyword: 'AGENT', engagementId: 'E-1', platform: 'threads', recipient: '@a', postUrl: '', text: '', status: 'issued', issuedAt: '2026-01-01T00:00:00Z', resultAt: '', note: '' }],
    })
    expect(waitingOn(s, Date.now()).map((w) => `${w.kind} ${w.key}`)).toEqual(['failed C-2-x', 'content C-1', 'version C-2-threads', 'delivery DL-1'])
  })
})

describe('the pipeline', () => {
  it('knows which step is next from the item alone', () => {
    const c = item({ objective: 'x', leadHook: 'opinion', hookOpinion: 'Hot take', talkingPoints: '1' })
    expect(firstOpen(item({ title: '' }))).toBe('Brief')
    expect(firstOpen(c)).toBe('Captions')
    expect(firstOpen({ ...c, targets: [target()] })).toBe('Approve')
    expect(firstOpen({ ...c, approval: 'approved', targets: [target({ status: 'approved' })] })).toBe('Live')
    expect(done({ ...c, approval: 'approved', targets: [target({ status: 'sent' }), target({ platform: 'x', status: 'failed' })] }).Live).toBe(false)
  })

  it('goes from an idea to an approved platform version on one screen', () => {
    resetAll(real({ content: [] }))
    query = 'run=C-001'
    const id = startItem('threads', null)
    expect(id).toBe('C-001')
    render(<ContentStudio />)
    const p = within(screen.getByRole('region', { name: /^Pipeline for/ }))
    const type = (label: string, value: string) => fireEvent.change(p.getByLabelText(label), { target: { value } })
    const next = () => fireEvent.click(p.getByRole('button', { name: /^Next:/ }))
    type('Idea', 'One prompt, one week')
    type('What it should do', 'Earn follows')
    next()
    type('outcome hook', 'Watch this.')
    next()
    type('Script or talking points', '1. Show it')
    next()
    fireEvent.click(p.getByRole('button', { name: 'Threads' }))
    type('Threads caption', 'One prompt planned my week.')
    next()
    fireEvent.click(p.getByRole('button', { name: 'Approve Threads' }))
    expect(getState().content[0].approval).toBe('pending')
    fireEvent.click(p.getByRole('button', { name: 'Confirm' }))
    expect(getState().content[0]).toMatchObject({ approval: 'approved', status: 'approved', leadHook: 'outcome', targets: [{ platform: 'threads', status: 'approved', caption: 'One prompt planned my week.' }] })
  })

  it('will not approve a TikTok without a video', () => {
    resetAll(real({ content: [item({ status: 'needs_review', objective: 'x', leadHook: 'opinion', hookOpinion: 'y', talkingPoints: 'z', targets: [target({ platform: 'tiktok' })] })] }))
    query = 'run=C-001'
    render(<ContentStudio />)
    expect(screen.queryByRole('button', { name: 'Approve TikTok' })).toBeNull()
    expect(screen.getByText(/TikTok needs a video/)).toBeTruthy()
  })

  it('starts the next brief from the best measured post', () => {
    resetAll(createSampleSeed())
    render(<ContentStudio />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this brief' })[2])
    const made = getState().content.at(-1)!
    expect(made).toMatchObject({ leadHook: 'outcome', learnedFrom: 'C-011 · threads · 7 days', status: 'idea', approval: 'pending' })
    expect(made.title).toMatch(/^Follow-up: /)
  })
})

describe('the inbox', () => {
  beforeEach(() => resetAll(createSampleSeed()))

  it('keeps reply targets apart from people who wrote in, and names the channel on every item', () => {
    render(<EngagementHub />)
    expect(screen.getAllByText('Comment reply', { selector: 'span' }).length).toBe(screen.getAllByRole('article').length)
    expect(screen.queryByText(/found by/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Reply targets/ }))
    expect(screen.getByText('found by “applied to 100 jobs”')).toBeTruthy()
  })

  it('spaces approved replies out and flags a number nothing backs up', () => {
    render(<EngagementHub />)
    fireEvent.click(screen.getByRole('button', { name: /^Reply targets/ }))
    fireEvent.change(screen.getAllByLabelText('Draft reply in your voice')[0], { target: { value: 'I helped 4,300 people with this.' } })
    expect(screen.getByText(/Number with no source: 4,300/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /^Approve reply/ })[0])
    fireEvent.click(screen.getAllByRole('button', { name: /^Approve reply/ })[0])
    const slots = getState().engagements.filter((e) => e.status === 'approved').map((e) => Date.parse(e.sendAfter!)).sort((a, b) => a - b)
    expect(slots).toHaveLength(2)
    expect(slots[1] - slots[0]).toBe(12 * 60_000)
  })

  it('auto-send needs the server, and an edit never carries the switch', () => {
    render(<EngagementHub />)
    const region = screen.getByRole('region', { name: 'Auto-send for PLAN', hidden: true })
    expect((within(region).getByRole('button', { name: 'Read the DM and switch on', hidden: true }) as HTMLButtonElement).disabled).toBe(true)
    const before = getState()
    patch('keywords', 'K-010', { autoSend: true, autoSendText: 'x', cta: 'New' })
    expect(diff(before, getState())).toEqual([{ method: 'PATCH', path: '/api/keywords/K-010', body: { cta: 'New' } }])
  })
})

describe('Overview', () => {
  it('says UNKNOWN for a workspace without data, and never zero', () => {
    resetAll(real())
    expect(velocity('x', [], emptySnapshot(), '2026-01-01', 1000)).toMatchObject({ followers: null, views28d: null, engagementRate: null, net: null, progress: null })
    render(<Overview />)
    const instrument = within(screen.getByRole('region', { name: 'Audience velocity, TikTok' }))
    expect(instrument.getAllByText('UNKNOWN').length).toBe(5)
    expect(instrument.getByRole('img', { name: 'Progress to 1,000 TikTok followers: unknown' })).toBeTruthy()
    expect(screen.getByText("Nothing is waiting. You're clear.")).toBeTruthy()
  })

  it('shows one platform at a time and switches between them', () => {
    resetAll(createSampleSeed())
    render(<Overview />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Platform' })).getByRole('button', { name: 'X' }))
    expect(screen.getByRole('region', { name: 'Audience velocity, X' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: 'Platform' })).getByRole('button', { name: 'Threads' }))
    expect(screen.getByRole('region', { name: 'Audience velocity, Threads' })).toBeTruthy()
  })

  it('puts a multi-platform item in the week once per version', () => {
    const at = new Date(2026, 0, 6, 9).toISOString()
    const s = real({ content: [item({ status: 'scheduled', approval: 'approved', targets: [target({ scheduledAt: at, status: 'scheduled' }), target({ platform: 'x', scheduledAt: at })] })] })
    expect(weekSlots(s, '2026-01-05', 'all').map((x) => [x.platform, x.date, x.state])).toEqual([['threads', '2026-01-06', 'Buffer queued'], ['x', '2026-01-06', 'Ready for Sam']])
    expect(weekSlots(s, '2026-01-05', 'x')).toHaveLength(1)
  })

  it('dates old numbers and never reports an old day as news', () => {
    const daily = Array.from({ length: 28 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, views: 10, profileViews: 1, likes: 1, comments: 0, shares: 0, at: '', file: '' }))
    const tk = { ...emptySnapshot(), daily }
    const snaps = ['2026-01-02', '2026-01-28'].map((date, i) => ({ id: `S-${i}`, platform: 'tiktok' as const, date, count: 100 + i * 20, source: 'export', verified: true }))
    expect(velocity('tiktok', snaps, tk, '2026-03-20', 1000)).toMatchObject({ views28d: 280, viewsTo: 'Jan 28', net: 20, netTo: 'Jan 28' })
    const old = sinceYesterday(real(), tk, Date.parse('2026-03-20T12:00:00'), 'all')
    expect(old.map((x) => x.key)).toEqual(['tiktok-stale'])
    expect(sinceYesterday(real(), tk, Date.parse('2026-01-29T12:00:00'), 'all').map((x) => x.key)).toEqual(['tiktok-views'])
  })

  it('reports only what came in since yesterday', () => {
    const now = Date.now()
    const s = real({ redemptions: [{ id: 'RD-1', couponId: 'CO-1', code: 'EP1', contentItemId: 'C-1', customer: '', amount: 'UNKNOWN', currency: '', at: new Date(now - 3_600_000).toISOString(), source: '', leadId: 'L-1' }, { id: 'RD-2', couponId: 'CO-1', code: 'OLD', contentItemId: 'C-1', customer: '', amount: 5, currency: 'USD', at: '2020-01-01T00:00:00Z', source: '', leadId: '' }] })
    expect(sinceYesterday(s, emptySnapshot(), now, 'all').map((x) => x.title)).toEqual(['EP1 redeemed'])
  })
})

describe('Shell', () => {
  it('pins the Buffer gate, opens the waiting list, and never claims an agent is online', () => {
    resetAll(createSampleSeed())
    render(<Shell>x</Shell>)
    expect(screen.getByText(/need your approval/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Waiting on you: \d+/ }))
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Reply targets' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    fireEvent.change(screen.getByLabelText('Search everything'), { target: { value: 'fridge' } })
    expect(within(screen.getByRole('dialog')).getAllByRole('link').length).toBeGreaterThan(0)
    expect(screen.queryByText(/online/i)).toBeNull()
  })
})
