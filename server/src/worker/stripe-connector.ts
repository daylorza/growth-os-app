/**
 * Read-only Stripe connector: finds paid checkouts that used one of the creator's coupon codes and records each as a
 * redemption, which opens a lead. Growth OS is on a private network, so Stripe cannot call it; this asks Stripe instead.
 * The only Stripe call is GET /v1/checkout/sessions. test/draft-only.spec.ts pins that.
 *
 *   node dist/worker/stripe-connector.js pull    record redemptions from the last STRIPE_LOOKBACK_DAYS days
 *
 * Env: STRIPE_RESTRICTED_KEY (a restricted key with read access to Checkout Sessions, Coupons and Promotion Codes, host
 * only), STRIPE_LOOKBACK_DAYS (default 7), GROWTH_OS_API (default http://127.0.0.1:8767), GROWTH_OS_CREATOR_KEY.
 * The key is never printed.
 */
import type { Coupon, CreateRedemptionDto, Redemption } from '@growth-os/contracts'
import { workerFetch } from './http'

const SESSIONS = 'https://api.stripe.com/v1/checkout/sessions'
const MAX_PAGES = 10
const DAY = 86_400_000
/** Currencies Stripe already counts in whole units; the rest are in hundredths (or thousandths). */
const WHOLE = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'])
const THOUSANDTHS = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd'])

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

export interface Session {
  id: string
  created: number
  amount_total: number | null
  currency: string | null
  payment_status: string
  livemode?: boolean
  customer_details?: { email?: string | null } | null
  discounts?: { promotion_code?: { code?: string } | string | null }[] | null
}

const env = (k: string) => {
  const v = process.env[k]?.trim()
  if (!v) throw new Error(`${k} is required.`)
  return v
}

async function json(res: Awaited<ReturnType<Fetch>>) {
  const text = await res.text()
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return { error: { message: `HTTP ${res.status}` } }
  }
}

/** A live checkout that went through. Test-mode sessions earn no credit. */
const counts = (s: Session) => s.livemode === true && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required')

export async function paidSessions(f: Fetch, since: number) {
  const out: Session[] = []
  let after = ''
  for (let i = 0; i < MAX_PAGES; i++) {
    const q = new URLSearchParams({ limit: '100', status: 'complete', 'created[gte]': String(Math.floor(since / 1000)), 'expand[]': 'data.discounts.promotion_code', ...(after ? { starting_after: after } : {}) })
    const res = await f(`${SESSIONS}?${q}`, { headers: { authorization: `Bearer ${env('STRIPE_RESTRICTED_KEY')}` } })
    const b = (await json(res)) as { data?: Session[]; has_more?: boolean; error?: { message?: string } }
    if (!res.ok || !b.data) throw new Error(`Stripe: ${b.error?.message ?? `HTTP ${res.status}`}`)
    out.push(...b.data)
    if (!b.has_more || !b.data.length) return { sessions: out.filter(counts), complete: true }
    after = b.data.at(-1)!.id
  }
  return { sessions: out.filter(counts), complete: false }
}

/** A session's redemption, or null when it used no promotion code. An amount Stripe did not report is UNKNOWN. */
export function redemptionFrom(s: Session): CreateRedemptionDto | null {
  const code = (s.discounts ?? []).map((d) => (typeof d.promotion_code === 'object' ? d.promotion_code?.code : undefined)).find(Boolean)
  if (!code) return null
  const currency = (s.currency ?? '').toLowerCase()
  const amount = s.amount_total == null || !currency ? 'UNKNOWN' : s.amount_total / (WHOLE.has(currency) ? 1 : THOUSANDTHS.has(currency) ? 1000 : 100)
  return { code: code.toUpperCase(), customer: s.customer_details?.email ?? '', amount, currency: currency.toUpperCase(), at: new Date(s.created * 1000).toISOString(), source: 'Stripe checkout', externalId: s.id }
}

async function api(f: Fetch, path: string, init: { method?: string; body?: unknown } = {}) {
  const base = (process.env.GROWTH_OS_API ?? 'http://127.0.0.1:8767').replace(/\/$/, '')
  return f(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${env('GROWTH_OS_CREATOR_KEY')}`, 'content-type': 'application/json', 'x-growth-source': 'stripe connector' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

export async function pull(f: Fetch = workerFetch as unknown as Fetch, now = Date.now()) {
  const [c, r] = await Promise.all([api(f, '/api/coupons'), api(f, '/api/redemptions')])
  if (!c.ok || !r.ok) throw new Error(`Could not read coupons and redemptions: HTTP ${c.status}, ${r.status}`)
  const codes = new Set(((await json(c)) as unknown as Coupon[]).map((x) => x.code))
  const done = new Set(((await json(r)) as unknown as Redemption[]).filter((x) => x.leadId).map((x) => x.externalId))
  const days = Math.max(1, Number(process.env.STRIPE_LOOKBACK_DAYS) || 7)
  const { sessions, complete } = await paidSessions(f, now - days * DAY)
  const out = { checked: sessions.length, recorded: 0, otherCodes: 0, problems: complete ? [] : [`Stripe has more than ${MAX_PAGES * 100} checkouts in this window; the oldest were not read. Lower STRIPE_LOOKBACK_DAYS.`] as string[] }
  for (const s of sessions) {
    const body = redemptionFrom(s)
    if (!body || done.has(s.id)) continue
    if (!codes.has(body.code)) {
      out.otherCodes++
      continue
    }
    const saved = await api(f, '/api/redemptions', { method: 'POST', body })
    if (saved.ok) out.recorded++
    else out.problems.push(`${s.id}: could not record the redemption: HTTP ${saved.status} ${(await saved.text()).slice(0, 200)}`)
  }
  return out
}

if (require.main === module) {
  if (process.argv[2] !== 'pull') {
    console.error('Usage: stripe-connector pull')
    process.exit(1)
  }
  pull().then(
    (r) => {
      console.log(JSON.stringify(r))
      if (r.problems.length) process.exitCode = 1
    },
    (e: Error) => {
      console.error(e.message)
      process.exit(1)
    },
  )
}
