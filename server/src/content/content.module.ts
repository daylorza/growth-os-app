import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import { CreateContentDto, DecisionDto, NextBriefDto, UpdateContentDto, type ContentItem, type Decision, type Handoff, type NextStep, type Owner } from '@growth-os/contracts'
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
          return { ...blankTarget(t.platform), ...(p?.metrics && { metrics: p.metrics }), ...(keepRetry && { retry: true }), ...t }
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

  /** The creator's call on an item. Writes a creator handoff to the creative agent; approval sends approval_given. */
  async decide(ctx: WriteContext, id: string, decision: Decision, note = '') {
    const item = await this.content.get(id)
    // Repeating the same call (e.g. a double click) changes nothing and sends nothing new.
    const current = { approve: item.approval === 'approved' && item.status !== 'needs_review', kill: item.status === 'killed', request_changes: false }[decision]
    if (current && !note) {
      const previous = (await this.handoffs.thread(id)).filter((h) => h.from === 'creator' && h.type === 'approval').at(-1)
      if (previous) return { decision, handoff: previous, nextStep: await this.nextStep(id), unchanged: true }
    }
    const status = { approve: 'approved', request_changes: 'changes_requested', kill: 'killed' } as const
    const brief = await this.briefs.decide(ctx, id, status[decision])
    await Promise.all([this.hooks, this.scripts, this.captions].map((s) => s.decide(ctx, id, status[decision])))
    const changes: Partial<ContentItem> =
      decision === 'approve' ? { approval: 'approved', status: 'approved' } : decision === 'kill' ? { status: 'killed' } : { approval: 'changes_requested', status: 'needs_review' }
    await this.content.update(ctx, id, item.status === 'published' && decision !== 'kill' ? {} : changes)
    const words = { approve: 'Approved', request_changes: 'Changes requested', kill: 'Killed' }[decision]
    const h = await this.handoffs.system(
      ctx,
      `H-DECISION-${id}-${Date.now()}`,
      { contentItemId: id, from: 'creator', to: 'creative', type: 'approval', body: `${words}: ${id}${brief ? ` (brief ${brief.id})` : ''}.${note ? `\n\n${note}` : ''}`, refs: brief ? [{ collection: 'briefs', id: brief.id }] : [] },
      decision === 'approve' ? 'approval_given' : undefined,
    )
    return { decision, handoff: h.handoff, nextStep: await this.nextStep(id) }
  }

  /**
   * Closes the measure-and-learn loop: generates the next draft content brief directly from a measured item's
   * observed metrics, winning hook angle, and pillar. Always created as a draft (never auto-approved).
   */
  async generateNextBrief(ctx: WriteContext, sourceId: string, input: NextBriefDto) {
    const source = await this.content.get(sourceId)
    const liveTargets = (source.targets ?? []).filter((t) => t.status === 'sent' && t.metrics?.values.length)
    const bufferSummary = liveTargets
      .map((t) => `${t.platform}: ${t.metrics!.values.map((v) => `${v.name}=${v.value}${v.unit === 'percentage' ? '%' : ''}`).join(', ')}`)
      .join(' | ')
    const manualViews = source.metrics.views
    const metricNote = bufferSummary || (manualViews !== undefined ? `${manualViews} views (logged ${source.metrics.measuredAt || 'manual'})` : 'No metrics recorded yet (UNKNOWN)')
    const winningHookKind = source.selectedHook ?? (source.hookOutcome ? 'outcome' : source.hookCuriosity ? 'curiosity' : 'opinion')
    const winningHookText =
      winningHookKind === 'outcome' ? source.hookOutcome : winningHookKind === 'curiosity' ? source.hookCuriosity : source.hookOpinion

    const plannedDate = input.plannedDate ?? new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    const created = await this.content.create(ctx, {
      title: input.title?.trim() || `Follow-up to ${source.title || source.id} (${winningHookKind} hook)`,
      platform: input.platform ?? source.platform,
      plannedDate,
      pillar: source.pillar,
      format: source.format,
      mode: source.mode,
      objective: `Iterate on what worked in ${source.id}: double down on ${winningHookKind} hook structure while testing one new angle.`,
      audience: source.audience,
      selectedHook: winningHookKind,
      sourceItemId: source.id,
      hookCuriosity: winningHookKind === 'curiosity' ? `Part 2: ${winningHookText}` : source.hookCuriosity,
      hookOpinion: winningHookKind === 'opinion' ? `Follow-up take: ${winningHookText}` : source.hookOpinion,
      hookOutcome: winningHookKind === 'outcome' ? `Next result: ${winningHookText}` : source.hookOutcome,
      talkingPoints: `Built from ${source.id} results (${metricNote}).\n1. Reference what audience responded to\n2. Go one level deeper with a live example\n3. Clear single CTA`,
      cta: source.cta,
      claimSource: `Derived from ${source.id} (${metricNote}). Verify any new numbers before filming.`,
      status: 'draft',
      approval: 'pending',
    })
    await this.handoffs.system(ctx, `H-NEXTBRIEF-${source.id}-${created.id}`, {
      contentItemId: created.id,
      from: ctx.actor.role === 'worker' ? 'creator' : ctx.actor.role,
      to: 'creator',
      type: 'brief',
      body: `Generated next brief ${created.id} from ${source.id} (${metricNote}). Winning hook format carried forward: ${winningHookKind}.`,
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
    return this.workflow.decide(w, id, body.decision, body.note)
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
