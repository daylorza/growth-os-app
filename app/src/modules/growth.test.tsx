// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Shell from '../components/Shell'
import { done, firstOpen, startItem } from '../lib/pipeline'
import { diff } from '../lib/remote'
import { blankContent, createBlankSeed, createSampleSeed, SAMPLE_PROFILE } from '../lib/seed'
import { sinceYesterday } from '../lib/since'
import { getState, patch, resetAll } from '../lib/store'
import { emptySnapshot } from '../lib/tiktok'
import type { AppState, ContentItem, PublishTarget } from '../lib/types'
import { waitingOn } from '../lib/waiting'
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
    const id = startItem('threads')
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
})

describe('the queue', () => {
  it('approves one platform version from the list, after a confirm', () => {
    resetAll(real({ content: [item({ status: 'needs_review', targets: [target(), target({ platform: 'x', caption: '' })] })] }))
    render(<ContentStudio />)
    const rows = within(screen.getByRole('list', { name: 'Content queue' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[1]).queryByRole('button', { name: /^Approve/ })).toBeNull()
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Approve Post for Threads' }))
    expect(getState().content[0].targets![0].status).toBe('draft')
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Confirm' }))
    expect(getState().content[0]).toMatchObject({ approval: 'approved', targets: [{ status: 'approved' }, { platform: 'x', status: 'draft' }] })
  })
  it('offers to finish a version Buffer could not take yet', () => {
    resetAll(real({ content: [item({ status: 'needs_review', targets: [target({ platform: 'tiktok' })] })] }))
    render(<ContentStudio />)
    expect(screen.getByRole('button', { name: 'Finish it' }).title).toMatch(/TikTok needs a video/)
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
    render(<Overview />)
    expect(screen.getAllByText('UNKNOWN')).toHaveLength(3)
    expect(screen.getByText("Nothing is waiting. You're clear.")).toBeTruthy()
  })

  it('never reports an old day as news', () => {
    const daily = Array.from({ length: 28 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, views: 10, profileViews: 1, likes: 1, comments: 0, shares: 0, at: '', file: '' }))
    const tk = { ...emptySnapshot(), daily }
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
  it('opens the waiting list, and never claims an agent is online', () => {
    resetAll(createSampleSeed())
    render(<Shell>x</Shell>)
    fireEvent.click(screen.getByRole('button', { name: /^Waiting on you: \d+/ }))
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Reply targets' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    fireEvent.change(screen.getByLabelText('Search everything'), { target: { value: 'fridge' } })
    expect(within(screen.getByRole('dialog')).getAllByRole('link').length).toBeGreaterThan(0)
    expect(screen.queryByText(/online/i)).toBeNull()
  })
})
