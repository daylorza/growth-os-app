// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSampleSeed } from '../lib/seed'
import { getState, resetAll } from '../lib/store'
import BrandRevenue from '../modules/BrandRevenue'
import EngagementHub from '../modules/EngagementHub'
import Overview from '../modules/Overview'
import Settings from '../modules/Settings'

beforeEach(() => resetAll(createSampleSeed('2026-12-24')))
afterEach(cleanup)

describe('Growth Engine UI workflows', () => {
  it('Overview renders Mission Control panels wired to live state and honest UNKNOWN values', () => {
    render(<Overview />)
    expect(screen.getByRole('heading', { name: /Mission Control/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Audience Velocity/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Content Engine/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Viral Hook Analytics/i })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Waiting on/i })).toBeTruthy()
    // Platform filter pills toggle cleanly without crashing or summing platforms.
    const threadsBtn = screen.getByRole('button', { name: 'Threads' })
    fireEvent.click(threadsBtn)
    expect(threadsBtn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByText('UNKNOWN').length).toBeGreaterThan(0)
  })

  it('Reply Engine adds a Threads discovery target, grounds a draft, and staggers approved replies', () => {
    render(<EngagementHub />)
    fireEvent.change(screen.getByLabelText('Threads handle'), { target: { value: '@fresh_builder' } })
    fireEvent.change(screen.getByLabelText('Their post'), { target: { value: 'I applied to 100 jobs and got zero callbacks' } })
    fireEvent.click(screen.getByRole('button', { name: /Add discovery target/i }))
    expect(getState().discoveryTargets.some((d) => d.author === '@fresh_builder')).toBe(true)

    const groundButtons = screen.getAllByRole('button', { name: /Ground in resources/i })
    fireEvent.click(groundButtons.at(-1)!)
    const target = getState().discoveryTargets.find((d) => d.author === '@fresh_builder')!
    expect(target.status).toBe('drafted')
    expect(target.draftText).toContain('fresh_builder')

    const approveButtons = screen.getAllByRole('button', { name: /^Approve \(/ })
    fireEvent.click(approveButtons.at(-1)!)
    fireEvent.click(screen.getByRole('button', { name: /Run stagger queue/i }))
    const queued = getState().discoveryTargets.find((d) => d.author === '@fresh_builder')!
    expect(queued.status).toBe('queued')
    expect(queued.staggerBatch).toBe(1)
    expect(queued.staggerSlotAt).toMatch(/^\d{4}-/)
  })

  it('Coupon tracking logs a redemption and automatically creates a linked lead record', () => {
    render(<BrandRevenue />)
    const beforeLeads = getState().leads.length
    fireEvent.change(screen.getByLabelText('Customer handle / name'), { target: { value: '@revamp_buyer' } })
    fireEvent.change(screen.getByLabelText('Amount paid ($)'), { target: { value: '250' } })
    fireEvent.change(screen.getByLabelText('Stripe session ID (evidence)'), { target: { value: 'cs_test_001' } })
    fireEvent.click(screen.getByRole('button', { name: /Log redemption & create lead/i }))

    const st = getState()
    expect(st.leads.length).toBe(beforeLeads + 1)
    expect(st.couponRedemptions).toHaveLength(1)
    expect(st.coupons.find((c) => c.code === 'REVAMP01')?.redemptionCount).toBe(1)
    expect(st.leads.at(-1)?.handle).toBe('@revamp_buyer')
    expect(st.leads.at(-1)?.attributedRevenue).toBe(250)
  })

  it('Settings allows adding a multi-tenant Med Spa client workspace from a template', () => {
    render(<Settings />)
    fireEvent.click(screen.getByRole('button', { name: /\+ Med Spa Template/i }))
    const tenant = getState().tenants.find((t) => t.id === 'glow-medspa')
    expect(tenant).toBeTruthy()
    expect(tenant?.approvalGate.requireCreatorApproval).toBe(true)
    expect(tenant?.dbName).toBe('growth_os_glow_medspa')
  })
})
