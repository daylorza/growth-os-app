/**
 * Scheduler for the agent loop (run by systemd timers on the host). It contains no LLM call and no
 * social-platform call: it only asks the endpoint to dispatch events, and the endpoint wakes the agents.
 *
 *   node dist/worker/dispatch-worker.js daily     daily_audit to the analyst (idempotent per day)
 *   node dist/worker/dispatch-worker.js measure   measure_request 24h, 72h and 7 days after a post is published
 *   node dist/worker/dispatch-worker.js x         x_refresh to the analyst (idempotent per 4-hour UTC window)
 *   node dist/worker/dispatch-worker.js weekly    weekly_refresh to the creative agent: TikTok and Threads (idempotent per week)
 *   node dist/worker/dispatch-worker.js sweep     engagement_sweep to the creative agent: TikTok, Threads and Instagram into the queue (per 4-hour UTC window)
 *   node dist/worker/dispatch-worker.js discover  target_discovery to the creative agent: fresh Threads targets (idempotent per day)
 *
 * Env: GROWTH_OS_API (default http://127.0.0.1:8767), GROWTH_OS_WORKER_KEY (scheduler key: dispatch routes only).
 */
import { workerFetch } from './http'

const ROUTES = { daily: '/api/dispatch/daily-audit', measure: '/api/dispatch/measure-requests', x: '/api/dispatch/x-refresh', weekly: '/api/dispatch/weekly-refresh', sweep: '/api/dispatch/engagement-sweep', discover: '/api/dispatch/target-discovery' } as const

async function main() {
  const mode = process.argv[2] as keyof typeof ROUTES
  if (!ROUTES[mode]) throw new Error('Usage: dispatch-worker daily|measure|x|weekly|sweep|discover')
  const key = process.env.GROWTH_OS_WORKER_KEY
  if (!key) throw new Error('GROWTH_OS_WORKER_KEY is required.')
  const api = (process.env.GROWTH_OS_API ?? 'http://127.0.0.1:8767').replace(/\/$/, '')
  const res = await workerFetch(`${api}${ROUTES[mode]}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'x-growth-source': 'scheduler' }, retry: true })
  const text = await res.text()
  if (!res.ok) throw new Error(`${ROUTES[mode]} → ${res.status} ${text}`)
  console.log(text)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
