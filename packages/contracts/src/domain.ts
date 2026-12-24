/**
 * Document shapes for every collection: the source of truth for field names (the OpenAPI spec is generated
 * from the DTOs next to these). Every document has a string business `id` (e.g. C-001), never a database id,
 * which keeps a later move from MongoDB to relational tables straightforward.
 */
import type { Metric } from './unknown'

export const PLATFORMS = ['tiktok', 'x', 'threads'] as const
export type Platform = (typeof PLATFORMS)[number]
/** Platforms the creative agent reads and records itself (weekly). X stays with the analyst. */
export const CREATIVE_PLATFORMS = ['tiktok', 'threads'] as const satisfies readonly Platform[]
/** Where engagement comes from. Instagram is queue-only until snapshots track more than one account per platform. */
export const ENGAGEMENT_PLATFORMS = [...PLATFORMS, 'instagram'] as const
export type EngagementPlatform = (typeof ENGAGEMENT_PLATFORMS)[number]
/** Engagement platforms the creative agent queues. */
export const CREATIVE_ENGAGEMENT_PLATFORMS = [...CREATIVE_PLATFORMS, 'instagram'] as const satisfies readonly EngagementPlatform[]
export const OWNERS = ['creator', 'analyst', 'creative'] as const
export type Owner = (typeof OWNERS)[number]
/** Credential roles: the three authors plus the scheduler, which can only dispatch events. */
export const ROLES = [...OWNERS, 'worker'] as const
export type Role = (typeof ROLES)[number]

export interface WriteMeta {
  createdBy: string
  createdRole: Role
  createdAt: string
  createdSource: string
  updatedBy: string
  updatedRole: Role
  updatedAt: string
  updatedSource: string
}

export interface BaseDoc {
  id: string
  demo?: boolean
  _meta?: WriteMeta
}

export const CONTENT_STATUSES = ['idea', 'draft', 'needs_review', 'approved', 'scheduled', 'published', 'failed', 'killed'] as const
export type ContentStatus = (typeof CONTENT_STATUSES)[number]
export const APPROVALS = ['pending', 'approved', 'changes_requested'] as const
export type Approval = (typeof APPROVALS)[number]
export const PILLARS = ['build', 'commentary', 'founder', 'travel', 'business'] as const
export const MODES = ['spontaneous', 'educational', 'founder'] as const

export const ENGAGEMENT_RATE_FORMULA = '(likes + comments + shares) / views × 100'
export const METRIC_CHECKPOINTS = ['24h', '72h', '7d'] as const
export type MetricCheckpointKey = (typeof METRIC_CHECKPOINTS)[number]

export interface PostMetrics {
  views?: number
  likes?: number
  avgWatchSec?: number
  completionPct?: number
  shares?: number
  saves?: number
  comments?: number
  profileVisits?: number
  follows?: number
  sameCohort?: boolean
  ageHours?: number
  measuredAt?: string
  source?: string
}

/**
 * One platform version of a content item, published through Buffer.
 * draft → approved (creator) → scheduled (Buffer connector) → sent, or failed / cancelled. A sent version is live and never changes.
 */
export const TARGET_STATUSES = ['draft', 'approved', 'scheduled', 'sent', 'failed', 'cancelled'] as const
export type TargetStatus = (typeof TARGET_STATUSES)[number]

/** Buffer's metric units: a count, or a percentage between 0 and 100. */
export const TARGET_METRIC_UNITS = ['count', 'percentage'] as const

/** One metric Buffer read from the platform, under Buffer's normalised type (e.g. views, reactions, comments). */
export interface TargetMetric {
  type: string
  name: string
  value: number
  unit: (typeof TARGET_METRIC_UNITS)[number]
}

/**
 * A sent version's metrics as Buffer last reported them. A metric Buffer did not report is absent (UNKNOWN), never 0;
 * an empty list means Buffer had none yet.
 */
export interface TargetMetrics {
  source: 'buffer'
  /** When Buffer last refreshed them from the platform (Buffer's metricsUpdatedAt). Empty until Buffer has. */
  measuredAt: string
  /** When the Buffer connector read them. */
  readAt: string
  values: TargetMetric[]
}

export interface PublishTarget {
  platform: Platform
  caption: string
  /** When Buffer publishes it: an ISO date-time chosen by the creator. */
  scheduledAt: string
  status: TargetStatus
  /** Buffer's post id while a post exists in Buffer. Empty otherwise. */
  bufferPostId: string
  /** The live post, once Buffer reports it sent. */
  liveUrl: string
  /** Why Buffer could not schedule or publish it. */
  error: string
  /** Read from Buffer once the version is sent. Unset until then. */
  metrics?: TargetMetrics
  /** Immutable checkpoints captured by Buffer metrics sync at 24h, 72h, and 7d post-publish. */
  metricCheckpoints?: Partial<Record<MetricCheckpointKey, TargetMetrics>>
  /** Set by the creator when retrying a failed version: once Buffer's post is deleted, it returns to draft. Only while cancelled. */
  retry?: boolean
}

export interface ContentItem extends BaseDoc {
  title: string
  owner: Owner
  status: ContentStatus
  platform: Platform
  plannedDate: string
  pillar: (typeof PILLARS)[number]
  format: string
  mode: (typeof MODES)[number]
  objective: string
  audience: string
  hookCuriosity: string
  hookOpinion: string
  hookOutcome: string
  talkingPoints: string
  visuals: string
  caption: string
  hashtags: string
  cta: string
  xAdaptation: string
  claimSource: string
  approval: Approval
  experimentId: string
  url: string
  publishedAt: string
  metrics: PostMetrics
  /** Public https link to the video or image Buffer fetches when it publishes. Unset on older items. */
  mediaUrl?: string
  /** Platform versions to publish through Buffer, at most one per platform. Unset on older items. */
  targets?: PublishTarget[]
  /** Which hook angle was chosen for filming/posting, so analytics can query winning hook formats. */
  selectedHook?: (typeof HOOK_KINDS)[number]
  /** Content item whose measured results inspired this brief (closes the measure-and-learn loop). */
  sourceItemId?: string
  /** Per-video promo/coupon code revealed in this video, if any. */
  couponCode?: string
}

export const INBOX_SOURCES = ['manual', 'threads_connector', 'buffer_community', 'agent_sweep', 'keyword_campaign'] as const
export type InboxSource = (typeof INBOX_SOURCES)[number]

export const COMMENT_CATEGORIES = ['question', 'technical', 'appreciation', 'criticism', 'client_inquiry', 'collaboration', 'spam', 'sensitive'] as const
export const REPLY_STATUSES = ['new', 'drafted', 'approved', 'posted_by_day', 'sent_by_agent', 'escalated', 'dismissed'] as const
export type ReplyStatus = (typeof REPLY_STATUSES)[number]
/** How a reply is delivered: publicly under the comment, or as a direct message. */
export const REPLY_CHANNELS = ['comment', 'dm'] as const
export type ReplyChannel = (typeof REPLY_CHANNELS)[number]

export interface Engagement extends BaseDoc {
  platform: EngagementPlatform
  /** The creator's account it came in on, e.g. a personal or a brand handle. Empty when there is only one. */
  account: string
  sourcePost: string
  author: string
  comment: string
  keyword: string
  category: (typeof COMMENT_CATEGORIES)[number]
  draftReply: string
  /** Unset on older items: a DM campaign item is a DM, anything else a comment reply. */
  channel?: ReplyChannel
  /** Where this inbox item originated: unified queue of record across connectors and Buffer Community. */
  inboxSource?: InboxSource
  status: ReplyStatus
  leadId: string
  note: string
  createdAt: string
  updatedAt: string
}

export const HANDOFF_TYPES = ['analysis', 'brief', 'result', 'question', 'approval'] as const
export type HandoffType = (typeof HANDOFF_TYPES)[number]

export interface Ref {
  collection: string
  id: string
}

/** The conversation between the agents and the creator. Every handoff hangs off a content item (or a daily audit id). */
export interface Handoff extends BaseDoc {
  contentItemId: string
  from: Owner
  to: Owner
  type: HandoffType
  /** Markdown. */
  body: string
  /** What this handoff is about or cites, e.g. a brief, snapshot or experiment. */
  refs: Ref[]
  createdAt: string
  acknowledgedAt?: string
  acknowledgedBy?: Owner
}

export const EXPERIMENT_STATUSES = ['planned', 'running', 'done', 'stopped'] as const
export interface Experiment extends BaseDoc {
  hypothesis: string
  change: string
  audiencePillar: string
  posts: string
  primaryMetric: string
  baseline: string
  window: string
  result: string
  confidence: string
  nextAction: string
  status: (typeof EXPERIMENT_STATUSES)[number]
  /** The content item this result was measured on. Required when an agent logs it. */
  contentItemId?: string
}

export const LEAD_TYPES = ['client_inquiry', 'collaboration', 'partnership', 'sponsor'] as const
export const LEAD_STATUSES = ['new', 'day_reviewing', 'discovery_call', 'won', 'parked', 'lost'] as const
export interface Lead extends BaseDoc {
  handle: string
  platform: EngagementPlatform | 'other'
  type: (typeof LEAD_TYPES)[number]
  status: (typeof LEAD_STATUSES)[number]
  summary: string
  nextStep: string
  source: string
  attributedRevenue?: number
  revenueEvidence: string
  createdAt: string
}

export const SNAPSHOT_SOURCE_TYPES = ['platform_export', 'platform_api', 'analyst_agent', 'creative_agent', 'manual'] as const
export interface AudienceMetrics {
  followers: Metric
  following: Metric
  posts: Metric
  views7d: Metric
  views14d: Metric
  views28d: Metric
  /** Percent, e.g. 5.8 for 5.8%. */
  engagementRate: Metric
}
/** One platform on one date. Platforms are never combined into a total. */
export interface AudienceSnapshot extends BaseDoc {
  platform: Platform
  date: string
  source: string
  sourceType: (typeof SNAPSHOT_SOURCE_TYPES)[number]
  metrics: AudienceMetrics
  verified: boolean
}

export interface KeywordRule extends BaseDoc {
  keyword: string
  approvedResource: string
  deliveryMethod: string
  cta: string
  replyTemplate: string
  active: boolean
  /** The resource the reply delivers (resources collection). */
  resourceId: string
  /** Only comments on these posts count. Empty: any post. */
  postUrls: string[]
  /** Per-campaign auto-send switch. Off by default; only the creator can turn it on, with strict server guards. */
  autoSend?: boolean
}

/** Immutable audit log for every keyword campaign DM fulfillment: who, when, which post, exact text. */
export interface CampaignLog extends BaseDoc {
  campaignId: string
  keyword: string
  resourceId: string
  recipient: string
  platform: EngagementPlatform
  postUrl: string
  messageText: string
  sentAt: string
  sentBy: string
  engagementId?: string
}

export const DISCOVERY_STATUSES = ['new', 'drafted', 'approved', 'queued', 'completed', 'skipped'] as const
export type DiscoveryStatus = (typeof DISCOVERY_STATUSES)[number]

/** Daily fresh reply discovery target (Threads search etc.), deduped against all prior contacts and scheduled via stagger queue. */
export interface DiscoveryTarget extends BaseDoc {
  platform: EngagementPlatform
  query: string
  author: string
  postUrl: string
  postText: string
  discoveredAt: string
  status: DiscoveryStatus
  draftText: string
  groundedRefs: Ref[]
  groundedNotes: string
  priorContactIds: string[]
  staggerSlotAt: string
  staggerBatch: number
  engagementId: string
  note: string
}

/** Per-video promo/coupon code tied to a content item and an offer (e.g. REVAMP series 50% off AI Audit). */
export interface Coupon extends BaseDoc {
  code: string
  series: string
  contentItemId: string
  offerName: string
  discountPct: number
  stripeCouponId: string
  stripePromoCodeId: string
  active: boolean
  redemptionCount: number
  createdAt: string
}

export const REDEMPTION_SOURCES = ['stripe_webhook', 'manual'] as const
export type RedemptionSource = (typeof REDEMPTION_SOURCES)[number]
export const REDEMPTION_VERIFICATION_STATUSES = ['verified_stripe', 'pending_stripe_verification'] as const
export type RedemptionVerificationStatus = (typeof REDEMPTION_VERIFICATION_STATUSES)[number]

/** A coupon redemption (from Stripe checkout or manual log). Revenue evidence requires verified Stripe confirmation. */
export interface CouponRedemption extends BaseDoc {
  couponId: string
  code: string
  contentItemId: string
  customerHandle: string
  stripeSessionId: string
  amountPaid?: number
  discountApplied?: number
  currency: string
  redeemedAt: string
  leadId: string
  source: RedemptionSource
  verificationStatus?: RedemptionVerificationStatus
  verifiedAt?: string
}

export const TENANT_INDUSTRIES = ['creator', 'med_spa', 'realtor_team', 'saas', 'agency', 'other'] as const
export type TenantIndustry = (typeof TENANT_INDUSTRIES)[number]

export interface TenantApprovalGate {
  requireCreatorApproval: boolean
  bufferOrganizationId: string
  bufferChannels: Partial<Record<Platform, string>>
  allowKeywordAutoSend: boolean
}

/** Multi-tenant client workspace configuration: a second client is config, not a rewrite. */
export interface TenantConfig extends BaseDoc {
  name: string
  industry: TenantIndustry
  dbName: string
  active: boolean
  profile: Profile
  approvalGate: TenantApprovalGate
  discoveryQueries: string[]
  createdAt: string
}

/** Something the creator gives out, e.g. a guide or a product link. Agents read it; only the creator edits it. */
export interface Resource extends BaseDoc {
  name: string
  url: string
  description: string
}

export interface Task extends BaseDoc {
  title: string
  owner: Owner
  date: string
  done: boolean
  nextSmallestAction: string
}

export interface CheckIn extends BaseDoc {
  date: string
  kind: 'morning' | 'evening'
  fields: Record<string, string>
}

export interface AudienceReport extends BaseDoc {
  weekOf: string
  repeatedQuestions: string
  evidence: string
  objections: string
  requestedTopics: string
  businessSignals: string
  opportunities: string
  limitations: string
}

export interface BriefField {
  value: string
  verified: boolean
  source?: string
}

export interface AgentProfile {
  name: string
  role: string
}

export interface Profile {
  creatorName: string
  brandName: string
  company: string
  projectName: string
  handles: Record<string, string>
  agents: { analyst: AgentProfile; creative: AgentProfile }
  sample: boolean
  /** Optional private system prompt shared by both agents. Only returned to authenticated callers. */
  masterPrompt?: string
}

export interface Settings {
  campaignStart: string
  tiktokGoal: number
  weeklyTikTokTarget: number
  planChecks: Record<string, boolean>
  /** Search queries used for daily Threads/social reply discovery. */
  discoveryQueries?: string[]
  /** How many approved reply targets go into each staggered batch. */
  staggerBatchSize?: number
  /** Minutes between staggered batches so replies never fire all at once. */
  staggerIntervalMinutes?: number
  /** Opt-in switch for Buffer Community inbox ingestion. */
  bufferCommunityEnabled?: boolean
  /** Opt-in switch for daily Threads discovery sweeps. */
  threadsDiscoveryEnabled?: boolean
}

export type IntegrationState = 'on' | 'off' | 'waiting_on_host'

/** Host-level integration readiness & real agent heartbeats (booleans/timestamps only, never secrets). */
export interface HostIntegrationStatus {
  bufferPublishing: 'on' | 'waiting_on_host'
  bufferCommunity: IntegrationState
  threadsDiscovery: IntegrationState
  keywordDmSender: 'connected' | 'not_connected'
  stripeWebhook: 'configured' | 'waiting_on_host'
  agentHeartbeats: {
    analyst: string | null
    creative: string | null
  }
}

/** Singleton documents live in one collection keyed by id. */
export interface Singleton<T> extends BaseDoc {
  value: T
}

/** Status of anything an agent writes: a draft until the creator decides. */
export const DRAFT_STATUSES = ['draft', 'approved', 'changes_requested', 'killed'] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

interface CreativeDoc extends BaseDoc {
  contentItemId: string
  status: DraftStatus
  createdAt: string
}

export interface Brief extends CreativeDoc {
  /** The analysis handoff this brief is built on. No brief without a cited source. */
  sourceHandoffId: string
  objective: string
  audience: string
  talkingPoints: string
  cta: string
  xAdaptation: string
  claimSource: string
  body: string
}

export const HOOK_KINDS = ['curiosity', 'opinion', 'outcome', 'other'] as const
export interface Hook extends CreativeDoc {
  kind: (typeof HOOK_KINDS)[number]
  text: string
}

export interface Script extends CreativeDoc {
  body: string
}

export interface Caption extends CreativeDoc {
  platform: Platform
  text: string
  hashtags: string
}

export const EVENTS = ['daily_audit', 'brief_created', 'analysis_created', 'post_published', 'measure_request', 'x_refresh', 'weekly_refresh', 'engagement_sweep', 'threads_discovery', 'experiment_logged', 'approval_given'] as const
export type EventName = (typeof EVENTS)[number]

/** Body of every webhook POST. `handoffId` is the idempotency key. */
export interface WebhookPayload {
  event: EventName
  contentItemId: string
  handoffId: string
  from: Owner
  at: string
}

export const DELIVERY_STATUSES = ['pending', 'delivered', 'failed', 'no_listener'] as const
/** Outbox record for one event to one recipient. Id is `<event>:<handoffId>:<to>`, so a retry never duplicates work. */
export interface EventRecord extends BaseDoc {
  to: Owner
  payload: WebhookPayload
  status: (typeof DELIVERY_STATUSES)[number]
  attempts: number
  lastError?: string
  deliveredAt?: string
}

export const DECISIONS = ['approve', 'request_changes', 'kill'] as const
export type Decision = (typeof DECISIONS)[number]

/** One normalised card per content item: what each side said last, what waits on the creator, and the next action. */
export interface NextStep {
  contentItem: ContentItem
  latestAnalysis: Handoff | null
  latestResult: Handoff | null
  latestBrief: Brief | null
  openApprovals: Handoff[]
  overdueHandoffs: Handoff[]
  recommended: { action: string; owner: Owner }
}
