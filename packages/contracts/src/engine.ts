/**
 * The growth engine's rules as pure functions, shared by the API and the dashboard so both give the same answer.
 * No imports beyond types: the dashboard bundles this file for the browser.
 */
import type { Checkpoint, EngagementPlatform, HookKind, Platform, ReplyStatus, TargetCheckpoint } from './domain'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// ---------- people ----------

/** Every name a person goes by in an author field: each @handle, and the display name around them. "Star Trade @startech" → startech, startrade. */
const names = (s: string) => {
  const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}_.]/gu, '')
  const handles = [...s.matchAll(/@([\w.]+)/g)].map((m) => key(m[1]))
  return new Set([...handles, key(s.replace(/@[\w.]+/g, ''))].filter(Boolean))
}
export const samePerson = (a: string, b: string) => {
  const x = names(a)
  return [...names(b)].some((n) => x.has(n))
}
/** One stable key per person: the handle when there is one, else the display name. Empty when nobody is named. */
export const personKey = (author: string) => [...names(author)][0] ?? ''

export interface QueueItem {
  id: string
  platform: EngagementPlatform
  author: string
  comment: string
  keyword: string
  sourcePost: string
  postUrl?: string
  kind?: 'inbound' | 'outreach'
  channel?: 'comment' | 'dm'
  status: ReplyStatus
  note: string
  draftReply: string
  category: string
  createdAt: string
  sendAfter?: string
}

/** Notes that mean the person already got an answer: the agent sent it, or found the creator already replied or DM'd. */
const HANDLED = /sent by|already (replied|dm'?d|messaged|handled)/i
/** This item's person already got an answer (marked posted or sent, or a note saying so). */
export const alreadyHandled = (o: { status: ReplyStatus; note?: string }) => o.status === 'posted_by_day' || o.status === 'sent_by_agent' || HANDLED.test(o.note ?? '')
/** Earlier contact that means nobody should send this person anything without checking: answered, or dismissed. */
export const earlierContact = (o: { status: ReplyStatus; note?: string }) => alreadyHandled(o) || o.status === 'dismissed'
/** Other queue items for the same person on the same platform, matched on any @handle or display name. */
export const sameRecipient = <T extends Pick<QueueItem, 'id' | 'platform' | 'author'>>(e: Pick<QueueItem, 'id' | 'platform' | 'author'>, all: T[]): T[] =>
  personKey(e.author) ? all.filter((o) => o.id !== e.id && o.platform === e.platform && samePerson(o.author, e.author)) : []

// ---------- keyword campaigns ----------

const tokens = (s: string): string[] => s.toUpperCase().match(/[A-Z0-9]+/g) ?? []
/** A keyword matches as a whole word or phrase, also when a multi-word keyword is typed joined together. */
export function keywordMatches(comment: string, keyword: string) {
  const c = tokens(comment)
  const k = tokens(keyword)
  if (!k.length) return false
  return c.includes(k.join('')) || c.some((_, i) => k.every((t, j) => c[i + j] === t))
}

/** A post link reduced to what identifies it: the video id when there is one, else the URL without query or trailing slash. */
export const postKey = (url: string) => /\/video\/(\d+)/.exec(url)?.[1] ?? url.trim().split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()

export interface Campaign {
  id: string
  keyword: string
  deliveryMethod: string
  replyTemplate: string
  active: boolean
  resourceId?: string
  postUrls?: string[]
  autoSend?: boolean
  autoSendText?: string
}

/** Whether a campaign applies to a comment on this post. A campaign without posts applies everywhere. */
export const postMatches = (r: { postUrls?: string[] }, ...posts: (string | undefined)[]) =>
  !r.postUrls?.length || posts.some((p) => !!p?.trim() && r.postUrls!.some((u) => postKey(u) === postKey(p)))

export const isDmCampaign = (r: { deliveryMethod: string }) => /\bdm\b/i.test(r.deliveryMethod)

/** Strip links, control characters and excess length so an adversarial display name cannot inject into a permitted DM. */
const cleanTemplateName = (name: string) =>
  name
    .replace(/https?:\/\/\S+|www\.\S+|\S+\.\S+\/\S*/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^@/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)

/** A campaign's starting reply for one person: {name} becomes their name or handle. */
export const fillTemplate = (template: string, name: string) => template.replaceAll('{name}', cleanTemplateName(name) || 'there')

/** The campaign's one DM, with its resource link: what the creator reads when switching auto-send on. {name} stays a placeholder. */
export const campaignDm = (r: Pick<Campaign, 'replyTemplate'>, resource: { url: string } | null | undefined) => {
  const t = r.replyTemplate.trim()
  if (!resource) return t
  return t.includes('{link}') ? t.replaceAll('{link}', resource.url) : t.includes(resource.url) ? t : `${t}\n\n${resource.url}`
}

/** Why auto-send cannot be switched on for this campaign, or null. */
export function autoSendError(r: Campaign, resource: { url: string } | null | undefined): string | null {
  const missing = [!r.active && 'an active campaign', !isDmCampaign(r) && 'DM as the delivery method', !r.replyTemplate.trim() && 'the exact DM', !resource && 'a resource to deliver', !r.postUrls?.length && 'the posts it covers'].filter(Boolean)
  return missing.length ? `Auto-send needs ${missing.join(', ')}.` : null
}

/** Why this item gets no automatic DM from this campaign, or null when it may. The comment itself must hold the keyword. */
export function autoSendRefusal(r: Campaign, resource: { url: string } | null | undefined, e: QueueItem, all: QueueItem[]): string | null {
  if (!r.autoSend) return `Auto-send is off for ${r.keyword}. The creator approves each DM.`
  const setup = autoSendError(r, resource)
  if (setup) return setup
  if (campaignDm(r, resource) !== r.autoSendText) return `The ${r.keyword} DM changed since auto-send was switched on. The creator must switch it on again.`
  if (e.kind === 'outreach') return 'Outreach items never get an automatic DM.'
  if (e.channel === 'dm') return 'Direct messages never trigger an automatic campaign DM.'
  if (!keywordMatches(e.comment, r.keyword)) return `The comment does not contain ${r.keyword}.`
  if (!postMatches(r, e.postUrl, e.sourcePost)) return `That post is not one of the ${r.keyword} campaign's posts.`
  if (!personKey(e.author)) return 'Nobody is named on this item.'
  if (e.category === 'sensitive' || e.category === 'spam') return `${e.category === 'spam' ? 'Spam' : 'Sensitive'} items never get an automatic DM.`
  if (e.status !== 'new' && e.status !== 'drafted') return `The item is ${e.status}, not waiting.`
  const earlier = sameRecipient(e, all).filter(earlierContact)
  if (alreadyHandled(e) || earlier.length) return `Already in contact with this person${earlier.length ? ` (${earlier.map((o) => o.id).join(', ')})` : ''}. The creator decides.`
  return null
}

// ---------- stagger queue ----------

export const STAGGER = { gapMinutes: 12, dailyCap: 20 }
export interface StaggerSettings {
  replyGapMinutes?: number
  replyDailyCap?: number
}
/** The next free time to send one reply: a gap after the last one, and never more than the cap in any 24 hours. */
export function nextSlot(taken: (string | undefined)[], now: number, s: StaggerSettings = {}): string {
  const gap = (s.replyGapMinutes ?? STAGGER.gapMinutes) * 60_000
  const cap = s.replyDailyCap ?? STAGGER.dailyCap
  const times = taken.map((t) => Date.parse(t ?? '')).filter(Number.isFinite).sort((a, b) => a - b)
  const afterLast = times.length ? times.at(-1)! + gap : now
  const afterCap = times.length >= cap ? times.at(-cap)! + DAY : now
  return new Date(Math.max(now, afterLast, afterCap)).toISOString()
}

// ---------- grounded drafts ----------

export interface Grounding {
  campaign: { id: string; keyword: string } | null
  resource: { id: string; name: string; url: string } | null
  /** Earlier items with the same person, oldest first. */
  history: { id: string; at: string; comment: string; reply: string; status: ReplyStatus }[]
  /** The creator's own words the draft may use: verified brief fields only. */
  facts: { key: string; value: string }[]
  boundaries: string
  resources: { id: string; name: string; url: string; description: string }[]
  /** Replies the creator approved before: the voice to match. */
  voice: string[]
}

const FACT_KEYS = ['offers', 'approvedClaims', 'publicResources', 'projectCapabilities', 'landingPage', 'contactRoute', 'idealAudience']
const known = (v?: string) => !!v?.trim() && v.trim() !== 'UNKNOWN'

/** Everything a reply draft may stand on: this person's history, the campaign and resource, verified facts, and approved replies as voice. */
export function groundingFor(
  e: QueueItem,
  w: { engagements: QueueItem[]; keywords: Campaign[]; resources: { id: string; name: string; url: string; description: string }[]; brief: Record<string, { value: string; verified: boolean }> },
): Grounding {
  const campaign = w.keywords.find((r) => r.active && (keywordMatches(e.comment, r.keyword) || (!!e.keyword.trim() && keywordMatches(e.keyword, r.keyword))) && postMatches(r, e.postUrl, e.sourcePost)) ?? null
  const resource = campaign ? w.resources.find((r) => r.id === campaign.resourceId) ?? null : null
  return {
    campaign: campaign && { id: campaign.id, keyword: campaign.keyword },
    resource: resource && { id: resource.id, name: resource.name, url: resource.url },
    history: sameRecipient(e, w.engagements)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((o) => ({ id: o.id, at: o.createdAt, comment: o.comment, reply: alreadyHandled(o) ? o.draftReply : '', status: o.status })),
    facts: FACT_KEYS.filter((k) => w.brief[k]?.verified && known(w.brief[k]?.value)).map((key) => ({ key, value: w.brief[key].value })),
    boundaries: known(w.brief.boundaries?.value) ? w.brief.boundaries.value : 'UNKNOWN',
    resources: w.resources.map(({ id, name, url, description }) => ({ id, name, url, description })),
    voice: w.engagements
      .filter((o) => o.id !== e.id && (o.status === 'posted_by_day' || o.status === 'sent_by_agent' || o.status === 'approved') && o.draftReply.trim())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map((o) => o.draftReply),
  }
}

/** Numbers and links in a draft that nothing in its grounding backs up. */
export function ungrounded(draft: string, g: Grounding, comment = ''): string[] {
  const basis = [comment, ...g.facts.map((f) => f.value), ...g.resources.flatMap((r) => [r.name, r.url, r.description]), ...g.history.flatMap((h) => [h.comment, h.reply])].join(' ')
  const links = draft.match(/https?:\/\/[^\s)]+/g) ?? []
  const numbers = draft.replace(/https?:\/\/\S+/g, '').match(/\d[\d,.]*\d%?|\d%?/g) ?? []
  const seen = new Set(basis.match(/\d[\d,.]*\d%?|\d%?/g) ?? [])
  return [
    ...links.filter((l) => !basis.includes(l.replace(/[.,!?]+$/, ''))).map((l) => `Link not in your resources: ${l}`),
    ...[...new Set(numbers)].filter((n) => !seen.has(n)).map((n) => `Number with no source: ${n}`),
  ]
}

// ---------- hooks and what worked ----------

export const CHECKPOINT_HOURS: Record<Checkpoint, number> = { h24: 24, h72: 72, d7: 168 }
export const CHECKPOINT_LABEL: Record<Checkpoint, string> = { h24: '24h', h72: '72h', d7: '7 days' }
/** Buffer refreshes once a day, so each window is one day. A later read is a different age and never stands in for a missed one. */
export const CHECKPOINT_WINDOW = 24

/** The checkpoint a measurement of this age belongs to, or null (too early, between windows, or too late). */
export const checkpointFor = (ageHours: number): Checkpoint | null =>
  (Object.keys(CHECKPOINT_HOURS) as Checkpoint[]).find((c) => ageHours >= CHECKPOINT_HOURS[c] && ageHours < CHECKPOINT_HOURS[c] + CHECKPOINT_WINDOW) ?? null

interface Post {
  id: string
  title: string
  status: string
  format: string
  pillar: string
  audience: string
  objective: string
  hookCuriosity: string
  hookOpinion: string
  hookOutcome: string
  leadHook?: HookKind
  targets?: { platform: Platform; status: string; scheduledAt: string; sentAt?: string; liveUrl: string; checkpoints?: Partial<Record<Checkpoint, TargetCheckpoint>> }[]
}

export const hookText = (c: Pick<Post, 'hookCuriosity' | 'hookOpinion' | 'hookOutcome'>, kind: HookKind) => ({ curiosity: c.hookCuriosity, opinion: c.hookOpinion, outcome: c.hookOutcome })[kind]

export interface HookRow {
  contentItemId: string
  title: string
  hook: string
  kind: HookKind | null
  format: string
  platform: Platform
  liveUrl: string
  measuredAt: string
  /** Impressions on X, where views count video plays only; views everywhere else. Never one in place of the other. */
  reach: number | null
  impressions: number | null
  engagementRate: number | null
  /** Reach against the median post on this platform at the same checkpoint. */
  velocity: number | null
  /** Share of this platform's posts, at the same checkpoint, that this one beat (0 to 100). */
  score: number | null
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
/** Below this many measured posts, a comparison is a clue and not a result. */
export const MIN_POSTS = 3

/** Every live post on one platform at one checkpoint, best first. Posts without that checkpoint are left out, never counted as 0. */
export function hookRows(content: Post[], platform: Platform, checkpoint: Checkpoint): HookRow[] {
  const rows = content.flatMap((c) =>
    (c.targets ?? [])
      .filter((t) => t.platform === platform && t.status === 'sent' && t.checkpoints?.[checkpoint] && checkpointFor(t.checkpoints[checkpoint].ageHours) === checkpoint)
      .map((t): HookRow => {
        const m = t.checkpoints![checkpoint]!
        // Buffer sends 0 for a metric the platform left out, so a 0 is not a measurement.
        const v = (type: string) => m.values.find((x) => x.type === type)?.value || null
        const reach = v(platform === 'x' ? 'impressions' : 'views')
        const reactions = v('reactions')
        const comments = v('comments')
        const reported = v('engagementRate')
        return {
          contentItemId: c.id,
          title: c.title,
          hook: c.leadHook ? hookText(c, c.leadHook) : '',
          kind: c.leadHook ?? null,
          format: c.format,
          platform,
          liveUrl: t.liveUrl,
          measuredAt: m.measuredAt,
          reach,
          impressions: v('impressions'),
          engagementRate: reported ?? (reach && reactions != null && comments != null ? ((reactions + comments + (v('shares') ?? 0) + (v('reposts') ?? 0)) / reach) * 100 : null),
          velocity: null,
          score: null,
        }
      }),
  )
  const reaches = rows.flatMap((r) => (r.reach == null ? [] : [r.reach]))
  const mid = median(reaches)
  return rows
    .map((r) => {
      if (r.reach == null || reaches.length < MIN_POSTS) return r
      const below = reaches.filter((x) => x < r.reach!).length
      return { ...r, velocity: mid ? r.reach / mid : null, score: (below / (reaches.length - 1)) * 100 }
    })
    .sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1))
}

export interface HookAnswer {
  platform: Platform
  checkpoint: Checkpoint
  kinds: { kind: HookKind; posts: number; medianReach: number | null; medianEngagementRate: number | null }[]
  /** Set only when the two best formats both have MIN_POSTS measured posts and one is ahead. */
  winner: HookKind | null
  answer: string
  rows: HookRow[]
}

/** "Which hook format wins?" for one platform at one post age. Says UNKNOWN until there is enough to compare. */
export function hookWinner(content: Post[], platform: Platform, checkpoint: Checkpoint): HookAnswer {
  const rows = hookRows(content, platform, checkpoint)
  const kinds = (['curiosity', 'opinion', 'outcome'] as const)
    .map((kind) => {
      const of = rows.filter((r) => r.kind === kind && r.reach != null)
      return { kind, posts: of.length, medianReach: median(of.map((r) => r.reach!)), medianEngagementRate: median(of.flatMap((r) => (r.engagementRate == null ? [] : [r.engagementRate]))) }
    })
    .sort((a, b) => (b.medianReach ?? -1) - (a.medianReach ?? -1))
  const ready = kinds.filter((k) => k.posts >= MIN_POSTS)
  const winner = ready.length >= 2 && ready[0].medianReach! > ready[1].medianReach! ? ready[0].kind : null
  const at = CHECKPOINT_LABEL[checkpoint]
  const measured = kinds.reduce((n, k) => n + k.posts, 0)
  const answer = winner
    ? `${winner[0].toUpperCase()}${winner.slice(1)} hooks lead at ${at}: median reach ${Math.round(ready[0].medianReach!).toLocaleString('en-US')} against ${Math.round(ready[1].medianReach!).toLocaleString('en-US')} for ${ready[1].kind}.`
    : ready.length >= 2
      ? `No difference yet at ${at}: the top two hook formats tie.`
      : `UNKNOWN. Two hook formats need ${MIN_POSTS} measured posts each at ${at}; ${measured} measured so far.`
  return { platform, checkpoint, kinds, winner, answer, rows }
}

export interface NextBriefIdea {
  title: string
  platform: Platform
  pillar: string
  format: string
  audience: string
  objective: string
  leadHook?: HookKind
  hook: string
  talkingPoints: string
  /** The measured post this comes from. */
  learnedFrom: string
}

/** The next brief, built from this platform's best measured post. Null until two posts can be compared at the same age. */
export function nextBrief(content: Post[], platform: Platform): NextBriefIdea | null {
  for (const checkpoint of ['d7', 'h72', 'h24'] as const) {
    const rows = hookRows(content, platform, checkpoint).filter((r) => r.reach != null)
    if (rows.length < 2 || rows[0].reach === rows.at(-1)!.reach) continue
    const best = rows[0]
    const worst = rows.at(-1)!
    const c = content.find((x) => x.id === best.contentItemId)!
    const at = CHECKPOINT_LABEL[checkpoint]
    const n = (v: number | null) => Math.round(v ?? 0).toLocaleString('en-US')
    return {
      title: `Follow-up: ${c.title}`,
      platform,
      pillar: c.pillar,
      format: c.format,
      audience: c.audience,
      objective: `Repeat what worked in ${c.id} and change one thing.`,
      ...(best.kind ? { leadHook: best.kind } : {}),
      hook: best.hook,
      talkingPoints: [
        `What worked: "${c.title}" reached ${n(best.reach)} at ${at}; "${worst.title}" reached ${n(worst.reach)} at the same age.`,
        `Keep: ${[best.kind && `the ${best.kind} hook`, c.format && `the ${c.format.toLowerCase()} format`].filter(Boolean).join(' and ') || 'the topic'}.`,
        'Change one thing: ',
      ].join('\n'),
      learnedFrom: `${c.id} · ${platform} · ${at}`,
    }
  }
  return null
}

export interface WeekSummary {
  platform: Platform
  followers: { start: number; end: number; net: number } | null
  best: HookRow | null
  weakest: HookRow | null
  next: string
}

/** What grew, what flopped and what to make next, one platform at a time. `from` and `to` are ISO dates. */
export function weekSummary(content: Post[], snapshots: { platform: Platform; date: string; count: number }[], platform: Platform, from: string, to: string): WeekSummary {
  const inWeek = snapshots.filter((s) => s.platform === platform && s.date >= from && s.date <= to).sort((a, b) => a.date.localeCompare(b.date))
  const followers = inWeek.length >= 2 ? { start: inWeek[0].count, end: inWeek.at(-1)!.count, net: inWeek.at(-1)!.count - inWeek[0].count } : null
  const posts = content.filter((c) => (c.targets ?? []).some((t) => {
    const day = (t.sentAt ?? t.scheduledAt).slice(0, 10)
    return t.platform === platform && day >= from && day <= to
  }))
  const rows = hookRows(posts, platform, 'h24').filter((r) => r.reach != null)
  const idea = nextBrief(content, platform)
  return {
    platform,
    followers,
    best: rows.length >= 2 ? rows[0] : null,
    weakest: rows.length >= 2 ? rows.at(-1)! : null,
    next: idea ? `${idea.title} (from ${idea.learnedFrom}).` : 'UNKNOWN. Needs two posts measured at the same age.',
  }
}
