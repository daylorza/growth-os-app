/**
 * Shared HTTP helper for host workers: enforces a request timeout, refuses unexpected redirects,
 * and retries transient upstream failures (network timeout, 429, 502, 503, 504) with bounded backoff.
 * Contains no platform hostnames or credentials.
 */
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_ATTEMPTS = 3
const RETRYABLE = new Set([429, 502, 503, 504])

const retryDelayMs = (attempt: number, retryAfter: string | null) => {
  if (retryAfter) {
    const secs = Number(retryAfter)
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 30_000)
  }
  return Math.min(1000 * 2 ** (attempt - 1), 8000)
}

export async function workerFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
) {
  let lastError: unknown
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!RETRYABLE.has(res.status) || attempt === MAX_ATTEMPTS) return res
      const wait = retryDelayMs(attempt, res.headers.get('retry-after'))
      await res.body?.cancel().catch(() => undefined)
      await new Promise((r) => setTimeout(r, wait))
    } catch (e) {
      lastError = e
      if (attempt === MAX_ATTEMPTS) throw e
      await new Promise((r) => setTimeout(r, retryDelayMs(attempt, null)))
    }
  }
  throw lastError
}
