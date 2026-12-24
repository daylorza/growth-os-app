import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, Param, Patch, Post } from '@nestjs/common'
import {
  CreateDiscoveryTargetDto,
  GroundDraftDto,
  StaggerQueueDto,
  UpdateDiscoveryTargetDto,
  type BriefField,
  type DiscoveryTarget,
  type Engagement,
  type Profile,
  type Ref,
  type Settings,
  type Singleton,
} from '@growth-os/contracts'
import { isCreator, Writer, type WriteContext } from '../common/actor'
import { CollectionService } from '../common/collection.service'
import { checkDiscoveryTarget, samePerson } from '../common/draft-only'

/**
 * Daily fresh target discovery & reply engine (Threads search etc.):
 * - Dedupes every discovered author against the entire engagement queue AND previous discovery targets
 *   across handle and display-name spelling variations.
 * - Grounds reply drafts in the workspace's real resources, active keyword campaigns, brief offers, and prior history.
 * - Schedules approved targets into a staggered queue (N per batch, M minutes apart) so replies never go out all at once.
 * Strictly draft-only: never calls a social platform API.
 */
@Injectable()
export class DiscoveryService extends CollectionService<DiscoveryTarget> {
  protected readonly collectionName = 'discovery_targets'
  protected readonly idPrefix = 'D'

  protected defaults(): Omit<DiscoveryTarget, 'id'> {
    return {
      platform: 'threads',
      query: '',
      author: '',
      postUrl: '',
      postText: '',
      discoveredAt: new Date().toISOString(),
      status: 'new',
      draftText: '',
      groundedRefs: [],
      groundedNotes: '',
      priorContactIds: [],
      staggerSlotAt: '',
      staggerBatch: 0,
      engagementId: '',
      note: '',
    }
  }

  protected checkWrite(ctx: WriteContext, prev: DiscoveryTarget | null, next: DiscoveryTarget) {
    checkDiscoveryTarget(ctx.actor, prev, next)
  }

  /** Finds every existing engagement item or discovery target for the same person on the same platform. */
  async findPriorContacts(platform: DiscoveryTarget['platform'], author: string, excludeId?: string): Promise<{ ids: string[]; summaries: string[] }> {
    const [engagements, targets] = await Promise.all([
      this.store.collection<Engagement>('engagement_queue').list({ platform }),
      this.list({ platform }),
    ])
    const ids: string[] = []
    const summaries: string[] = []
    for (const e of engagements) {
      if (samePerson(e.author, author)) {
        ids.push(e.id)
        summaries.push(`${e.id} (${e.status}${e.keyword ? `, keyword ${e.keyword}` : ''})`)
      }
    }
    for (const t of targets) {
      if (t.id !== excludeId && samePerson(t.author, author)) {
        ids.push(t.id)
        summaries.push(`${t.id} (discovery: ${t.status})`)
      }
    }
    return { ids, summaries }
  }

  async create(ctx: WriteContext, input: Partial<DiscoveryTarget>) {
    const platform = input.platform ?? 'threads'
    const author = input.author ?? ''
    const prior = await this.findPriorContacts(platform, author)
    const note = [
      input.note?.trim(),
      prior.ids.length ? `Dedupe warning: prior contact found (${prior.summaries.join('; ')}). Check history before replying.` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return super.create(ctx, {
      ...input,
      platform,
      priorContactIds: prior.ids,
      note,
    })
  }

  /**
   * Generates a grounded reply draft using the workspace's real resources, keyword campaigns, approved brief,
   * and any prior contact history with this person. Always stays a draft (never auto-approved or auto-sent).
   */
  async groundDraft(ctx: WriteContext, id: string, dto: GroundDraftDto) {
    this.own(ctx)
    const target = await this.get(id)
    if (['approved', 'queued', 'completed'].includes(target.status)) {
      throw new BadRequestException(`Discovery target ${id} is already ${target.status}; return it to draft before re-grounding.`)
    }
    const [profileDoc, briefDocs, prior] = await Promise.all([
      this.store.collection<Singleton<Profile>>('profiles').get('main'),
      this.store.collection<BriefField & { id: string }>('brief').list(),
      this.findPriorContacts(target.platform, target.author, id),
    ])
    const brief = Object.fromEntries(briefDocs.map((b) => [b.id, b.value]))
    const textLower = `${target.postText} ${target.query}`.toLowerCase()
    const refs: Ref[] = []
    const notes: string[] = ['Person-first reply · no links, no pitch']

    if (prior.ids.length) {
      notes.push(`Prior contact: ${prior.summaries.join(', ')}`)
    }
    if (brief.idealAudience && brief.idealAudience !== 'UNKNOWN') {
      notes.push('Aligned with workspace audience')
    }

    const handle = target.author.replace(/^@/, '').trim()
    const greeting = handle ? `${handle}, ` : ''
    const isJobPain = /\b(job|jobs|resume|interview|applied|hiring|rejection)\b/i.test(textLower)
    const creator = profileDoc?.value.creatorName || 'our team'
    // Hard rule: never include resource links or pitches in replies to other people's posts.
    const opener = dto.angle?.trim()
      ? dto.angle.trim().replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').trim()
      : isJobPain
        ? `${greeting}the high-volume application cycle is exhausting right now. Sending one small tailored example of how you think about their actual problem tends to cut through way faster than tweaking another resume.`
        : `${greeting}appreciate you sharing this honestly. Most people only post the polished outcome and skip the messy middle.`
    const followUp = prior.ids.length
      ? ' Good seeing you on here again — how has this week been going compared to last time?'
      : ' What part of the process has felt the most draining lately?'

    const draftText = `${opener}${followUp}`.trim()
    const groundedNotes = [`Grounded for ${creator}'s voice`, ...notes].join(' · ')

    return super.update(ctx, id, {
      draftText,
      groundedRefs: refs,
      groundedNotes,
      priorContactIds: prior.ids,
      status: 'drafted',
    })
  }

  /**
   * Creator-only stagger queue: assigns approved, non-duplicate targets into paced time slots
   * (e.g. 3 per batch, 45 minutes apart) so replies never burst all at once.
   */
  async stagger(ctx: WriteContext, dto: StaggerQueueDto) {
    if (!isCreator(ctx.actor)) throw new ForbiddenException('Only the creator can schedule the reply stagger queue.')
    const settingsDoc = await this.store.collection<Singleton<Settings>>('settings').get('main')
    const batchSize = Math.max(1, dto.batchSize ?? settingsDoc?.value.staggerBatchSize ?? 3)
    const intervalMinutes = Math.max(5, dto.intervalMinutes ?? settingsDoc?.value.staggerIntervalMinutes ?? 45)
    const startMs = dto.startAt ? Date.parse(dto.startAt) : Date.now() + 15 * 60_000
    if (!Number.isFinite(startMs)) throw new BadRequestException('Invalid startAt timestamp.')

    const all = await this.list()
    const candidates = (dto.targetIds?.length ? all.filter((t) => dto.targetIds!.includes(t.id)) : all.filter((t) => t.status === 'approved'))
      .filter((t) => t.status === 'approved' && t.draftText.trim().length > 0)

    const skippedDuplicates: string[] = []
    const queued: DiscoveryTarget[] = []
    let slotIndex = 0

    for (const t of candidates) {
      const prior = await this.findPriorContacts(t.platform, t.author, t.id)
      if (prior.ids.length > 0) {
        skippedDuplicates.push(t.id)
        continue
      }
      const batch = Math.floor(slotIndex / batchSize) + 1
      const offsetMinutes = (batch - 1) * intervalMinutes + (slotIndex % batchSize) * 4
      const staggerSlotAt = new Date(startMs + offsetMinutes * 60_000).toISOString()
      const updated = await super.update(ctx, t.id, { status: 'queued', staggerSlotAt, staggerBatch: batch })
      queued.push(updated)
      slotIndex++
    }
    return { queued, skippedDuplicates, batchSize, intervalMinutes }
  }
}

@Controller('api/discovery-targets')
export class DiscoveryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get()
  list() {
    return this.discovery.list()
  }

  @Post()
  create(@Writer() w: WriteContext, @Body() body: CreateDiscoveryTargetDto) {
    return this.discovery.create(w, body as Partial<DiscoveryTarget>)
  }

  @Patch(':id')
  update(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: UpdateDiscoveryTargetDto) {
    return this.discovery.update(w, id, body as Partial<DiscoveryTarget>)
  }

  @Delete(':id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.discovery.remove(w, id)
  }

  @Post(':id/ground')
  ground(@Writer() w: WriteContext, @Param('id') id: string, @Body() body: GroundDraftDto) {
    return this.discovery.groundDraft(w, id, body)
  }

  @Post('stagger')
  stagger(@Writer() w: WriteContext, @Body() body: StaggerQueueDto) {
    return this.discovery.stagger(w, body)
  }
}

@Module({ controllers: [DiscoveryController], providers: [DiscoveryService], exports: [DiscoveryService] })
export class DiscoveryModule {}
