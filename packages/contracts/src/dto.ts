/**
 * Request DTOs for every route, validated by class-validator in the API (whitelist + forbidNonWhitelisted:
 * unknown fields are rejected). The OpenAPI spec is generated from these classes.
 */
import 'reflect-metadata'
import { PartialType } from '@nestjs/mapped-types'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator'
import { JSONSchema } from 'class-validator-jsonschema'
import {
  APPROVALS,
  COMMENT_CATEGORIES,
  CONTENT_STATUSES,
  DECISIONS,
  DISCOVERY_STATUSES,
  DRAFT_STATUSES,
  ENGAGEMENT_PLATFORMS,
  EXPERIMENT_STATUSES,
  HANDOFF_TYPES,
  HOOK_KINDS,
  INBOX_SOURCES,
  LEAD_STATUSES,
  LEAD_TYPES,
  MODES,
  OWNERS,
  PILLARS,
  PLATFORMS,
  REDEMPTION_SOURCES,
  REPLY_CHANNELS,
  REPLY_STATUSES,
  SNAPSHOT_SOURCE_TYPES,
  TARGET_METRIC_UNITS,
  TARGET_STATUSES,
  TENANT_INDUSTRIES,
  type AudienceSnapshot,
  type CheckIn,
  type ContentItem,
  type Decision,
  type DiscoveryStatus,
  type DraftStatus,
  type Engagement,
  type EngagementPlatform,
  type Experiment,
  type HandoffType,
  type InboxSource,
  type Lead,
  type Owner,
  type Platform,
  type RedemptionSource,
  type TargetStatus,
  type Task,
  type TenantIndustry,
} from './domain'
import { UNKNOWN } from './unknown'
import { ID_PATTERN, ISO_DATE, OptionalText, RequiredText } from './validation'

// ---------- shared ----------

/** A non-negative number or the literal "UNKNOWN". null is accepted and stored as UNKNOWN. Never 0 as a stand-in. */
export const IsMetric = (options?: ValidationOptions) => (target: object, key: string) => {
  ValidateBy(
    {
      name: 'isMetric',
      validator: {
        validate: (v: unknown) => v === UNKNOWN || v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0),
        defaultMessage: (a) => `${a?.property} must be a non-negative number or "UNKNOWN".`,
      },
    },
    options,
  )(target, key)
  JSONSchema(() => ({ oneOf: [{ type: 'number', minimum: 0 }, { type: 'string', enum: [UNKNOWN] }] }))(target, key)
}

export class RefDto {
  @RequiredText(64) collection: string
  @Matches(ID_PATTERN) id: string
}

// ---------- content ----------

export class PostMetricsDto {
  @IsOptional() @IsNumber() views?: number
  @IsOptional() @IsNumber() likes?: number
  @IsOptional() @IsNumber() avgWatchSec?: number
  @IsOptional() @IsNumber() completionPct?: number
  @IsOptional() @IsNumber() shares?: number
  @IsOptional() @IsNumber() saves?: number
  @IsOptional() @IsNumber() comments?: number
  @IsOptional() @IsNumber() profileVisits?: number
  @IsOptional() @IsNumber() follows?: number
  @IsOptional() @IsBoolean() sameCohort?: boolean
  @IsOptional() @IsNumber() ageHours?: number
  @IsOptional() @IsString() measuredAt?: string
  @IsOptional() @IsString() source?: string
}

export class TargetMetricDto {
  @RequiredText(64) type: string
  @RequiredText(200) name: string
  @IsNumber() @Min(0) value: number
  @IsIn(TARGET_METRIC_UNITS) unit: (typeof TARGET_METRIC_UNITS)[number]
}

export class TargetMetricsDto {
  @IsIn(['buffer']) source: 'buffer'
  @IsString() @Matches(/^(|\d{4}-\d{2}-\d{2}T\S+)$/, { message: 'measuredAt must be an ISO date-time or empty' }) measuredAt: string
  @IsISO8601() readAt: string
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => TargetMetricDto) values: TargetMetricDto[]
}

export class TargetMetricCheckpointsDto {
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TargetMetricsDto) '24h'?: TargetMetricsDto
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TargetMetricsDto) '72h'?: TargetMetricsDto
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TargetMetricsDto) '7d'?: TargetMetricsDto
}

export class PublishTargetDto {
  @IsIn(PLATFORMS) platform: Platform
  @OptionalText() caption?: string
  /** An ISO date-time, or empty while it is a draft. */
  @IsOptional() @Matches(/^(|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))$/, { message: 'scheduledAt must be an ISO date-time with a time zone' }) scheduledAt?: string
  @IsOptional() @IsIn(TARGET_STATUSES) status?: TargetStatus
  @OptionalText(200) bufferPostId?: string
  @IsOptional() @Matches(/^(|https:\/\/\S+)$/, { message: 'liveUrl must be an https link' }) @MaxLength(2000) liveUrl?: string
  @OptionalText(2000) error?: string
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TargetMetricsDto) metrics?: TargetMetricsDto
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TargetMetricCheckpointsDto) metricCheckpoints?: TargetMetricCheckpointsDto
  @IsOptional() @IsBoolean() retry?: boolean
}

export class CreateContentDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @OptionalText() title?: string
  @IsOptional() @IsIn(OWNERS) owner?: ContentItem['owner']
  @IsOptional() @IsIn(CONTENT_STATUSES) status?: ContentItem['status']
  @IsOptional() @IsIn(PLATFORMS) platform?: ContentItem['platform']
  @IsOptional() @Matches(ISO_DATE) plannedDate?: string
  @IsOptional() @IsIn(PILLARS) pillar?: ContentItem['pillar']
  @OptionalText() format?: string
  @IsOptional() @IsIn(MODES) mode?: ContentItem['mode']
  @OptionalText() objective?: string
  @OptionalText() audience?: string
  @OptionalText() hookCuriosity?: string
  @OptionalText() hookOpinion?: string
  @OptionalText() hookOutcome?: string
  @OptionalText(20_000) talkingPoints?: string
  @OptionalText() visuals?: string
  @OptionalText() caption?: string
  @OptionalText() hashtags?: string
  @OptionalText() cta?: string
  @OptionalText() xAdaptation?: string
  @OptionalText() claimSource?: string
  @IsOptional() @IsIn(APPROVALS) approval?: ContentItem['approval']
  @OptionalText() experimentId?: string
  @IsOptional() @IsString() @MaxLength(2000) url?: string
  @OptionalText() publishedAt?: string
  @IsOptional() @IsObject() @ValidateNested() @Type(() => PostMetricsDto) metrics?: PostMetricsDto
  /** Public https link Buffer fetches at publish time. Not a signed or expiring link. */
  @IsOptional() @Matches(/^(|https:\/\/\S+)$/, { message: 'mediaUrl must be a public https link' }) @MaxLength(2000) mediaUrl?: string
  @IsOptional() @IsArray() @ArrayMaxSize(PLATFORMS.length) @ValidateNested({ each: true }) @Type(() => PublishTargetDto) targets?: PublishTargetDto[]
  @IsOptional() @IsIn(HOOK_KINDS) selectedHook?: (typeof HOOK_KINDS)[number]
  @IsOptional() @Matches(ID_PATTERN) sourceItemId?: string
  @OptionalText(64) couponCode?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateContentDto extends PartialType(CreateContentDto) {}

export class NextBriefDto {
  @OptionalText(200) title?: string
  @IsOptional() @Matches(ISO_DATE) plannedDate?: string
  @IsOptional() @IsIn(PLATFORMS) platform?: Platform
}

export class DecisionDto {
  @IsIn(DECISIONS) decision: Decision
  @OptionalText() note?: string
  /** Hook format tagged at approval time (curiosity, opinion, outcome, or other). Never regex-guessed later. */
  @IsOptional() @IsIn(HOOK_KINDS) hookKind?: (typeof HOOK_KINDS)[number]
}

// ---------- handoffs ----------

export class CreateHandoffDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  /** A content item id, or AUDIT-YYYY-MM-DD for a daily audit. */
  @Matches(ID_PATTERN) contentItemId: string
  /** Defaults to the caller's role. Agents can only send as themselves. */
  @IsOptional() @IsIn(OWNERS) from?: Owner
  @IsIn(OWNERS) to: Owner
  @IsIn(HANDOFF_TYPES) type: HandoffType
  @RequiredText(100_000) body: string
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RefDto) refs?: RefDto[]
  @IsOptional() @IsISO8601() createdAt?: string
  @IsOptional() @IsBoolean() demo?: boolean
}

export class HandoffQuery {
  @IsOptional() @IsIn(['true', 'false']) acknowledged?: 'true' | 'false'
  @IsOptional() @IsIn(OWNERS) to?: Owner
  @IsOptional() @Matches(ID_PATTERN) contentItemId?: string
}

// ---------- creative collections (creative agent writes) ----------

export class CreateCreativeBriefDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(ID_PATTERN) contentItemId: string
  /** The analysis handoff this brief is based on. Required: no brief without a cited source. */
  @Matches(ID_PATTERN) sourceHandoffId: string
  @IsOptional() @IsIn(DRAFT_STATUSES) status?: DraftStatus
  @OptionalText() objective?: string
  @OptionalText() audience?: string
  @OptionalText(20_000) talkingPoints?: string
  @OptionalText() cta?: string
  @OptionalText() xAdaptation?: string
  @OptionalText() claimSource?: string
  @OptionalText(50_000) body?: string
}
export class UpdateCreativeBriefDto extends PartialType(CreateCreativeBriefDto) {}

export class CreateHookDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(ID_PATTERN) contentItemId: string
  @IsOptional() @IsIn(DRAFT_STATUSES) status?: DraftStatus
  @IsIn(HOOK_KINDS) kind: (typeof HOOK_KINDS)[number]
  @RequiredText(1000) text: string
}
export class UpdateHookDto extends PartialType(CreateHookDto) {}

export class CreateScriptDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(ID_PATTERN) contentItemId: string
  @IsOptional() @IsIn(DRAFT_STATUSES) status?: DraftStatus
  @RequiredText(50_000) body: string
}
export class UpdateScriptDto extends PartialType(CreateScriptDto) {}

export class CreateCaptionDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(ID_PATTERN) contentItemId: string
  @IsOptional() @IsIn(DRAFT_STATUSES) status?: DraftStatus
  @IsIn(PLATFORMS) platform: Platform
  @RequiredText(5000) text: string
  @OptionalText(1000) hashtags?: string
}
export class UpdateCaptionDto extends PartialType(CreateCaptionDto) {}

// ---------- analyst collections ----------

export class CreateExperimentDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @OptionalText() hypothesis?: string
  @OptionalText() change?: string
  @OptionalText() audiencePillar?: string
  @OptionalText() posts?: string
  @OptionalText() primaryMetric?: string
  @OptionalText() baseline?: string
  @OptionalText() window?: string
  @OptionalText() result?: string
  @OptionalText() confidence?: string
  @OptionalText() nextAction?: string
  @IsOptional() @IsIn(EXPERIMENT_STATUSES) status?: Experiment['status']
  @IsOptional() @Matches(ID_PATTERN) contentItemId?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateExperimentDto extends PartialType(CreateExperimentDto) {}

export class CreateEngagementDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @IsOptional() @IsIn(ENGAGEMENT_PLATFORMS) platform?: Engagement['platform']
  @OptionalText(100) account?: string
  @OptionalText() sourcePost?: string
  @OptionalText() author?: string
  @OptionalText() comment?: string
  @OptionalText() keyword?: string
  @IsOptional() @IsIn(COMMENT_CATEGORIES) category?: Engagement['category']
  @OptionalText() draftReply?: string
  @IsOptional() @IsIn(REPLY_CHANNELS) channel?: Engagement['channel']
  @IsOptional() @IsIn(INBOX_SOURCES) inboxSource?: InboxSource
  @IsOptional() @IsIn(REPLY_STATUSES) status?: Engagement['status']
  @OptionalText() leadId?: string
  @OptionalText() note?: string
  @OptionalText() createdAt?: string
  @OptionalText() updatedAt?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateEngagementDto extends PartialType(CreateEngagementDto) {}

export class CreateLeadDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @OptionalText() handle?: string
  @IsOptional() @IsIn([...ENGAGEMENT_PLATFORMS, 'other']) platform?: Lead['platform']
  @IsOptional() @IsIn(LEAD_TYPES) type?: Lead['type']
  @IsOptional() @IsIn(LEAD_STATUSES) status?: Lead['status']
  @OptionalText() summary?: string
  @OptionalText() nextStep?: string
  @OptionalText() source?: string
  @IsOptional() @IsNumber() @Min(0) attributedRevenue?: number
  @OptionalText() revenueEvidence?: string
  @OptionalText() createdAt?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateLeadDto extends PartialType(CreateLeadDto) {}

// ---------- audience and analytics ----------

export class MetricsDto {
  @IsOptional() @IsMetric() followers?: number | 'UNKNOWN'
  @IsOptional() @IsMetric() following?: number | 'UNKNOWN'
  @IsOptional() @IsMetric() posts?: number | 'UNKNOWN'
  @IsOptional() @IsMetric() views7d?: number | 'UNKNOWN'
  @IsOptional() @IsMetric() views14d?: number | 'UNKNOWN'
  @IsOptional() @IsMetric() views28d?: number | 'UNKNOWN'
  /** Percent, e.g. 5.8 for 5.8%. */
  @IsOptional() @IsMetric() engagementRate?: number | 'UNKNOWN'
}

export class CreateSnapshotDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @IsIn(PLATFORMS) platform: Platform
  @Matches(ISO_DATE) date: string
  @RequiredText(300) source: string
  @IsOptional() @IsIn(SNAPSHOT_SOURCE_TYPES) sourceType?: AudienceSnapshot['sourceType']
  @IsObject() @ValidateNested() @Type(() => MetricsDto) metrics: MetricsDto
  @IsOptional() @IsBoolean() verified?: boolean
  @IsOptional() @IsBoolean() demo?: boolean
}

export class LatestQuery {
  @IsIn(PLATFORMS, { message: 'platform must be tiktok, x or threads. Platforms are reported separately and never combined.' }) platform: Platform
}

export class SnapshotQuery {
  @IsOptional() @IsIn(PLATFORMS) platform?: Platform
  /** Only snapshots on or after this date, e.g. the last four weeks. */
  @IsOptional() @Matches(ISO_DATE) since?: string
}

export class TikTokVaultDto {
  @IsNumber() version: number
  @IsString() @MaxLength(200) handle: string
  @IsString() generatedAt: string
  @IsArray() exports: unknown[]
  @IsArray() daily: unknown[]
  @IsArray() viewers: unknown[]
  @IsArray() followers: unknown[]
  @IsArray() videos: unknown[]
  @IsObject() audience: Record<string, unknown>
}

export const METRICS = ['followers', 'following', 'posts', 'views7d', 'views14d', 'views28d', 'engagementRate'] as const
export type MetricName = (typeof METRICS)[number]

export class SeriesQuery {
  @IsIn(PLATFORMS, { message: 'platform must be tiktok, x or threads. Platforms are never combined.' }) platform: Platform
  @IsIn(METRICS) metric: MetricName
}

export class SummaryQuery {
  @IsIn(PLATFORMS, { message: 'platform must be tiktok, x or threads. Platforms are never combined.' }) platform: Platform
  @IsOptional() @Matches(ISO_DATE) from?: string
  @IsOptional() @Matches(ISO_DATE) to?: string
}

export class PlatformOptionalQuery {
  @IsOptional() @IsIn(PLATFORMS, { message: 'platform must be tiktok, x or threads. Platforms are never combined.' }) platform?: Platform
}

// ---------- profile, brief, workspace ----------

export class AgentProfileDto {
  @RequiredText(200) name: string
  @RequiredText(500) role: string
}

export class AgentsDto {
  @ValidateNested() @Type(() => AgentProfileDto) analyst: AgentProfileDto
  @ValidateNested() @Type(() => AgentProfileDto) creative: AgentProfileDto
}

export class ProfileDto {
  @RequiredText(200) creatorName: string
  @RequiredText(200) brandName: string
  @RequiredText(200) company: string
  @RequiredText(200) projectName: string
  @IsObject() handles: Record<string, string>
  @ValidateNested() @Type(() => AgentsDto) agents: AgentsDto
  @IsBoolean() sample: boolean
  @IsOptional() @IsString() @MaxLength(200_000) masterPrompt?: string
}

export const BRIEF_KEYS = [
  'tiktokHandle',
  'xHandle',
  'timezone',
  'availability',
  'goals',
  'idealAudience',
  'projectEvent',
  'projectCapabilities',
  'projectPrize',
  'offers',
  'landingPage',
  'contactRoute',
  'publicResources',
  'approvedClaims',
  'boundaries',
  'analyticsAccess',
  'approvalPolicy',
  'disclosure',
] as const
export type BriefKey = (typeof BRIEF_KEYS)[number]

export class BriefFieldDto {
  @IsIn(BRIEF_KEYS) key: BriefKey
  @OptionalText() value?: string
  @IsOptional() @IsBoolean() verified?: boolean
  @OptionalText(300) source?: string
}

export class PatchBriefDto {
  @IsArray() @ArrayMaxSize(BRIEF_KEYS.length) @ValidateNested({ each: true }) @Type(() => BriefFieldDto) fields: BriefFieldDto[]
}

export class CreateKeywordDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @OptionalText(200) keyword?: string
  @OptionalText() approvedResource?: string
  @OptionalText() deliveryMethod?: string
  @OptionalText() cta?: string
  @OptionalText() replyTemplate?: string
  @IsOptional() @IsBoolean() active?: boolean
  /** A resource id, or empty for none (the dashboard clears it with ''). */
  @IsOptional() @Matches(/^(|[A-Za-z0-9][A-Za-z0-9_.:-]{0,63})$/) resourceId?: string
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @Matches(/^https?:\/\/\S+$/, { each: true, message: 'postUrls must be links' }) @MaxLength(500, { each: true }) postUrls?: string[]
  /** Per-campaign auto-send switch. Off by default; creator-only. */
  @IsOptional() @IsBoolean() autoSend?: boolean
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateKeywordDto extends PartialType(CreateKeywordDto) {}

export class CreateCampaignLogDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(ID_PATTERN) campaignId: string
  @RequiredText(200) recipient: string
  @IsIn(ENGAGEMENT_PLATFORMS) platform: EngagementPlatform
  @Matches(/^https?:\/\/\S+$/, { message: 'postUrl must be a link' }) @MaxLength(2000) postUrl: string
  @RequiredText(5000) messageText: string
  @IsOptional() @Matches(ID_PATTERN) engagementId?: string
}

// ---------- discovery targets & stagger queue ----------

export class CreateDiscoveryTargetDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @IsOptional() @IsIn(ENGAGEMENT_PLATFORMS) platform?: EngagementPlatform
  @RequiredText(300) query: string
  @RequiredText(200) author: string
  @Matches(/^https?:\/\/\S+$/, { message: 'postUrl must be a link' }) @MaxLength(2000) postUrl: string
  @RequiredText(5000) postText: string
  @IsOptional() @IsISO8601() discoveredAt?: string
  @IsOptional() @IsIn(DISCOVERY_STATUSES) status?: DiscoveryStatus
  @OptionalText(5000) draftText?: string
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => RefDto) groundedRefs?: RefDto[]
  @OptionalText(2000) groundedNotes?: string
  @OptionalText(2000) note?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateDiscoveryTargetDto extends PartialType(CreateDiscoveryTargetDto) {}

export class GroundDraftDto {
  @OptionalText(500) angle?: string
  @IsOptional() @Matches(ID_PATTERN) resourceId?: string
}

export class StaggerQueueDto {
  @IsOptional() @IsArray() @ArrayMaxSize(50) @Matches(ID_PATTERN, { each: true }) targetIds?: string[]
  @IsOptional() @IsNumber() @Min(1) batchSize?: number
  @IsOptional() @IsNumber() @Min(5) intervalMinutes?: number
  @IsOptional() @IsISO8601() startAt?: string
}

// ---------- coupons & redemptions ----------

export class CreateCouponDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @Matches(/^[A-Za-z0-9_-]{3,40}$/, { message: 'code must be 3-40 letters, numbers, dashes or underscores' }) code: string
  @OptionalText(100) series?: string
  @IsOptional() @Matches(ID_PATTERN) contentItemId?: string
  @RequiredText(200) offerName: string
  @IsNumber() @Min(1) discountPct: number
  @OptionalText(200) stripeCouponId?: string
  @OptionalText(200) stripePromoCodeId?: string
  @IsOptional() @IsBoolean() active?: boolean
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateCouponDto extends PartialType(CreateCouponDto) {}

export class CreateCouponRedemptionDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @RequiredText(40) code: string
  @RequiredText(200) customerHandle: string
  @OptionalText(200) stripeSessionId?: string
  @IsOptional() @IsNumber() @Min(0) amountPaid?: number
  @IsOptional() @IsNumber() @Min(0) discountApplied?: number
  @OptionalText(16) currency?: string
  @IsOptional() @IsISO8601() redeemedAt?: string
  @IsOptional() @IsIn(REDEMPTION_SOURCES) source?: RedemptionSource
}

export class StripeCheckoutWebhookDto {
  @OptionalText(100) id?: string
  @RequiredText(100) type: string
  @IsObject() data: Record<string, unknown>
}

// ---------- multi-tenant client workspaces ----------

export class TenantApprovalGateDto {
  @IsBoolean() requireCreatorApproval: boolean
  @OptionalText(200) bufferOrganizationId?: string
  @IsOptional() @IsObject() bufferChannels?: Partial<Record<Platform, string>>
  @IsBoolean() allowKeywordAutoSend: boolean
}

export class CreateTenantDto {
  @Matches(/^[a-z0-9][a-z0-9-]{1,40}$/, { message: 'id must be lowercase slug (a-z, 0-9, -)' }) id: string
  @RequiredText(200) name: string
  @IsIn(TENANT_INDUSTRIES) industry: TenantIndustry
  @OptionalText(100) dbName?: string
  @IsOptional() @IsBoolean() active?: boolean
  @ValidateNested() @Type(() => ProfileDto) profile: ProfileDto
  @IsOptional() @ValidateNested() @Type(() => TenantApprovalGateDto) approvalGate?: TenantApprovalGateDto
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(200, { each: true }) discoveryQueries?: string[]
}
export class UpdateTenantDto extends PartialType(CreateTenantDto) {}

export class CreateResourceDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @RequiredText(200) name: string
  @Matches(/^https:\/\/\S+$/, { message: 'url must be an https link' }) @MaxLength(1000) url: string
  @OptionalText(1000) description?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateResourceDto extends PartialType(CreateResourceDto) {}

export class CreateTaskDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @OptionalText(500) title?: string
  @IsOptional() @IsIn(OWNERS) owner?: Task['owner']
  @IsOptional() @Matches(ISO_DATE) date?: string
  @IsOptional() @IsBoolean() done?: boolean
  @OptionalText(500) nextSmallestAction?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateTaskDto extends PartialType(CreateTaskDto) {}

export class CreateCheckInDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @IsOptional() @Matches(ISO_DATE) date?: string
  @IsOptional() @IsIn(['morning', 'evening']) kind?: CheckIn['kind']
  @IsOptional() @IsObject() fields?: Record<string, string>
}
export class UpdateCheckInDto extends PartialType(CreateCheckInDto) {}

export class CreateReportDto {
  @IsOptional() @Matches(ID_PATTERN) id?: string
  @IsOptional() @Matches(ISO_DATE) weekOf?: string
  @OptionalText() repeatedQuestions?: string
  @OptionalText() evidence?: string
  @OptionalText() objections?: string
  @OptionalText() requestedTopics?: string
  @OptionalText() businessSignals?: string
  @OptionalText() opportunities?: string
  @OptionalText() limitations?: string
  @IsOptional() @IsBoolean() demo?: boolean
}
export class UpdateReportDto extends PartialType(CreateReportDto) {}

export class SettingsDto {
  @Matches(ISO_DATE) campaignStart: string
  @IsNumber() tiktokGoal: number
  @IsNumber() weeklyTikTokTarget: number
  @IsObject() planChecks: Record<string, boolean>
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(200, { each: true }) discoveryQueries?: string[]
  @IsOptional() @IsNumber() @Min(1) staggerBatchSize?: number
  @IsOptional() @IsNumber() @Min(5) staggerIntervalMinutes?: number
  @IsOptional() @IsBoolean() bufferCommunityEnabled?: boolean
  @IsOptional() @IsBoolean() threadsDiscoveryEnabled?: boolean
}

/** A dashboard backup (Settings → Export backup) or a private workspace file, plus optional extras. */
export class ImportDto {
  @IsOptional() @IsObject() profile?: ProfileDto
  @IsOptional() @IsObject() brief?: Record<string, { value?: string; verified?: boolean; source?: string }>
  @IsOptional() @IsObject() settings?: SettingsDto
  @IsOptional() @IsArray() content?: object[]
  @IsOptional() @IsArray() engagements?: object[]
  @IsOptional() @IsArray() keywords?: object[]
  @IsOptional() @IsArray() resources?: object[]
  @IsOptional() @IsArray() snapshots?: object[]
  @IsOptional() @IsArray() experiments?: object[]
  @IsOptional() @IsArray() reports?: object[]
  @IsOptional() @IsArray() leads?: object[]
  @IsOptional() @IsArray() tasks?: object[]
  @IsOptional() @IsArray() checkins?: object[]
  @IsOptional() @IsArray() handoffs?: object[]
  @IsOptional() @IsObject() tiktokVault?: object
  @IsOptional() @IsString() @MaxLength(200_000) masterPrompt?: string
  @IsOptional() @IsString() @MaxLength(300) label?: string
}
