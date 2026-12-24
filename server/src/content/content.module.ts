import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { CreateContentDto, DecisionDto, ENGAGEMENT_RATE_FORMULA, NextBriefDto, UpdateContentDto, type ContentItem, type Decision, type Handoff, type HOOK_KINDS, type NextStep, type Owner } from '@growth-os/contracts'
import { Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'
import { blankTarget, checkContent } from '../common/draft-only'
import { CreativeModule, BriefsService, CaptionsService, HooksService, ScriptsService } from '../creative/creative.module'
import { AuditService } from '../db/audit.service'
import { Store } from '../db/store'
import { HandoffsModule, HandoffsService } from '../handoffs/handoffs.module'

@Injectable()
export class ContentService extends CollectionService<ContentItem> {
  protected readonly collectionName = 'content_items'
  protected readonly idPrefix = 'C'

  constructor(
    store: Store,
    audit: AuditService,
    private readonly handoffs: HandoffsService,
  ) {
    super(store, audit)
  }

  protected defaults(_: Partial<ContentItem>, ctx: WriteContext): Omit<ContentItem, 'id'> {
    return {
      title: '',
      owner: ctx.actor.role === 'worker' ? 'creator' : ctx.actor.role,
      status: 'idea',
      platform: 'tiktok',
      plannedDate: new Date().toISOString().slice(0, 10),
      pillar: 'build',
      format: 'Talking head',
      mode: 'spontaneous',
      objective: '',
      audience: '',
      hookCuriosity: '',
      hookOpinion: '',
      hookOutcome: '',
      talkingPoints: '',
      visuals: '',
      caption: '',
      hashtags: '',
      cta: '',
      xAdaptation: '',
      claimSource: '',
      approval: 'pending',
      experimentId: '',
      url: '',
      publishedAt: '',
      metrics: {},
      mediaUrl: '',
      targets: [],
    }
  }

  protected checkWrite(ctx: WriteContext, prev: ContentItem | null, next: ContentItem) {
    checkContent(ctx.actor, prev, next)
  }

  create(ctx: WriteContext, input: Partial<ContentItem>) {
    return super.create(ctx, withTargetDefaults(input, null))
  }

  /** A deleted item must not leave a post behind in Buffer. */
  async remove(ctx: WriteContext, id: string) {
    const item = await this.get(id)
    if ((item.targets ?? []).some((t) => t.bufferPostId || t.status === 'approved'))
      throw new BadRequestException('Cancel the approved and scheduled platform versions first, so nothing is left in Buffer.')
    return super.remove(ctx, id)
  }

  /** Agent-facing create: the API owns ids, so any id in the body is ignored. */
  createItem(ctx: WriteContext, input: Partial<ContentItem>) {
    const { id: _ignored, ...rest } = input
    return this.create(ctx, rest)
  }

  /**
   * The creator logs a post she published herself, or the Buffer connector reports every platform version sent;
   * either way the analyst is asked to measure it (post_published).
   */
  async update(ctx: WriteContext, id: string, input: Partial<ContentItem>) {
    const prev = await this.get(id)
    const merged = withTargetDefaults(input, prev)
    const changes = { ...merged, ...publishState({ ...prev, ...merged }, prev, input) }
    const next = await super.update(ctx, id, { ...changes, ...(changes.status === 'published' && !changes.publishedAt && !prev.publishedAt ? { publishedAt: new Date().toISOString() } : {}) })
    if (next.status === 'published' && prev.status !== 'published') {
      const sent = (next.targets ?? []).filter((t) => t.status === 'sent')
      const body = sent.length ? `Published through Buffer: ${sent.map((t) => `${t.platform} ${t.liveUrl}`).join(', ')}.` : `Published by the creator: ${next.url}.`
      await this.handoffs.system(ctx, `H-PUBLISHED-${id}`, { contentItemId: id, from: 'creator', to: 'analyst', type: 'question', body: `${body} Measure at 24h, 72h and 7d.`, refs: [{ collection: 'content_items', id }] }, 'post_published')
    }
    return next
  }
}

/**
 * Platform versions sent without every field get the blank defaults, so rules compare like with like.
 * Buffer's metrics, and a pending retry on a still-cancelled version, are kept when a version is sent back without them.
 */
const withTargetDefaults = (input: Partial<ContentItem>, prev: ContentItem | null): Partial<ContentItem> =>
  input.targets
    ? {
        ...input,
        targets: input.targets.map((t) => {
          const p = prev?.targets?.find((x) => x.platform === t.platform)
          const keepRetry = p?.retry && t.retry === undefined && (t.status ?? p.status) === 'cancelled'
          return {
            ...blankTarget(t.platform),
            ...(p?.metrics && { metrics: p.metrics }),
            ...(p?.metricCheckpoints && { metricCheckpoints: p.metricCheckpoints }),
            ...(keepRetry && { retry: true }),
            ...t,
          }
        }),
      }
    : input

/**
 * Item status follows its platform versions when they change: scheduled once Buffer holds one, published once every
 * version that was not cancelled is live. A failed version keeps the item open.
 */
export function publishState(next: ContentItem, prev: ContentItem, input: Partial<ContentItem>): Partial<ContentItem> {
  const targets = next.targets ?? []
  if (!input.targets || input.status || next.status === 'published' || next.status === 'killed') return {}
  const open = targets.filter((t) => t.status !== 'cancelled')
  const live = open.find((t) => t.status === 'sent' && t.liveUrl)
  if (open.length && live && open.every((t) => t.status === 'sent')) return { status: 'published', url: next.url || live.liveUrl }
  if (targets.some((t) => t.status === 'scheduled') && prev.status === 'approved') return { status: 'scheduled' }
  return {}
}

const latestOf = (hs: Handoff[], pred: (h: Handoff) => boolean) => [...hs].reverse().find(pred) ?? null

/** Next step, decisions and the thread: the normalised view of one content item. */
@Injectable()
export class WorkflowService {
  constructor(
    private readonly content: ContentService,
    private readonly handoffs: HandoffsService,
    private readonly briefs: BriefsService,
    private readonly hooks: HooksService,
    private readonly scripts: ScriptsService,
    private readonly captions: CaptionsService,
  ) {}

  async thread(id: string) {
    await this.content.get(id)
    return this.handoffs.thread(id)
  }

  async nextStep(id: string): Promise<NextStep> {
    const contentItem = await this.content.get(id)
    const thread = await this.handoffs.thread(id)
    const latestAnalysis = latestOf(thread, (h) => h.from === 'analyst' && h.type === 'analysis')
    const latestResult = latestOf(thread, (h) => h.from === 'analyst' && h.type === 'result')
    const latestBrief = await this.briefs.latest(id)
    const openApprovals = thread.filter((h) => h.to === 'creator' && !h.acknowledgedAt)
    const overdueHandoffs = this.handoffs.overdue(thread)
    return { contentItem, latestAnalysis, latestResult, latestBrief, openApprovals, overdueHandoffs, recommended: recommend(contentItem, latestAnalysis, latestResult, latestBrief) }
  }

  /** The creator's call on an item. Writes a creator handoff to the creative agent; approval tags selectedHook and sends approval_given. */
  async decide(ctx: WriteContext, id: string, decision: Decision, note = '', hookKind?: (typeof HOOK_KINDS)[number]) {
    const item = await this.content.get(id)
    // Repeating the same call (e.g. a double click) changes nothing and sends nothing new.
    const current = { approve: item.approval === 'approved' && item.status !== 'needs_review' && (!hookKind || item.selectedHook === hookKind), kill: item.status === 'killed', request_changes: false }[decision]
    if (current && !note) {
      const previous = (await this.handoffs.thread(id)).filter((h) => h.from === 'creator' && h.type === 'approval').at(-1)
      if (previous) return { decision, handoff: previous, nextStep: await this.nextStep(id), unchanged: true }
    }
    const status = { approve: 'approved', request_changes: 'changes_requested', kill: 'killed' } as const
    const brief = await this.briefs.decide(ctx, id, status[decision])
    await Promise.all([this.hooks, this.scripts, this.captions].map((s) => s.decide(ctx, id, status[decision])))
    const taggedHook = decision === 'approve' ? (hookKind ?? item.selectedHook ?? 'other') : undefined
    const changes: Partial<ContentItem> =
      decision === 'approve'
        ? { approval: 'approved', status: 'approved', selectedHook: taggedHook }
        : decision === 'kill'
          ? { status: 'killed' }
          : { approval: 'changes_requested', status: 'needs_review' }
    await this.content.update(ctx, id, item.status === 'published' && decision !== 'kill' ? (taggedHook ? { selectedHook: taggedHook } : {}) : changes)
    const words = { approve: 'Approved', request_changes: 'Changes requested', kill: 'Killed' }[decision]
    const h = await this.handoffs.system(
      ctx,
      `H-DECISION-${id}-${Date.now()}`,
      { contentItemId: id, from: 'creator', to: 'creative', type: 'approval', body: `${words}: ${id}${brief ? ` (brief ${brief.id})` : ''}${taggedHook ? ` · hook format tagged: ${taggedHook}` : ''}.${note ? `\n\n${note}` : ''}`, refs: brief ? [{ collection: 'briefs', id: brief.id }] : [] },
      decision === 'approve' ? 'approval_given' : undefined,
    )
    return { decision, handoff: h.handoff, nextStep: await this.nextStep(id) }
  }

  /**
   * Closes the measure-and-learn loop: generates the next draft content brief citing the source post's
   * exact measured values (from 24h/72h/7d checkpoints, Buffer metrics, or logged metrics).
   * If the source post has no measurements, says so plainly. Always created as a draft (never auto-approved).
   */
  async generateNextBrief(ctx: WriteContext, sourceId: string, input: NextBriefDto) {
    const source = await this.content.get(sourceId)
    const citations: string[] = []
    for (const t of source.targets ?? []) {
      if (t.status !== 'sent') continue
      const cpKey = t.metricCheckpoints?.['7d'] ? '7d' : t.metricCheckpoints?.['72h'] ? '72h' : t.metricCheckpoints?.['24h'] ? '24h' : null
      const m = cpKey ? t.metricCheckpoints![cpKey]! : t.metrics
      if (m?.values.length) {
        const vals = m.values.map((v) => `${v.name}=${v.value}${v.unit === 'percentage' ? '%' : ''}`).join(', ')
        const when = m.measuredAt || m.readAt
        citations.push(`${source.id} [${t.platform}, Buffer ${cpKey ? `${cpKey} checkpoint` : 'latest'}, ${when.slice(0, 10)}]: ${vals}`)
      }
    }
    if (!citations.length && typeof source.metrics.views === 'number') {
      const likes = source.metrics.likes
      const comments = source.metrics.comments
      const shares = source.metrics.shares
      const hasEng = likes !== undefined || comments !== undefined || shares !== undefined
      const er = source.metrics.views > 0 && hasEng ? Math.round((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / source.metrics.views) * 1000) / 10 : null
      const parts = [
        `views=${source.metrics.views}`,
        likes !== undefined ? `likes=${likes}` : null,
        comments !== undefined ? `comments=${comments}` : null,
        shares !== undefined ? `shares=${shares}` : null,
        er !== null ? `ER=${er}% (${ENGAGEMENT_RATE_FORMULA})` : null,
      ].filter(Boolean)
      citations.push(`${source.id} [${source.platform}, ${source.metrics.source || 'manual'}, ${source.metrics.measuredAt || 'date UNKNOWN'}]: ${parts.join(', ')}`)
    }

    const hasMeasurements = citations.length > 0
    const metricNote = hasMeasurements
      ? citations.join(' | ')
      : `Generated from no measurements (UNKNOWN): ${source.id} has no recorded 24h, 72h, or 7d metrics yet.`
    const hookKind = source.selectedHook
    const hookText =
      hookKind === 'outcome' ? source.hookOutcome : hookKind === 'curiosity' ? source.hookCuriosity : hookKind === 'opinion' ? source.hookOpinion : ''

    const plannedDate = input.plannedDate ?? new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    const created = await this.content.create(ctx, {
      title: input.title?.trim() || `Follow-up to ${source.title || source.id}${hookKind ? ` (${hookKind} hook)` : ''}`,
      platform: input.platform ?? source.platform,
      plannedDate,
      pillar: source.pillar,
      format: source.format,
      mode: source.mode,
      objective: hasMeasurements
        ? `Iterate on measured post ${source.id} (${metricNote}).${hookKind ? ` Tagged hook format: ${hookKind}.` : ' Hook format was untagged.'}`
        : `Generated from no measurements: ${source.id} has no recorded 24h, 72h, or 7d metrics yet. Do not treat this follow-up as evidence-backed.`,
      audience: source.audience,
      ...(hookKind ? { selectedHook: hookKind } : {}),
      sourceItemId: source.id,
      hookCuriosity: hookKind === 'curiosity' && hookText ? `Part 2: ${hookText}` : source.hookCuriosity,
      hookOpinion: hookKind === 'opinion' && hookText ? `Follow-up take: ${hookText}` : source.hookOpinion,
      hookOutcome: hookKind === 'outcome' && hookText ? `Next result: ${hookText}` : source.hookOutcome,
      talkingPoints: hasMeasurements
        ? `Cited evidence: ${metricNote}\n1. Reference what audience responded to\n2. Go one level deeper with a live example\n3. Clear single CTA`
        : `No measurements yet on ${source.id} (UNKNOWN).\n1. State hypothesis clearly\n2. Tag hook format at approval time\n3. Wait for 24h / 72h / 7d checkpoints before declaring a winner`,
      cta: source.cta,
      claimSource: hasMeasurements
        ? `Cited post: ${metricNote}. Verify any new numbers before filming.`
        : `Generated from no measurements (${source.id} metrics: UNKNOWN). No performance claim is implied.`,
      status: 'draft',
      approval: 'pending',
    })
    await this.handoffs.system(ctx, `H-NEXTBRIEF-${source.id}-${created.id}`, {
      contentItemId: created.id,
      from: ctx.actor.role === 'worker' ? 'creator' : ctx.actor.role,
      to: 'creator',
      type: 'brief',
      body: hasMeasurements
        ? `Generated next brief ${created.id} citing ${metricNote}.${hookKind ? ` Hook format: ${hookKind}.` : ''}`
        : `Generated next brief ${created.id} from ${source.id} with NO measurements (UNKNOWN). Do not treat as evidence-backed.`,
      refs: [
        { collection: 'content_items', id: source.id },
        { collection: 'content_items', id: created.id },
      ],
    })
    return created
  }
}

/** One recommended action and its owner, from where the thread stands. */
export function recommend(item: ContentItem, analysis: Handoff | null, result: Handoff | null, brief: { status: string; createdAt: string; id: string } | null): { action: string; owner: Owner } {
  if (item.status === 'killed') return { action: 'Nothing. This item was killed.', owner: 'creator' }
  if (item.status === 'published')
    return result && (!brief || result.createdAt > brief.createdAt)
      ? { action: `Read ${result.id} and write the next brief, citing it.`, owner: 'creative' }
      : { action: 'Measure the post at 24h and 72h and log the result.', owner: 'analyst' }
  if (!analysis && !result) return { action: 'Write an analysis that cites recent snapshots and experiments.', owner: 'analyst' }
  const source = [analysis, result].filter((h): h is Handoff => !!h).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  if (!brief || brief.status === 'changes_requested' || brief.createdAt < source.createdAt) return { action: `Write a brief that cites ${source.id}.`, owner: 'creative' }
  if (brief.status === 'draft') return { action: `Review brief ${brief.id}: approve, request changes or kill.`, owner: 'creator' }
  return { action: 'Film and publish it yourself, then log the live URL.', owner: 'creator' }
}

@Controller('api/content')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get()
  list() {
    return this.content.list()
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.content.get(id)
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateContentDto) {
    return this.content.create(w, body as Partial<ContentItem>)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateContentDto) {
    return this.content.update(w, id, body as Partial<ContentItem>)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.content.remove(w, id)
  }
}

/** Agent-facing view of content items: the shared id, its thread and its next step. */
@Controller('api/content-items')
export class ContentItemsController {
  constructor(
    private readonly content: ContentService,
    private readonly workflow: WorkflowService,
  ) {}

  @Get()
  list() {
    return this.content.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateContentDto) {
    return this.content.createItem(w, body as Partial<ContentItem>)
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.content.get(id)
  }

  @Get(':id/handoffs')
  thread(@Param('id') id: string) {
    return this.workflow.thread(id)
  }

  @Get(':id/next-step')
  nextStep(@Param('id') id: string) {
    return this.workflow.nextStep(id)
  }

  @Post(':id/decision')
  decide(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: DecisionDto) {
    return this.workflow.decide(w, id, body.decision, body.note, body.hookKind)
  }

  @Post(':id/next-brief')
  nextBrief(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: NextBriefDto) {
    return this.workflow.generateNextBrief(w, id, body)
  }
}

@Module({
  imports: [HandoffsModule, CreativeModule],
  controllers: [ContentController, ContentItemsController],
  providers: [ContentService, WorkflowService],
  exports: [ContentService, WorkflowService],
})
export class ContentModule {}
