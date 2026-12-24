// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeHookAnalytics } from '../lib/metrics'
import { createEmptySeed, createSampleSeed } from '../lib/seed'
import { enterSampleMode, exitSampleMode, getState, resetAll } from '../lib/store'
import BrandRevenue from '../modules/BrandRevenue'
import ContentIntelligence from '../modules/ContentIntelligence'
import EngagementHub from '../modules/EngagementHub'
import Overview from '../modules/Overview'
import Settings from '../modules/Settings'

beforeEach(() => resetAll(createEmptySeed('2026-12-24')))
afterEach(cleanup)

describe('Growth Engine Round Two UI & data accuracy', () => {
  it('defaults to an honest empty workspace (no Nova sample data) and collapses empty Overview panels to single quiet lines', () => {
    render(<Overview />)
    expect(screen.queryByText(/Nova/i)).toBeNull()
    expect(screen.queryByText(/Hook Score/i)).toBeNull()
    expect(screen.queryByText(/Viral Velocity/i)).toBeNull()
    expect(screen.queryByText(/Active & Syncing/i)).toBeNull()
    expect(screen.getByRole('heading', { name: /Audience Velocity/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Waiting on/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Content Engine Queue/i })).toBeTruthy()
    expect(screen.getByText(/UNKNOWN — no snapshot or platform export recorded/i)).toBeTruthy()
    expect(screen.getByText(/0 items waiting · Clear/i)).toBeTruthy()
    expect(screen.getByText(/0 posts queued · Empty/i)).toBeTruthy()
  })

  it('shows BUFFER QUEUED only when Buffer confirms bufferPostId and displays named sources under numbers', () => {
    const empty = createEmptySeed('2026-12-24')
    resetAll({
      ...empty,
      snapshots: [
        { id: 'S-1', platform: 'tiktok', date: '2026-12-20', count: 412, source: 'TikTok Studio export', verified: true },
      ],
      content: [
        {
          ...createSampleSeed('2026-12-24').content[0],
          id: 'C-10',
          title: 'Confirmed in Buffer',
          demo: false,
          status: 'scheduled',
          approval: 'approved',
          targets: [
            {
              platform: 'tiktok',
              caption: 'Confirmed',
              scheduledAt: '2026-12-26T18:00:00.000Z',
              status: 'scheduled',
              bufferPostId: 'bp-999',
              liveUrl: '',
              error: '',
            },
          ],
        },
        {
          ...createSampleSeed('2026-12-24').content[1],
          id: 'C-11',
          title: 'Approved only, not yet in Buffer',
          demo: false,
          status: 'approved',
          approval: 'approved',
          targets: [
            {
              platform: 'tiktok',
              caption: 'Pending send',
              scheduledAt: '2026-12-27T18:00:00.000Z',
              status: 'approved',
              bufferPostId: '',
              liveUrl: '',
              error: '',
            },
          ],
        },
      ],
    })
    render(<Overview />)
    expect(screen.getByText('412')).toBeTruthy()
    expect(screen.getByText(/TikTok Studio export/i)).toBeTruthy()
    expect(screen.getByText('BUFFER QUEUED')).toBeTruthy()
    expect(screen.getByText('APPROVED · SENDING TO BUFFER')).toBeTruthy()
  })

  it('Reply Engine drafts person-first replies with ZERO links and shows "No sender connected" right at the keyword auto-send switch', () => {
    resetAll(createSampleSeed('2026-12-24'))
    render(<EngagementHub />)
    // No sender connected badge right at the keyword switch.
    expect(screen.getAllByText(/No sender connected/i).length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('Threads handle'), { target: { value: '@fresh_builder' } })
    fireEvent.change(screen.getByLabelText('Their post'), { target: { value: 'I applied to 100 jobs and got zero callbacks' } })
    fireEvent.click(screen.getByRole('button', { name: /Add discovery target/i }))

    const draftButtons = screen.getAllByRole('button', { name: /Draft person-first reply/i })
    fireEvent.click(draftButtons.at(-1)!)
    const target = getState().discoveryTargets.find((d) => d.author === '@fresh_builder')!
    expect(target.status).toBe('drafted')
    expect(target.draftText).toContain('fresh_builder')
    // Must never contain any URL!
    expect(target.draftText).not.toMatch(/https?:\/\/|www\./i)

    const approveButtons = screen.getAllByRole('button', { name: /^Approve \(/ })
    fireEvent.click(approveButtons.at(-1)!)
    fireEvent.click(screen.getByRole('button', { name: /Run stagger queue/i }))
    const queued = getState().discoveryTargets.find((d) => d.author === '@fresh_builder')!
    expect(queued.status).toBe('queued')
    expect(queued.staggerBatch).toBe(1)
  })

  it('Manual coupon redemption stays Pending Stripe verification and never creates attestation-only revenue leads', () => {
    resetAll(createSampleSeed('2026-12-24'))
    render(<BrandRevenue />)
    const beforeLeads = getState().leads.length
    fireEvent.change(screen.getByLabelText('Customer handle / name'), { target: { value: '@revamp_buyer' } })
    fireEvent.change(screen.getByLabelText('Stripe session ID (to match webhook)'), { target: { value: 'cs_test_001' } })
    fireEvent.click(screen.getByRole('button', { name: /Log pending redemption/i }))

    const st = getState()
    expect(st.leads.length).toBe(beforeLeads)
    expect(st.couponRedemptions).toHaveLength(1)
    expect(st.couponRedemptions[0].verificationStatus).toBe('pending_stripe_verification')
    expect(st.couponRedemptions[0].leadId).toBe('')
  })

  it('Settings shows plain opt-in automation status, Sample Mode toggle, and multi-tenant Med Spa template', () => {
    render(<Settings />)
    expect(screen.getByText(/Buffer Community Ingestion \(opt-in\)/i)).toBeTruthy()
    expect(screen.getByText(/Threads Discovery Sweeps \(opt-in\)/i)).toBeTruthy()
    expect(screen.getByText(/No sender connected/i)).toBeTruthy()

    // Explicit Sample Mode toggle enters and exits cleanly without losing real state.
    enterSampleMode()
    expect(getState().profile.sample).toBe(true)
    exitSampleMode()
    expect(getState().profile.sample).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /\+ Med Spa Template/i }))
    const tenant = getState().tenants.find((t) => t.id === 'glow-medspa')
    expect(tenant).toBeTruthy()
    expect(tenant?.approvalGate.requireCreatorApproval).toBe(true)
    expect(tenant?.dbName).toBe('growth_os_glow_medspa')
  })

  it('Hook analytics query enforces raw metrics only, no regex guessing, and 3-post minimum per format before naming a winner', () => {
    const base = createSampleSeed('2026-12-24').content[0]
    const makePost = (id: string, selectedHook: 'outcome' | 'curiosity' | undefined, views: number, likes: number, comments: number, shares: number) => ({
      ...base,
      id,
      title: 'Why does this work?',
      status: 'published' as const,
      approval: 'approved' as const,
      selectedHook,
      demo: false,
      metrics: { views, likes, comments, shares, source: 'TikTok Studio', measuredAt: '2026-12-20' },
    })

    // Untagged post + 2 outcome + 2 curiosity: below minimum -> winner is null, untagged is NOT regex-guessed.
    const below = computeHookAnalytics(
      [
        makePost('C-01', undefined, 9000, 500, 40, 60),
        makePost('C-02', 'outcome', 5000, 300, 50, 50),
        makePost('C-03', 'outcome', 4000, 240, 40, 40),
        makePost('C-04', 'curiosity', 3000, 60, 10, 20),
        makePost('C-05', 'curiosity', 2000, 40, 10, 10),
      ],
      'tiktok',
    )
    expect(below.winningKind).toBeNull()
    expect(below.untaggedCount).toBe(1)
    expect(below.winnerReason).toContain('outcome: 1 more')
    expect(below.winnerReason).toContain('curiosity: 1 more')

    // Adding the 3rd measured post to both formats names outcome as winner (8.0% ER vs 3.0% ER).
    const ready = computeHookAnalytics(
      [
        makePost('C-02', 'outcome', 5000, 300, 50, 50),
        makePost('C-03', 'outcome', 4000, 240, 40, 40),
        makePost('C-06', 'outcome', 6000, 360, 60, 60),
        makePost('C-04', 'curiosity', 3000, 60, 10, 20),
        makePost('C-05', 'curiosity', 2000, 40, 10, 10),
        makePost('C-07', 'curiosity', 2500, 50, 10, 15),
      ],
      'tiktok',
    )
    expect(ready.winningKind).toBe('outcome')
    expect(ready.byKind.find((k) => k.kind === 'outcome')?.avgEr).toBe(8)

    render(<ContentIntelligence />)
    expect(screen.getByText(/\(likes \+ comments \+ shares\) ÷ views × 100/i)).toBeTruthy()
  })
})
