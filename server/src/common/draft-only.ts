/**
 * Server-side draft-only rules. This API stores drafts and records what the creator did herself.
 * It has no route or client that posts, publishes, replies or messages on any platform.
 * Agents may draft; only the creator approves, and only the creator logs something as published.
 * The one publish path is the Buffer connector (a separate worker, running with the creator's key): it schedules
 * a platform version (content target) only after the creator approved that version and its time.
 */
import { isCreator, type Actor } from './actor'
import { RuleViolation } from './collection.service'
import type { CampaignLog, ContentItem, Coupon, DiscoveryTarget, Engagement, KeywordRule, Lead, Platform, PublishTarget, Resource, TargetStatus } from '@growth-os/contracts'

const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim())
const creatorOnly = (actor: Actor, what: string) => {
  if (!isCreator(actor)) throw new RuleViolation(`Only the creator can ${what}. Agents draft; the creator approves.`, 'forbidden')
}

export function checkContent(actor: Actor, prev: ContentItem | null, next: ContentItem) {
  if (next.approval === 'approved' && prev?.approval !== 'approved') creatorOnly(actor, 'approve content')
  if (['approved', 'scheduled', 'published', 'killed'].includes(next.status) && prev?.status !== next.status) creatorOnly(actor, `mark content ${next.status}`)
  if (next.status === 'scheduled' && next.approval !== 'approved') throw new RuleViolation('Content must be approved before it can be marked scheduled.')
  if (next.status === 'published' && (next.approval !== 'approved' || !isUrl(next.url)))
    throw new RuleViolation('Cannot log as published without creator approval and a live post URL.')
  if (next.status === 'killed' && prev?.status !== 'killed' && (next.targets ?? []).some((t) => t.status === 'approved' || t.status === 'scheduled'))
    throw new RuleViolation('Cancel the approved or scheduled platform versions before killing this item.')
  checkTargets(actor, prev, next)
}

/** The Buffer connector runs every few minutes; an approved time must leave it room to schedule. */
export const MIN_LEAD_MINUTES = 10
const PLATFORM_NAME: Record<Platform, string> = { tiktok: 'TikTok', threads: 'Threads', x: 'X' }
/** Publishing state and Buffer's metrics: written by the creator, or by the Buffer connector with her key. Never by an agent. */
const PUBLISH_FIELDS = ['status', 'bufferPostId', 'liveUrl', 'error', 'metrics', 'metricCheckpoints', 'retry'] as const
/** Unset and false mean the same: no retry asked for. */
const publishValue = (t: PublishTarget, k: (typeof PUBLISH_FIELDS)[number]) => (k === 'retry' ? !!t.retry : t[k])
/** Key order does not matter: a client echoing the metrics back in another order has not changed them. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
const TRANSITIONS: Record<TargetStatus, readonly TargetStatus[]> = {
  draft: ['approved'],
  approved: ['draft', 'scheduled', 'failed', 'cancelled'],
  scheduled: ['sent', 'failed', 'cancelled'],
  sent: [],
  failed: ['draft', 'cancelled'],
  cancelled: ['draft'],
}

export const blankTarget = (platform: Platform): PublishTarget => ({ platform, caption: '', scheduledAt: '', status: 'draft', bufferPostId: '', liveUrl: '', error: '' })

/** Platform versions: agents draft captions; only the creator approves a version and its time; nothing changes once it is live. */
export function checkTargets(actor: Actor, prev: ContentItem | null, next: ContentItem, now = Date.now()) {
  const targets = next.targets ?? []
  const before = new Map((prev?.targets ?? []).map((t) => [t.platform, t]))
  if (new Set(targets.map((t) => t.platform)).size !== targets.length) throw new RuleViolation('One version per platform.')
  const inFlight = [...before.values()].some((t) => t.status === 'approved' || t.status === 'scheduled')
  if ((next.mediaUrl ?? '') !== (prev?.mediaUrl ?? '') && inFlight) throw new RuleViolation('Unapprove or cancel the approved and scheduled versions before changing the media link.')

  for (const p of before.values()) {
    if (targets.some((t) => t.platform === p.platform)) continue
    const name = PLATFORM_NAME[p.platform]
    if (p.status === 'sent') throw new RuleViolation(`The ${name} version is live. It stays as the record.`)
    if (p.bufferPostId) throw new RuleViolation(`The ${name} version is still in Buffer. Cancel it first.`)
    if (p.status !== 'draft') creatorOnly(actor, `remove the ${name} version`)
  }

  for (const t of targets) {
    const name = PLATFORM_NAME[t.platform]
    const p = before.get(t.platform)
    if (!p) {
      if (t.status !== 'draft' || t.bufferPostId || t.liveUrl || t.error || t.metrics || t.metricCheckpoints || t.retry) throw new RuleViolation(`A new ${name} version starts as a draft.`)
      continue
    }
    if (PUBLISH_FIELDS.some((k) => !same(publishValue(t, k), publishValue(p, k)))) creatorOnly(actor, `change the ${name} version's publishing state`)
    if (t.retry && t.status !== 'cancelled') throw new RuleViolation(`Only a cancelled ${name} version waits to retry.`)
    if (t.retry && !p.retry && p.status !== 'failed') throw new RuleViolation(`Only a failed ${name} version can be retried.`)
    if (p.status === 'sent' && (t.status !== 'sent' || t.caption !== p.caption || t.scheduledAt !== p.scheduledAt || t.bufferPostId !== p.bufferPostId))
      throw new RuleViolation(`The ${name} version is live. It no longer changes.`)
    if (p.status !== 'draft' && t.status !== 'draft' && (t.caption !== p.caption || t.scheduledAt !== p.scheduledAt))
      throw new RuleViolation(`The ${name} version is ${p.status}. Unapprove or cancel it before editing.`)
    if (t.status === p.status) continue
    if (!TRANSITIONS[p.status].includes(t.status)) throw new RuleViolation(`A ${p.status} ${name} version cannot become ${t.status}.`)
    if (t.status === 'approved') {
      if (next.approval !== 'approved') throw new RuleViolation(`Approve the content item before approving its ${name} version.`)
      if (!t.caption.trim()) throw new RuleViolation(`Write the ${name} caption first.`)
      const at = Date.parse(t.scheduledAt)
      if (!Number.isFinite(at) || at < now + MIN_LEAD_MINUTES * 60_000) throw new RuleViolation(`Pick a ${name} publish time at least ${MIN_LEAD_MINUTES} minutes from now.`)
      if (t.platform === 'tiktok' && !next.mediaUrl) throw new RuleViolation('TikTok needs a video. Add the public media link first.')
    }
    if (t.status === 'scheduled' && !t.bufferPostId) throw new RuleViolation(`Only the Buffer connector marks the ${name} version scheduled, with Buffer's post id.`)
    if (t.status === 'draft' && t.bufferPostId) throw new RuleViolation(`The ${name} version is still in Buffer. Cancel it first.`)
    if (t.status === 'failed' && !t.error.trim()) throw new RuleViolation(`Say why the ${name} version failed.`)
  }
}

export function checkEngagement(actor: Actor, prev: Engagement | null, next: Engagement) {
  if (next.status === prev?.status) return
  if (next.status === 'approved') {
    creatorOnly(actor, 'approve a reply')
    if (next.category === 'sensitive') throw new RuleViolation('Sensitive items are escalated, never approved for a reply.')
    if (!next.draftReply.trim()) throw new RuleViolation('Write a draft reply first.')
  }
  if (next.status === 'posted_by_day') creatorOnly(actor, 'log a reply as posted (the creator posts it herself)')
  if (next.status === 'sent_by_agent') {
    if (actor.role !== 'creative') throw new RuleViolation('Only the creative agent marks a reply as sent by it.', 'forbidden')
    if (prev?.status !== 'approved') throw new RuleViolation('Only a reply the creator approved can be marked sent.')
    if (next.draftReply !== prev.draftReply) throw new RuleViolation('Mark the approved text as sent without changing it.')
  }
}

export function checkLead(actor: Actor, prev: Lead | null, next: Lead) {
  if (next.status === 'won' && prev?.status !== 'won') creatorOnly(actor, 'mark a lead won')
  if (next.attributedRevenue !== undefined && next.attributedRevenue !== prev?.attributedRevenue) {
    creatorOnly(actor, 'attribute revenue')
    if (!next.revenueEvidence?.trim()) throw new RuleViolation('Revenue only counts with evidence. Attach evidence first.')
  }
}

export function checkVerified(actor: Actor, prevVerified: boolean | undefined, nextVerified: boolean) {
  if (nextVerified && !prevVerified) creatorOnly(actor, 'mark data verified')
}

/** Normalizes a post link to its video ID when present, else URL without query/fragment/trailing slash. */
export const postKey = (url: string) => /\/video\/(\d+)/.exec(url)?.[1] ?? url.trim().split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()

/** Every identifier a person goes by in an author field: each @handle plus the display name around them. */
export const authorKeys = (s: string) => {
  const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}_.]/gu, '')
  const handles = [...s.matchAll(/@([\w.]+)/g)].map((m) => key(m[1]))
  const display = key(s.replace(/@[\w.]+/g, ''))
  return new Set([...handles, display].filter(Boolean))
}

export const samePerson = (a: string, b: string) => {
  const x = authorKeys(a)
  if (!x.size) return false
  return [...authorKeys(b)].some((n) => x.has(n))
}

/** Exact DM text a keyword campaign authorizes for one recipient and resource URL. */
export function renderCampaignMessage(template: string, recipient: string, resourceUrl: string) {
  const name = recipient.replace(/^@/, '').trim() || 'there'
  return template.replaceAll('{name}', name).replaceAll('{resource_url}', resourceUrl).trim()
}

/**
 * Per-campaign auto-send guard:
 * - Off by default.
 * - Only the creator can turn it on or change it.
 * - Requires an active campaign, a DM delivery method, a real linked resource URL, at least one explicit post URL,
 *   and a reply template that includes the resource URL (or {resource_url}).
 */
export function checkKeyword(actor: Actor, prev: KeywordRule | null, next: KeywordRule, resource: Resource | null) {
  if ((next.autoSend ?? false) !== (prev?.autoSend ?? false) || next.autoSend) {
    creatorOnly(actor, 'configure keyword auto-send')
  }
  if (!next.autoSend) return
  if (!next.active) throw new RuleViolation('Activate the campaign before enabling auto-send.')
  if (!/\bdm\b/i.test(next.deliveryMethod ?? '')) throw new RuleViolation('Auto-send is only permitted for DM delivery campaigns.')
  if (!next.resourceId || !resource || !/^https:\/\/\S+$/.test(resource.url)) {
    throw new RuleViolation('Link a valid https resource before enabling auto-send.')
  }
  if (!next.postUrls?.length) throw new RuleViolation('Auto-send requires at least one specific post URL. Wildcard auto-send is not allowed.')
  if (!next.replyTemplate?.trim()) throw new RuleViolation('Write the exact DM template before enabling auto-send.')
  const renderedSample = renderCampaignMessage(next.replyTemplate, 'viewer', resource.url)
  if (!renderedSample.includes(resource.url)) {
    throw new RuleViolation('Auto-send template must contain the linked resource URL (or {resource_url}).')
  }
}

/**
 * Strict server-side fulfillment guard: refuses any keyword campaign DM except the campaign's exact rendered DM
 * on one of that campaign's specific posts, and refuses duplicate sends to the same person on the same post.
 */
export function checkCampaignFulfillment(
  actor: Actor,
  campaign: KeywordRule | null,
  resource: Resource | null,
  input: Pick<CampaignLog, 'recipient' | 'postUrl' | 'messageText'>,
  existingLogs: CampaignLog[],
) {
  if (!campaign) throw new RuleViolation('Keyword campaign does not exist.')
  if (!campaign.active) throw new RuleViolation(`Campaign ${campaign.keyword} is inactive.`)
  if (!isCreator(actor) && !campaign.autoSend) {
    throw new RuleViolation(`Auto-send is off for campaign ${campaign.keyword}. Only the creator can turn it on.`, 'forbidden')
  }
  if (!resource || !/^https:\/\/\S+$/.test(resource.url)) {
    throw new RuleViolation(`Campaign ${campaign.keyword} has no valid linked resource.`)
  }
  if (!campaign.postUrls?.length) {
    throw new RuleViolation(`Campaign ${campaign.keyword} must list specific post URLs to allow fulfillment.`)
  }
  const targetKey = postKey(input.postUrl)
  const onAllowedPost = campaign.postUrls.some((u) => postKey(u) === targetKey)
  if (!onAllowedPost) {
    throw new RuleViolation(`Post ${input.postUrl} is not on campaign ${campaign.keyword}'s allowed post list.`, 'forbidden')
  }
  const expected = renderCampaignMessage(campaign.replyTemplate, input.recipient, resource.url)
  if (input.messageText.trim() !== expected) {
    throw new RuleViolation(`Message text must exactly match campaign ${campaign.keyword}'s approved DM template.`, 'forbidden')
  }
  const dup = existingLogs.find((l) => l.campaignId === campaign.id && postKey(l.postUrl) === targetKey && samePerson(l.recipient, input.recipient))
  if (dup) {
    throw new RuleViolation(`Already sent campaign ${campaign.keyword} to ${input.recipient} on this post (${dup.id}).`)
  }
}

const CONTAINS_LINK = /\b(?:https?:\/\/|www\.)\S+/i

/** Discovery targets: agents can discover and draft, never approve, stagger-queue, or mark completed. Never include links in discovery replies. */
export function checkDiscoveryTarget(actor: Actor, prev: DiscoveryTarget | null, next: DiscoveryTarget) {
  if (CONTAINS_LINK.test(next.draftText ?? '')) {
    throw new RuleViolation('Discovery reply drafts must never include links. Keep replies person-first with no pitch; links belong in your own first comment or bio.')
  }
  if (next.status === prev?.status) return
  if (['approved', 'queued', 'completed'].includes(next.status)) {
    creatorOnly(actor, `mark a discovery target ${next.status}`)
  }
  if (next.status === 'approved' && !next.draftText.trim()) {
    throw new RuleViolation('Write or ground a draft reply before approving this discovery target.')
  }
}

export function checkCoupon(actor: Actor, _prev: Coupon | null, next: Coupon) {
  creatorOnly(actor, 'manage coupon codes')
  if (next.discountPct < 1 || next.discountPct > 100) throw new RuleViolation('Discount percentage must be between 1 and 100.')
}
