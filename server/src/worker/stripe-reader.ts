import type { ContentItem, Lead } from '@growth-os/contracts'

interface Checkout {
  id: string
  status: string
  payment_status: string
  livemode: boolean
  discounts?: { promotion_code?: { code: string } | null }[] | null
}

export async function verifyCheckout(id: string, code: string) {
  const key = process.env.STRIPE_READ_KEY?.trim()
  if (!key) throw new Error('Stripe not configured')
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(id)}?expand[]=discounts.promotion_code`, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { authorization: `Bearer ${key}`, 'Stripe-Version': '2025-01-27.acacia' },
  })
  if (response.status === 404) return false
  if (!response.ok) throw new Error('Checkout unavailable')
  const session = await response.json() as Checkout
  return paidCheckout(session, [code])?.checkoutId === id
}

export function paidCheckout(session: Checkout, codes: string[]) {
  if (!session.livemode || session.status !== 'complete' || session.payment_status !== 'paid') return
  const couponCode = session.discounts?.[0]?.promotion_code?.code?.toUpperCase()
  if (!couponCode || !codes.includes(couponCode)) return
  return { checkoutId: session.id, couponCode }
}

/** Host-only pull: no public webhook, checkout mutation or inference about revenue. */
export async function pullCheckouts(request = fetch) {
  const { STRIPE_READ_KEY, GROWTH_OS_CREATOR_KEY, GROWTH_OS_API = 'http://127.0.0.1:8767' } = process.env
  if (!STRIPE_READ_KEY || !GROWTH_OS_CREATOR_KEY) throw new Error('Missing Stripe read key or creator credential.')
  const api = async (path: string, body?: object) => {
    const r = await request(`${GROWTH_OS_API}/api/${path}`, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), redirect: 'error',
      headers: { authorization: `Bearer ${GROWTH_OS_CREATOR_KEY}`, 'content-type': 'application/json', 'x-growth-source': 'Stripe reader' },
    })
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
    return r.json()
  }
  const content = await api('content') as ContentItem[]
  const codes = content.flatMap(c => c.couponCode && !c.demo ? [c.couponCode] : [])
  const seen = new Set((await api('leads') as Lead[]).map(l => l.checkoutId))
  const query = new URLSearchParams({ limit: '100', status: 'complete', 'created[gte]': String(Math.floor(Date.now() / 1000) - 30 * 86400), 'expand[]': 'data.discounts.promotion_code' })
  let added = 0
  while (codes.length) {
    const response = await request(`https://api.stripe.com/v1/checkout/sessions?${query}`, {
      method: 'GET', redirect: 'error', headers: { authorization: `Bearer ${STRIPE_READ_KEY}`, 'Stripe-Version': '2025-01-27.acacia' },
    })
    if (!response.ok) throw new Error(`Checkout read: HTTP ${response.status}`)
    const page = await response.json() as { data: Checkout[]; has_more: boolean }
    for (const session of page.data) {
      const lead = paidCheckout(session, codes)
      if (!lead || seen.has(session.id)) continue
      await api('leads', lead)
      seen.add(session.id)
      added++
    }
    if (!page.has_more || !page.data.length) break
    query.set('starting_after', page.data.at(-1)!.id)
  }
  return { added }
}

if (require.main === module) pullCheckouts().then(console.log, (error: Error) => {
  console.error(error.message)
  process.exitCode = 1
})
