/**
 * Buffer connector: the one publish path in Growth OS. It schedules a content item's platform version (target) in
 * Buffer only after the creator approved that version and its time, and deletes a Buffer post the creator cancelled.
 * It reads back what Buffer reports (sent with the live link, or failed with Buffer's reason, then post metrics).
 * It also reads Buffer's Community inbox (comments and mentions) into the engagement queue, so both show one list.
 * It never replies, likes, follows or messages. ci/no-platform-writes.sh allows Buffer's API only in this file, and
 * test/draft-only.spec.ts pins the mutations it may send.
 *
 *   node dist/worker/buffer-connector.js channels   list the Buffer organization and channels (ids, names, services)
 *   node dist/worker/buffer-connector.js sync       schedule approved versions, delete cancelled ones, read back status and metrics
 *   node dist/worker/buffer-connector.js inbox      queue new comments and mentions from Buffer's Community inbox
 *
 * Env: BUFFER_API_KEY (personal key, host only), BUFFER_ORGANIZATION_ID (optional: defaults to the only organization),
 * BUFFER_CHANNEL_TIKTOK / BUFFER_CHANNEL_THREADS / BUFFER_CHANNEL_X (optional: needed only when a platform has more
 * than one channel), GROWTH_OS_API (default http://127.0.0.1:8767), GROWTH_OS_CREATOR_KEY (sync only).
 * The key is never printed.
 */
import { checkpointFor, samePerson, TARGET_METRIC_UNITS, type ContentItem, type EngagementPlatform, type Platform, type PublishTarget, type TargetMetric } from '@growth-os/contracts'
import { workerFetch } from './http'

const BUFFER_API = 'https://api.buffer.com'
/** Buffer's channel service for each Growth OS platform. */
export const SERVICE: Record<Platform, string> = { tiktok: 'tiktok', threads: 'threads', x: 'twitter' }
const IMAGE = /\.(jpe?g|png|gif|webp)(\?.*)?$/i

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; retry?: boolean }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

export interface Channel {
  id: string
  name: string
  displayName?: string
  service: string
  isQueuePaused?: boolean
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
    return { error: `HTTP ${res.status}` }
  }
}

// ---------- Buffer calls ----------

/** One GraphQL call. Throws Buffer's message, never the request (its header holds the key). Only queries retry. */
export async function gql<T>(f: Fetch, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await f(BUFFER_API, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('BUFFER_API_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    retry: /^\s*query\b/.test(query),
  })
  const b = await json(res)
  const errors = b.errors as { message?: string }[] | undefined
  if (errors?.length) throw new Error(`Buffer: ${errors.map((e) => e.message).join('; ')}`)
  if (!res.ok || !b.data) throw new Error(`Buffer: HTTP ${res.status}`)
  return b.data as T
}

export async function organizationId(f: Fetch) {
  const configured = process.env.BUFFER_ORGANIZATION_ID?.trim()
  if (configured) return configured
  const d = await gql<{ account: { organizations: { id: string; name: string }[] } }>(f, 'query Organizations { account { organizations { id name } } }')
  const orgs = d.account.organizations
  if (orgs.length !== 1) throw new Error(`Buffer has ${orgs.length} organizations. Set BUFFER_ORGANIZATION_ID to one of: ${orgs.map((o) => `${o.id} (${o.name})`).join(', ')}`)
  return orgs[0].id
}

export async function listChannels(f: Fetch, orgId: string) {
  const d = await gql<{ channels: Channel[] }>(f, 'query Channels($input: ChannelsInput!) { channels(input: $input) { id name displayName service isQueuePaused } }', { input: { organizationId: orgId } })
  return d.channels
}

/** The Buffer channel for each platform: the env override (must match that platform's service), else the only channel on that service. */
export function channelFor(platform: Platform, channels: Channel[]): { id: string } | { error: string } {
  const override = process.env[`BUFFER_CHANNEL_${platform.toUpperCase()}`]?.trim()
  if (override) {
    const found = channels.find((c) => c.id === override)
    if (!found) return { error: `BUFFER_CHANNEL_${platform.toUpperCase()} is not a channel in this Buffer organization.` }
    if (found.service !== SERVICE[platform]) return { error: `BUFFER_CHANNEL_${platform.toUpperCase()} belongs to ${found.service}, not ${SERVICE[platform]}.` }
    return { id: found.id }
  }
  const matches = channels.filter((c) => c.service === SERVICE[platform])
  if (matches.length === 1) return { id: matches[0].id }
  return { error: matches.length ? `Buffer has ${matches.length} ${SERVICE[platform]} channels. Set BUFFER_CHANNEL_${platform.toUpperCase()}.` : `No ${SERVICE[platform]} channel is connected in Buffer.` }
}

/** createPost input for one approved version: Buffer publishes it itself at the approved time. */
export function postInput(t: PublishTarget, mediaUrl: string, channelId: string) {
  const asset = mediaUrl ? [IMAGE.test(mediaUrl) ? { image: { url: mediaUrl } } : { video: { url: mediaUrl } }] : []
  return { text: t.caption, channelId, schedulingType: 'automatic', mode: 'customScheduled', dueAt: new Date(t.scheduledAt).toISOString(), assets: asset }
}

type PostResult = { id?: string; message?: string }

export async function createPost(f: Fetch, input: ReturnType<typeof postInput>): Promise<PostResult> {
  const d = await gql<{ createPost: { post?: { id: string; dueAt?: string | null; status?: string | null }; message?: string } }>(
    f,
    'mutation CreatePost($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id dueAt status } } ... on MutationError { message } } }',
    { input },
  )
  const post = d.createPost.post
  if (!post) return { message: d.createPost.message ?? 'Buffer did not schedule it.' }
  if (post.status !== 'scheduled') return { id: post.id, message: `Buffer returned status ${post.status ?? 'unknown'} instead of scheduled.` }
  if (Date.parse(post.dueAt ?? '') !== Date.parse(input.dueAt)) return { id: post.id, message: `Buffer confirmed ${post.dueAt ?? 'no time'} instead of ${input.dueAt}.` }
  return { id: post.id }
}

export async function deletePost(f: Fetch, id: string): Promise<PostResult> {
  const d = await gql<{ deletePost: { id?: string; message?: string } }>(
    f,
    'mutation DeletePost($input: DeletePostInput!) { deletePost(input: $input) { ... on DeletePostSuccess { id } ... on VoidMutationError { message } } }',
    { input: { id } },
  )
  return d.deletePost.id ? { id: d.deletePost.id } : { message: d.deletePost.message ?? 'Buffer did not delete it.' }
}

/** One Buffer post as Buffer reports it (field names from Buffer's Post type). */
export interface BufferPost {
  id: string
  /** draft | needs_approval | scheduled | sending | sent | error */
  status: string
  sentAt?: string | null
  externalLink?: string | null
  error?: { message?: string } | null
  /** Null until the post is sent and Buffer's daily job has read the platform. */
  metrics?: TargetMetric[] | null
  metricsUpdatedAt?: string | null
}

export async function readPost(f: Fetch, id: string) {
  const d = await gql<{ post: BufferPost }>(
    f,
    'query Post($input: PostInput!) { post(input: $input) { id status sentAt externalLink error { message } metrics { type name value unit } metricsUpdatedAt } }',
    { input: { id } },
  )
  return d.post
}

const HOUR = 3_600_000
/** Buffer refreshes metrics once a day: read a sent post from a day after its time, twice a day, for 30 days. */
const METRICS_FROM = 24 * HOUR
const METRICS_UNTIL = 30 * 24 * HOUR
const METRICS_EVERY = 12 * HOUR

/** Whether this version needs a Buffer read: scheduled and due, or sent and missing its link or due a metrics read. */
export function needsRead(t: PublishTarget, now: number) {
  if (!t.bufferPostId) return false
  const age = now - Date.parse(t.sentAt ?? t.scheduledAt)
  if (t.status === 'scheduled') return age >= 0
  if (t.status !== 'sent' || age > METRICS_UNTIL) return false
  if (!t.liveUrl) return true
  return age >= METRICS_FROM && !(t.metrics && now - Date.parse(t.metrics.readAt) < METRICS_EVERY)
}

/** What Buffer reports for one scheduled or sent version, as changes to record; null when there is nothing new. */
export function readChanges(t: PublishTarget, p: BufferPost, now: number): Partial<PublishTarget> | null {
  if (t.status === 'scheduled' && p.status === 'error') return { status: 'failed', error: `Buffer could not publish it: ${p.error?.message?.trim() || 'Buffer gave no reason.'}` }
  if (p.status !== 'sent') return null
  const changes: Partial<PublishTarget> = t.status === 'scheduled' ? { status: 'sent', error: '' } : {}
  const link = p.externalLink?.trim() ?? ''
  if (!t.liveUrl && /^https:\/\/\S+$/.test(link)) changes.liveUrl = link
  if (!t.sentAt && Date.parse(p.sentAt ?? '') <= now) changes.sentAt = p.sentAt!
  const sent = Date.parse(t.sentAt ?? changes.sentAt ?? t.scheduledAt)
  if (now - sent >= METRICS_FROM) {
    // Only what Buffer reported. Buffer sends 0 for a metric the platform left out, so a 0 stays absent (UNKNOWN).
    const values = (p.metrics ?? [])
      .filter((m) => typeof m?.type === 'string' && typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0 && (TARGET_METRIC_UNITS as readonly string[]).includes(m.unit))
      .map(({ type, name, value, unit }) => ({ type, name: name || type, value, unit }))
    // The first read inside a checkpoint's window is kept for comparison. Without Buffer's own measuring time the age is unknown.
    const age = (Date.parse(p.metricsUpdatedAt ?? '') - sent) / HOUR
    const at = checkpointFor(age)
    if (at && values.length && !t.checkpoints?.[at]) changes.checkpoints = { ...t.checkpoints, [at]: { measuredAt: p.metricsUpdatedAt!, ageHours: Math.round(age * 10) / 10, values } }
    changes.metrics = { source: 'buffer', measuredAt: p.metricsUpdatedAt ?? '', readAt: new Date(now).toISOString(), values }
  }
  return Object.keys(changes).length ? changes : null
}

// ---------- Growth OS calls ----------

async function api(f: Fetch, path: string, init: { method?: string; body?: unknown } = {}) {
  const base = (process.env.GROWTH_OS_API ?? 'http://127.0.0.1:8767').replace(/\/$/, '')
  return f(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${env('GROWTH_OS_CREATOR_KEY')}`, 'content-type': 'application/json', 'x-growth-source': 'buffer connector' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

/**
 * Writes one version's new publishing state onto the item as it is now, so an edit made while this ran is kept.
 * Skipped when the version moved on since it was read.
 */
async function record(f: Fetch, itemId: string, platform: Platform, expected: PublishTarget['status'], changes: Partial<PublishTarget>) {
  const res = await api(f, `/api/content/${encodeURIComponent(itemId)}`)
  if (!res.ok) return `could not read ${itemId}: HTTP ${res.status}`
  const item = (await json(res)) as unknown as ContentItem
  const current = (item.targets ?? []).find((t) => t.platform === platform)
  if (!current || current.status !== expected) return `${itemId} ${platform} changed while syncing; left as is`
  const targets = (item.targets ?? []).map((t) => (t.platform === platform ? { ...t, ...changes } : t))
  const r = await api(f, `/api/content/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: { targets } })
  return r.ok ? null : `could not save ${itemId} ${platform}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`
}

export interface SyncResult {
  scheduled: string[]
  cancelled: string[]
  /** Failed versions the creator retried: deleted from Buffer and back to draft. */
  retried: string[]
  failed: string[]
  sent: string[]
  measured: string[]
  problems: string[]
}

export async function sync(f: Fetch = workerFetch as unknown as Fetch, now = Date.now()): Promise<SyncResult> {
  const out: SyncResult = { scheduled: [], cancelled: [], retried: [], failed: [], sent: [], measured: [], problems: [] }
  const res = await api(f, '/api/content-items')
  if (!res.ok) throw new Error(`Could not read content items: HTTP ${res.status}`)
  const items = (await json(res)) as unknown as ContentItem[]
  const work = (Array.isArray(items) ? items : []).flatMap((c) =>
    (c.targets ?? [])
      .filter((t) => (!c.demo && c.approval === 'approved' && c.status !== 'killed' && t.status === 'approved' && !t.bufferPostId) || (t.status === 'cancelled' && t.bufferPostId) || needsRead(t, now))
      .map((t) => ({ c, t })),
  )
  let channels: Channel[] | null = null

  for (const { c, t } of work) {
    const label = `${c.id} ${t.platform}`
    const note = (p: string | null) => p && out.problems.push(p)
    if (t.status === 'scheduled' || t.status === 'sent') {
      const post = await readPost(f, t.bufferPostId).catch((e: Error) => e)
      if (post instanceof Error) {
        out.problems.push(`${label}: could not read Buffer post ${t.bufferPostId}: ${post.message}`)
        continue
      }
      const changes = readChanges(t, post, now)
      if (!changes) continue
      const saved = await record(f, c.id, t.platform, t.status, changes)
      if (saved) {
        out.problems.push(saved)
        continue
      }
      if (changes.status === 'failed') out.failed.push(label)
      if (changes.status === 'sent') out.sent.push(label)
      if (changes.metrics) out.measured.push(label)
      continue
    }
    if (t.status === 'cancelled') {
      const r = await deletePost(f, t.bufferPostId).catch((e: Error) => ({ message: e.message }) as PostResult)
      if (r.id) {
        // A retried failed version goes back to draft, for the creator to pick a new time and approve again.
        const saved = await record(f, c.id, t.platform, 'cancelled', t.retry ? { status: 'draft', bufferPostId: '', error: '', retry: false } : { bufferPostId: '', error: '' })
        if (saved) {
          out.problems.push(saved)
          continue
        }
        out[t.retry ? 'retried' : 'cancelled'].push(label)
      } else note(await record(f, c.id, t.platform, 'cancelled', { error: `Buffer did not delete it: ${r.message}` }))
      continue
    }
    const fail = async (error: string, extra: Partial<PublishTarget> = {}) => {
      note(await record(f, c.id, t.platform, 'approved', { status: 'failed', error, ...extra }))
      out.failed.push(label)
    }
    if (!(Date.parse(t.scheduledAt) > now + 60_000)) {
      await fail('The approved time passed before it reached Buffer. Pick a new time and approve again.')
      continue
    }
    if (!channels) {
      const loaded = await organizationId(f).then((org) => listChannels(f, org)).catch((e: Error) => e)
      if (loaded instanceof Error) {
        out.problems.push(`${label}: could not list Buffer channels: ${loaded.message}`)
        continue
      }
      channels = loaded
    }
    const channel = channelFor(t.platform, channels)
    if ('error' in channel) {
      await fail(channel.error)
      continue
    }
    // Re-read the item immediately before sending to Buffer so a withdrawn approval or edit stops scheduling.
    const freshRes = await api(f, `/api/content/${encodeURIComponent(c.id)}`).catch((e: Error) => e)
    if (freshRes instanceof Error || !freshRes.ok) {
      out.problems.push(`${label}: could not re-read before scheduling (${freshRes instanceof Error ? freshRes.message : `HTTP ${freshRes.status}`})`)
      continue
    }
    const fresh = (await json(freshRes)) as unknown as ContentItem
    const liveTarget = (fresh.targets ?? []).find((x) => x.platform === t.platform)
    if (
      fresh.demo ||
      fresh.approval !== 'approved' ||
      fresh.status === 'killed' ||
      !liveTarget ||
      liveTarget.status !== 'approved' ||
      liveTarget.bufferPostId ||
      liveTarget.caption !== t.caption ||
      liveTarget.scheduledAt !== t.scheduledAt ||
      (fresh.mediaUrl ?? '') !== (c.mediaUrl ?? '')
    ) {
      out.problems.push(`${label} changed before scheduling; skipped`)
      continue
    }
    const r = await createPost(f, postInput(liveTarget, fresh.mediaUrl ?? '', channel.id)).catch((e: Error) => ({ message: e.message }) as PostResult)
    if (!r.id || r.message) {
      await fail(r.id ? `Buffer did not confirm the schedule: ${r.message}` : `Buffer did not schedule it: ${r.message}`, r.id ? { bufferPostId: r.id } : {})
      continue
    }
    const saved = await record(f, c.id, t.platform, 'approved', { status: 'scheduled', bufferPostId: r.id, error: '' })
    // Buffer holds the post but Growth OS could not record it: say so loudly, so it is not scheduled twice by hand.
    if (saved) {
      out.problems.push(`${saved}. Buffer post ${r.id} exists; check Buffer before approving again.`)
      continue
    }
    out.scheduled.push(label)
  }
  return out
}

// ---------- Community inbox ----------

const INBOX_PLATFORM: Record<string, EngagementPlatform> = { tiktok: 'tiktok', threads: 'threads', twitter: 'x', instagram: 'instagram' }
const INBOX_PAGES = 5
/** Marks queue items this connector added. */
export const INBOX_NOTE = 'From the Buffer inbox'

export interface InboxItem {
  id: string
  text?: string | null
  publicUrl: string
  serviceType: string
  status: string
  isOwnEngagement: boolean
  publishedAt?: string | null
  author: { username: string; name?: string | null }
  postId?: string
  isHidden?: boolean
  isDeleted?: boolean
}

const INBOX = `query Inbox($input: EngagementInboxByChannelIdsInput!, $after: String) {
  engagementInboxByChannelIds(input: $input, first: 50, after: $after) {
    edges { node { id text publicUrl serviceType status isOwnEngagement publishedAt author { username name } ... on Comment { postId isHidden isDeleted } } }
    pageInfo { hasNextPage endCursor }
  }
}`

export async function readInbox(f: Fetch, orgId: string, engagementType: 'comment' | 'mention') {
  const out: InboxItem[] = []
  let after: string | null = null
  for (let i = 0; i < INBOX_PAGES; i++) {
    const d: { engagementInboxByChannelIds: { edges: { node: InboxItem }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(f, INBOX, { input: { organizationId: orgId, engagementType }, after })
    const page = d.engagementInboxByChannelIds
    out.push(...page.edges.map((e) => e.node))
    after = page.pageInfo.endCursor
    if (!page.pageInfo.hasNextPage || !after) break
  }
  return out
}

interface Queued {
  platform?: string
  sourcePost?: string
  author?: string
  comment?: string
  note?: string
}

/**
 * Buffer's inbox as queue items. Skips the creator's own replies, hidden or deleted comments, and anything another
 * connector or agent already queued. What was answered or dismissed in Buffer is queued as done, so nobody answers twice.
 */
export function inboxItems(items: InboxItem[], posts: Map<string, string>, existing: Queued[]) {
  return items.flatMap((c) => {
    const platform = INBOX_PLATFORM[c.serviceType]
    const text = c.text?.trim()
    if (!platform || !text || c.isOwnEngagement || c.isHidden || c.isDeleted) return []
    const author = `@${c.author.username.replace(/^@/, '')}`
    const seen = existing.some((e) => e.note?.includes(`${INBOX_NOTE} (${c.id})`) || (!!c.publicUrl && e.sourcePost === c.publicUrl) || (e.platform === platform && e.comment?.trim() === text && samePerson(e.author ?? '', author)))
    if (seen) return []
    const answered = c.status === 'replied' || c.status === 'replying'
    const postUrl = posts.get(c.postId ?? '') ?? ''
    return [{ platform, author, comment: text, sourcePost: c.publicUrl || postUrl, ...(postUrl ? { postUrl } : {}), channel: 'comment' as const, ...(answered || c.status === 'dismissed' ? { status: 'dismissed' as const } : {}), note: `${INBOX_NOTE} (${c.id}).${answered ? ' Already replied in Buffer.' : ''}` }]
  })
}

export async function inbox(f: Fetch = workerFetch as unknown as Fetch) {
  const [q, c] = await Promise.all([api(f, '/api/engagement-queue'), api(f, '/api/content-items')])
  if (!q.ok || !c.ok) throw new Error(`Could not read the queue and content: HTTP ${q.status}, ${c.status}`)
  const known = (await json(q)) as unknown as Queued[]
  const posts = new Map(((await json(c)) as unknown as ContentItem[]).flatMap((i) => (i.targets ?? []).filter((t) => t.bufferPostId && t.liveUrl).map((t) => [t.bufferPostId, t.liveUrl] as const)))
  const org = await organizationId(f)
  const out = { read: 0, queued: 0, problems: [] as string[] }
  for (const type of ['comment', 'mention'] as const) {
    const items = await readInbox(f, org, type).catch((e: Error) => e)
    if (items instanceof Error) {
      out.problems.push(`${type}s: ${items.message}`)
      continue
    }
    out.read += items.length
    for (const raw of items) {
      const [item] = inboxItems([raw], posts, known)
      if (!item) continue
      const r = await api(f, '/api/engagement-queue', { method: 'POST', body: item })
      if (r.ok) {
        known.push(item)
        out.queued++
      } else out.problems.push(`${raw.id}: could not queue it: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
    }
  }
  return out
}

if (require.main === module) {
  const mode = process.argv[2]
  const f = workerFetch as unknown as Fetch
  const run =
    mode === 'channels' ? organizationId(f).then(async (org) => ({ organizationId: org, channels: await listChannels(f, org) }))
    : mode === 'sync' ? sync(f)
    : mode === 'inbox' ? inbox(f)
    : null
  if (!run) {
    console.error('Usage: buffer-connector channels|sync|inbox')
    process.exit(1)
  }
  run.then(
    (r) => {
      console.log(JSON.stringify(r))
      if ('problems' in r && r.problems.length) process.exitCode = 1
    },
    (e: Error) => {
      console.error(e.message)
      process.exit(1)
    },
  )
}
