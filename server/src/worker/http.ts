/**
 * Shared HTTP helper for host workers: enforces a request timeout, refuses unexpected redirects,
 * and retries transient upstream failures (network timeout, 429, 502, 503, 504) with bounded backoff
 * ONLY for safe reads (GET/HEAD) or requests explicitly opted in as idempotent (`retry: true`).
 * Non-idempotent writes (e.g. Buffer CreatePost, TikTok rotating token refreshes) execute once.
 * Contains no platform hostnames or credentials.
 */
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_ATTEMPTS = 3
const SAFE_METHODS = new Set(['GET', 'HEAD'])
const RETRYABLE = new Set([429, 502, 503, 504])

export interface WorkerFetchInit {
  method?: string
  headers?: Record<string, string>
  body?: string
  /** Defaults to true for GET/HEAD and false for POST/PUT/PATCH/DELETE. */
  retry?: boolean
}

const retryDelayMs = (attempt: number, retryAfter: string | null, baseMs: number) => {
  if (retryAfter) {
    const secs = Number(retryAfter)
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 30_000)
  }
  return Math.min(baseMs * 2 ** (attempt - 1), 8000)
}

export async function workerFetch(url: string, init: WorkerFetchInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS, retryBaseMs = 1000) {
  const { retry, ...requestInit } = init
  const method = (requestInit.method ?? 'GET').toUpperCase()
  const maxAttempts = (retry ?? SAFE_METHODS.has(method)) ? MAX_ATTEMPTS : 1

  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...requestInit,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!RETRYABLE.has(res.status) || attempt === maxAttempts) return res
      const wait = retryDelayMs(attempt, res.headers.get('retry-after'), retryBaseMs)
      await res.body?.cancel().catch(() => undefined)
      await new Promise((r) => setTimeout(r, wait))
    } catch (e) {
      lastError = e
      if (attempt === maxAttempts) throw e
      await new Promise((r) => setTimeout(r, retryDelayMs(attempt, null, retryBaseMs)))
    }
  }
  throw lastError
}
