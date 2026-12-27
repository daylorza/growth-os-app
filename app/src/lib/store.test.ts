// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EndpointState } from './remote'
import { createBlankSeed } from './seed'
import { act, getState, initStore, update } from './store'
import type { Profile } from './types'

function endpointState(creatorName = 'Creator'): EndpointState {
  const profile: Profile = {
    creatorName,
    brandName: 'Studio',
    company: 'Studio Inc',
    projectName: 'Growth',
    handles: { tiktok: '@creator', x: '@creator', threads: '@creator' },
    agents: {
      analyst: { name: 'Analyst', role: 'Analytics' },
      creative: { name: 'Creative', role: 'Creative' },
    },
    sample: false,
  }
  const seed = createBlankSeed(profile, '2026-11-08')
  return {
    initialized: true,
    profile,
    brief: seed.brief,
    settings: seed.settings,
    content: [],
    engagements: [],
    keywords: [],
    resources: [],
    snapshots: [],
    experiments: [],
    reports: [],
    leads: [],
    tasks: [],
    checkins: [],
    handoffs: [],
    coupons: [],
    redemptions: [],
    deliveries: [],
    drafts: seed.drafts,
    tiktokVault: null,
  }
}

describe('endpoint store flush', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('continues saving edits after an action runs with no pending edits', async () => {
    vi.useFakeTimers()
    let serverState = endpointState('Creator')
    const requests: { method: string; url: string; body?: unknown }[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        const body = init?.body ? JSON.parse(String(init.body)) : undefined
        requests.push({ method, url, body })
        if (method === 'PUT' && url === '/api/profile') {
          serverState = { ...serverState, profile: body }
          return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        if (method === 'GET' && url === '/api/state') {
          return new Response(JSON.stringify(serverState), { status: 200, headers: { 'content-type': 'application/json', etag: 'W/"1"' } })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )

    initStore({ mode: 'endpoint', state: serverState, today: '2026-11-08' })

    // Run an action when there are no pending local edits (empty flush).
    expect(await act('/api/handoffs/H-1/ack', {})).toBeNull()
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['POST /api/handoffs/H-1/ack', 'GET /api/state'])

    // Subsequent edit must still flush after the debounce delay.
    update((s) => ({ ...s, profile: { ...s.profile, creatorName: 'Updated Creator' } }))
    await vi.advanceTimersByTimeAsync(700)

    expect(requests.some((r) => r.method === 'PUT' && r.url === '/api/profile' && (r.body as Profile).creatorName === 'Updated Creator')).toBe(true)
    expect(getState().profile.creatorName).toBe('Updated Creator')

    // Following action must succeed rather than thinking an edit is still saving.
    expect(await act('/api/handoffs/H-2/ack', {})).toBeNull()
  })

  it('clears pending state on a no-op edit and still saves later edits', async () => {
    vi.useFakeTimers()
    let serverState = endpointState('Creator')
    const requests: { method: string; url: string }[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        requests.push({ method, url })
        if (method === 'PUT' && url === '/api/profile') serverState = { ...serverState, profile: JSON.parse(String(init?.body)) }
        return new Response(JSON.stringify(url === '/api/state' ? serverState : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )

    initStore({ mode: 'endpoint', state: serverState, today: '2026-11-08' })

    // Edit and revert before the timer fires -> diff() is empty.
    update((s) => ({ ...s, profile: { ...s.profile, creatorName: 'Temp' } }))
    update((s) => ({ ...s, profile: { ...s.profile, creatorName: 'Creator' } }))
    await vi.advanceTimersByTimeAsync(700)
    expect(requests).toEqual([])

    // Real edit afterwards must still flush.
    update((s) => ({ ...s, profile: { ...s.profile, creatorName: 'Final' } }))
    await vi.advanceTimersByTimeAsync(700)
    expect(requests).toEqual([{ method: 'PUT', url: '/api/profile' }])
  })
})
