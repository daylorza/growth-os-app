/**
 * Server-side draft-only rules. This API stores drafts and records what the creator did herself.
 * It has no route or client that posts, publishes, replies or messages on any platform.
 * Agents may draft; only the creator approves, and only the creator logs something as published.
 * The one publish path is the Buffer connector (a separate worker, running with the creator's key): it schedules
 * a platform version (content target) only after the creator approved that version and its time.
 */
import { isCreator, type Actor } from './actor'
import { RuleViolation } from './collection.service'
import type { ContentItem, Engagement, Lead, Platform, PublishTarget, TargetStatus } from '@growth-os/contracts'

const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim())
const creatorOnly = (actor: Actor, what: string) => {
  if (!isCreator(actor)) throw new RuleViolation(`Only the creator can ${what}. Agents draft; the creator approves.`, 'forbidden')
}

export function checkContent(actor: Actor, prev: ContentItem | null, next: ContentItem) {
  if (next.couponCode !== prev?.couponCode) creatorOnly(actor, 'assign a video coupon')
  if (prev && (prev.status === 'published' || prev.targets?.some(t => ['approved', 'scheduled', 'sent'].includes(t.status))) &&
    (['hookKind', 'hookOpinion', 'hookCuriosity', 'hookOutcome'] as const).some(k => prev[k] !== next[k]))
    throw new RuleViolation('An approved or live version keeps its original hook.')
  if (next.approval === 'approved' && prev?.approval !== 'approved') creatorOnly(actor, 'approve content')
  if (['approved', 'scheduled', 'published', 'killed'].includes(next.status) && prev?.status !== next.status) creatorOnly(actor, `mark content ${next.status}`)
  if ((next.approval === 'approved' && prev?.approval !== 'approved' || next.status === 'published' && prev?.status !== 'published') && !next.hookKind)
    throw new RuleViolation('Choose the hook format before approving or logging publication.')
  if (prev?.approval === 'approved' && next.approval === 'approved' && prev.hookKind !== next.hookKind)
    throw new RuleViolation('Reopen the brief before changing its approved hook.')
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
const PUBLISH_FIELDS = ['status', 'bufferPostId', 'liveUrl', 'error', 'metrics', 'checkpoints', 'retry', 'sentAt'] as const
/** Unset and false mean the same: no retry asked for. */
const publishValue = (t: PublishTarget, k: (typeof PUBLISH_FIELDS)[number]) => (k === 'retry' ? !!t.retry : t[k])
/** Key order does not matter: a client echoing the metrics back in another order has not changed them. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v
export const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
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
    if (t.sentAt && (t.status !== 'sent' || !Number.isFinite(Date.parse(t.sentAt)) || (p?.sentAt && p.sentAt !== t.sentAt)))
      throw new RuleViolation('Only a live post has a fixed publication time.')
    if (p && p.status !== 'draft' && t.status !== 'draft' && t.hookKind !== p.hookKind)
      throw new RuleViolation('The approved hook format is locked.')
    if (t.scheduledAt !== (p?.scheduledAt ?? '')) creatorOnly(actor, 'choose a publish time')
    if (!p) {
      if (t.status !== 'draft' || t.bufferPostId || t.liveUrl || t.error || t.metrics || t.checkpoints || t.retry) throw new RuleViolation(`A new ${name} version starts as a draft.`)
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
      if (!next.hookKind) throw new RuleViolation('Choose a hook format first.')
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
  if ((next.channel !== 'dm' || next.reviewAfter) && /https?:|www\.|[\p{L}\d-]+\.[\p{L}]{2,}\b/iu.test(next.draftReply))
    throw new RuleViolation('Keep links out of replies. Use your own first comment or bio.')
  if (prev && prev.reviewAfter !== next.reviewAfter) throw new RuleViolation('The review batch is fixed at intake.', 'forbidden')
  if (prev?.status === 'sent_by_agent' || prev?.status === 'posted_by_day') throw new RuleViolation('Delivery records are final.', 'forbidden')
  if (prev && (prev.status === 'approved' || prev.campaignId) &&
    (['platform', 'account', 'channel', 'sourcePost', 'author', 'keyword', 'category', 'comment', 'draftReply', 'reviewAfter'] as const).some(k => prev[k] !== next[k]) &&
    (next.status === 'sent_by_agent' || !isCreator(actor) || (next.status === 'approved' && (prev.draftReply !== next.draftReply || prev.category !== next.category))))
    throw new RuleViolation('The approved reply and its destination are locked.', next.status === 'sent_by_agent' ? 'invalid' : 'forbidden')
  if (next.deliveryProof && next.status !== 'sent_by_agent') throw new RuleViolation('Proof belongs on a delivery record.')
  if (next.reviewAfter && Date.parse(next.reviewAfter) > Date.now() && ['approved', 'sent_by_agent'].includes(next.status)) throw new RuleViolation('This review batch is not due yet.')
  if (next.status === prev?.status) return
  if (next.status === 'approved') {
    creatorOnly(actor, 'approve a reply')
    if (next.category === 'sensitive') throw new RuleViolation('Sensitive items are escalated, never approved for a reply.')
    if (!next.draftReply.trim()) throw new RuleViolation('Write a draft reply first.')
  }
  if (next.status === 'posted_by_day') creatorOnly(actor, 'log a reply as posted (the creator posts it herself)')
  if (next.status === 'sent_by_agent') {
    if (actor.role !== 'creative') throw new RuleViolation('Only the creative agent marks a reply as sent by it.', 'forbidden')
    if (!prev || (prev.status !== 'approved' && !(prev.campaignId && prev.status === 'drafted'))) throw new RuleViolation('Only a reply the creator approved can be marked sent.')
    if (next.draftReply !== prev.draftReply) throw new RuleViolation('Mark the approved text as sent without changing it.')
  }
}

export function checkLead(actor: Actor, prev: Lead | null, next: Lead) {
  if (next.status === 'won' && prev?.status !== 'won') creatorOnly(actor, 'mark a lead won')
  if (next.attributedRevenue !== undefined && next.attributedRevenue !== prev?.attributedRevenue) {
    creatorOnly(actor, 'attribute revenue')
    throw new RuleViolation('Manually entered amounts are not verified revenue.')
  }
}

export function checkVerified(actor: Actor, prevVerified: boolean | undefined, nextVerified: boolean) {
  if (nextVerified && !prevVerified) creatorOnly(actor, 'mark data verified')
}
