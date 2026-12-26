import type { ContentItem, Engagement, Handoff, KeywordRule, PublishTarget } from './types'

import { isDmCampaign, keywordMatches, postMatches } from '@growth-os/contracts/dist/src/engine'
export { alreadyHandled, earlierContact, fillTemplate, keywordMatches, postKey, postMatches, sameRecipient } from '@growth-os/contracts/dist/src/engine'

export const matchKeywords = (comment: string, rules: KeywordRule[], ...posts: (string | undefined)[]) =>
  rules.filter((r) => keywordMatches(comment, r.keyword) && postMatches(r, ...posts))

type Placed = Pick<Engagement, 'keyword' | 'sourcePost' | 'postUrl'>
/** The active DM campaign an engagement item belongs to: its keyword, on one of the campaign's posts. */
export const campaignFor = (e: Placed, rules: KeywordRule[]) =>
  rules.find((r) => r.active && isDmCampaign(r) && e.keyword.trim() && keywordMatches(e.keyword, r.keyword) && postMatches(r, e.postUrl, e.sourcePost))

/** How this reply goes out: what the item says, else a DM for a DM campaign item and a comment reply for anything else. */
export const channelFor = (e: Placed & Pick<Engagement, 'channel'>, rules: KeywordRule[]) => e.channel ?? (campaignFor(e, rules) ? 'dm' : 'comment')

/** A link to one post, comment or thread, not just a profile: at least two path segments (…/@me/video/1, /p/abc). */
export const isPostLink = (url: string) => {
  try {
    const u = new URL(url.trim())
    return /^https?:$/.test(u.protocol) && u.pathname.split('/').filter(Boolean).length >= 2
  } catch {
    return false
  }
}

/** A keyword campaign can only go live once there is something real to deliver. */
export function keywordActivationError(r: KeywordRule): string | null {
  const missing = [
    !r.approvedResource.trim() && 'an approved resource',
    !r.deliveryMethod.trim() && 'a delivery method',
    !r.cta.trim() && 'the exact CTA',
  ].filter(Boolean)
  return missing.length ? `Add ${missing.join(', ')} before activating.` : null
}

const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim())

/** Publishing happens outside this app. Logging it requires the creator's approval and the real link. */
export const publishBlock = (who: string) =>
  ({
    both: `Cannot log as published — this brief needs ${who} approval and a live post URL first.`,
    url: 'Cannot log as published — add a live post URL first.',
    approval: `Cannot log as published — this brief needs ${who} approval first.`,
  }) as const

export function publishLogError(item: Pick<ContentItem, 'approval' | 'url'>, who: string): string | null {
  const msg = publishBlock(who)
  const approved = item.approval === 'approved'
  const hasUrl = isUrl(item.url)
  if (!approved && !hasUrl) return msg.both
  if (!hasUrl) return msg.url
  if (!approved) return msg.approval
  return null
}

export function scheduleError(item: Pick<ContentItem, 'approval'>, who: string): string | null {
  return item.approval === 'approved' ? null : `${who} must approve this item before it can be marked scheduled.`
}

/** Same as the server: the Buffer connector runs every few minutes, so an approved time needs room. */
export const MIN_LEAD_MINUTES = 10
const TARGET_NAME: Record<PublishTarget['platform'], string> = { tiktok: 'TikTok', threads: 'Threads', x: 'X' }

/** Why a platform version cannot be approved for Buffer yet, or null. Mirrors the server's rule. */
export function targetApproveError(item: Pick<ContentItem, 'approval' | 'mediaUrl'>, t: PublishTarget, who: string, now = Date.now()): string | null {
  const name = TARGET_NAME[t.platform]
  if (item.approval !== 'approved') return `${who} must approve this item before its ${name} version.`
  if (!t.caption.trim()) return `Write the ${name} caption first.`
  const at = Date.parse(t.scheduledAt)
  if (!Number.isFinite(at) || at < now + MIN_LEAD_MINUTES * 60_000) return `Pick a ${name} publish time at least ${MIN_LEAD_MINUTES} minutes from now.`
  if (t.platform === 'tiktok' && !item.mediaUrl) return 'TikTok needs a video. Add the public media link first.'
  return null
}

/** A media link Buffer can fetch: public https, not a share page. Empty is fine (text-only posts). */
export const mediaUrlError = (url: string) =>
  !url || /^https:\/\/\S+$/.test(url.trim()) ? (/(drive\.google|dropbox|icloud)\.com/i.test(url) ? 'Share links from Drive, Dropbox or iCloud ask for a login. Use a direct public file link.' : null) : 'Use a public https link.'

export function replyApproveError(e: Pick<Engagement, 'draftReply' | 'category'>, who: string): string | null {
  if (e.category === 'sensitive') return `Sensitive items go to ${who}. Escalate instead of approving a reply.`
  if (!e.draftReply.trim()) return 'Write a draft reply first.'
  return null
}

/** Flags a reply that repeats one already used, so replies stay non-repetitive. */
export function isRepeatReply(draft: string, others: Engagement[], selfId: string) {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const d = norm(draft)
  return !!d && others.some((o) => o.id !== selfId && norm(o.draftReply) === d)
}

/** Text a reply must never contain: no prices, no promised DMs or delivery times. */
export function replyRiskWarnings(draft: string, who: string): string[] {
  const out: string[] = []
  if (/[$€£]\s?\d|\bprice\b|\bquote\b/i.test(draft)) out.push(`Mentions pricing. Do not quote prices without ${who}’s approval.`)
  if (/\b(dm|dm'd|messaged|sent you|check your (inbox|dms?))\b/i.test(draft))
    out.push('Mentions a DM. Only promise a DM if delivery is real and approved.')
  if (/\b(within|in) \d+ ?(min|minutes|hours?|hrs?)\b/i.test(draft)) out.push('Promises a response time.')
  if (/\bguarantee/i.test(draft)) out.push('Contains a guarantee.')
  return out
}

/** Next sequential id like C-010. Only ids of exactly that form count (not e.g. H-AUDIT-2026-11-05). */
export const nextId = (prefix: string, existing: { id: string }[]) => {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`)
  const max = existing.reduce((m, e) => {
    const n = Number(pattern.exec(e.id)?.[1])
    return Number.isFinite(n) && n > m ? n : m
  }, 0)
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}

const DAY_MS = 86_400_000
/** A handoff nobody acknowledged within 24 hours is flagged in the dashboard. */
export const isOverdue = (h: Pick<Handoff, 'acknowledged' | 'createdAt'>, now = Date.now()) => !h.acknowledged && now - Date.parse(h.createdAt) > DAY_MS

export type DecisionState = 'approved' | 'changes_requested' | 'killed' | 'open'

/** Where an item stands for the creator's decision buttons. A decision already made is shown greyed out. */
export const decisionState = (status: string, approval: string): DecisionState =>
  status === 'killed' ? 'killed' : approval === 'approved' && status !== 'needs_review' ? 'approved' : approval === 'changes_requested' ? 'changes_requested' : 'open'
