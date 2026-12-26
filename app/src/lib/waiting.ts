import type { AppState, Platform } from './types'
import { BRIEF_FIELDS, ENGAGEMENT_PLATFORM, PLATFORM, UNKNOWN } from './labels'

export interface Waiting {
  key: string
  kind: 'content' | 'version' | 'failed' | 'reply' | 'target' | 'escalation' | 'delivery' | 'lead'
  title: string
  detail: string
  href: string
  platform?: Platform | 'instagram'
  /** Sort key: the date it matters by. */
  at: string
}

export const KIND_LABEL: Record<Waiting['kind'], string> = {
  failed: 'Failed in Buffer',
  escalation: 'Escalations',
  content: 'Content to approve',
  version: 'Versions to approve',
  delivery: 'Automatic DMs to check',
  reply: 'Replies to approve',
  target: 'Reply targets',
  lead: 'New leads',
}
const ORDER = Object.keys(KIND_LABEL) as Waiting['kind'][]
const UNCONFIRMED_AFTER = 30 * 60_000

/** Everything that needs the creator's yes, in one list. If it blocks on her, it is here. */
export function waitingOn(s: AppState, now: number): Waiting[] {
  const out: Waiting[] = []
  for (const c of s.content) {
    const href = `/studio?run=${encodeURIComponent(c.id)}`
    const title = c.title || 'Untitled'
    const targets = c.targets ?? []
    for (const t of targets) {
      if (t.status === 'failed') out.push({ key: `${c.id}-${t.platform}`, kind: 'failed', title, detail: `${PLATFORM[t.platform]}: ${t.error}`, href, platform: t.platform, at: t.scheduledAt })
      if (t.status === 'draft' && t.caption.trim() && c.approval === 'approved') out.push({ key: `${c.id}-${t.platform}`, kind: 'version', title, detail: `${PLATFORM[t.platform]} version, not approved yet`, href, platform: t.platform, at: t.scheduledAt || c.plannedDate })
    }
    // Changes requested on a draft: the agent has it. It comes back here once it is up for review again.
    if (c.approval !== 'approved' && (c.status === 'needs_review' || (c.status === 'draft' && c.approval === 'pending')))
      out.push({ key: c.id, kind: 'content', title, detail: `${targets.length ? targets.map((t) => PLATFORM[t.platform]).join(', ') : PLATFORM[c.platform]} · planned ${c.plannedDate}`, href, platform: targets[0]?.platform ?? c.platform, at: c.plannedDate })
  }
  for (const e of s.engagements) {
    if (!['new', 'drafted', 'escalated'].includes(e.status)) continue
    const kind = e.status === 'escalated' ? 'escalation' : e.kind === 'outreach' ? 'target' : 'reply'
    out.push({ key: e.id, kind, title: e.author ? `@${e.author.replace(/^@/, '')}` : e.id, detail: `${ENGAGEMENT_PLATFORM[e.platform]} · ${e.comment}`, href: `/engagement#${e.id}`, platform: e.platform, at: e.createdAt })
  }
  for (const d of s.deliveries)
    if (d.status === 'issued' && now - Date.parse(d.issuedAt) > UNCONFIRMED_AFTER)
      out.push({ key: d.id, kind: 'delivery', title: d.recipient, detail: `${d.keyword} DM was permitted but never confirmed. Check the conversation.`, href: '/engagement#campaigns', platform: d.platform, at: d.issuedAt })
  for (const l of s.leads) if (l.status === 'new') out.push({ key: l.id, kind: 'lead', title: l.handle || l.id, detail: l.summary, href: '/revenue', at: l.createdAt })
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.at.localeCompare(b.at))
}

export const unknownBriefFields = (s: AppState) => BRIEF_FIELDS.filter((f) => s.brief[f.key].value.trim() === UNKNOWN || !s.brief[f.key].value.trim())

/** Posts that cannot go out until the creator decides. */
export const gateCount = (xs: Waiting[]) => xs.filter((w) => w.kind === 'content' || w.kind === 'version' || w.kind === 'failed').length
