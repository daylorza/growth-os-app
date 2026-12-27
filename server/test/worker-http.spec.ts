import { afterEach, describe, expect, it, vi } from 'vitest'
import { workerFetch } from '../src/worker/http'

describe('workerFetch retry policy', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('retries safe GET requests on transient 503 and timeout errors', async () => {
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls++
        if (calls === 1) return new Response('busy', { status: 503 })
        if (calls === 2) throw new DOMException('Timed out', 'TimeoutError')
        return new Response('ok', { status: 200 })
      }),
    )

    const res = await workerFetch('http://127.0.0.1:9/read', {}, 5000, 1)
    expect(res.status).toBe(200)
    expect(calls).toBe(3)
  })

  it('never retries POST requests by default on timeout or 504 (protects mutations and rotating token refreshes)', async () => {
    let timeoutCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        timeoutCalls++
        throw new DOMException('Timed out', 'TimeoutError')
      }),
    )
    await expect(workerFetch('http://127.0.0.1:9/token', { method: 'POST', body: 'grant_type=refresh_token' }, 5000, 1)).rejects.toThrow(/Timed out/)
    expect(timeoutCalls).toBe(1)

    let gatewayCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        gatewayCalls++
        return new Response('gateway timeout', { status: 504 })
      }),
    )
    const res = await workerFetch('http://127.0.0.1:9/mutate', { method: 'POST', body: '{}' }, 5000, 1)
    expect(res.status).toBe(504)
    expect(gatewayCalls).toBe(1)
  })

  it('respects explicit retry opt-in for idempotent POSTs and opt-out for GETs', async () => {
    let postCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        postCalls++
        if (postCalls === 1) return new Response('busy', { status: 503 })
        return new Response('ok', { status: 200 })
      }),
    )
    const postRes = await workerFetch('http://127.0.0.1:9/dispatch', { method: 'POST', retry: true }, 5000, 1)
    expect(postRes.status).toBe(200)
    expect(postCalls).toBe(2)

    let getCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        getCalls++
        return new Response('busy', { status: 503 })
      }),
    )
    const getRes = await workerFetch('http://127.0.0.1:9/refresh', { retry: false }, 5000, 1)
    expect(getRes.status).toBe(503)
    expect(getCalls).toBe(1)
  })
})
