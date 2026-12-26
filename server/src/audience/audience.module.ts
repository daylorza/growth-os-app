import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { CREATIVE_PLATFORMS, CreateSnapshotDto, LatestQuery, METRICS, parseSnapshotFile, SnapshotFileDto, SnapshotQuery, TikTokVaultDto, toMetric, type AudienceMetrics, type AudienceSnapshot, type Platform, type Singleton } from '@growth-os/contracts'
import { isDeepStrictEqual } from 'node:util'
import { isCreator, Writer, type WriteContext } from '../common/actor'
import { CollectionService, stamp } from '../common/collection.service'
import { checkVerified } from '../common/draft-only'
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics.module'
import { AuditService } from '../db/audit.service'
import { Store } from '../db/store'

export { CreateSnapshotDto, TikTokVaultDto }

export const normalizeMetrics = (m: Partial<Record<string, unknown>> = {}): AudienceMetrics =>
  Object.fromEntries(METRICS.map((k) => [k, toMetric(m[k])])) as unknown as AudienceMetrics

const SOURCE_TYPE = { creator: 'manual', analyst: 'analyst_agent', creative: 'creative_agent', worker: 'manual' } as const
/** A displayed total as a metric, only when it is an exact number. "9.9K" stays a displayed figure. */
const exact = (v?: string) => (v && /^[\d,]+$/.test(v) ? Number(v.replace(/,/g, '')) : undefined)

@Injectable()
export class AudienceService extends CollectionService<AudienceSnapshot> {
  protected readonly collectionName = 'audience_snapshots'
  protected readonly idPrefix = 'S'

  constructor(
    store: Store,
    audit: AuditService,
    private readonly analytics: AnalyticsService,
  ) {
    super(store, audit)
  }

  /** Snapshots are also appended to the analytics fact table. */
  async create(ctx: WriteContext, input: Partial<AudienceSnapshot>) {
    const doc = await super.create(ctx, input)
    await this.analytics.appendSnapshot(ctx, doc)
    return doc
  }

  async remove(ctx: WriteContext, id: string) {
    const prev = await this.get(id)
    const result = await super.remove(ctx, id)
    await this.analytics.appendRetraction(ctx, prev)
    return result
  }

  /**
   * One snapshot file. Refused whole when a line cannot be read, so nothing is stored half understood.
   * The same day sent again replaces the earlier version, except one the creator verified.
   */
  async recordFile(ctx: WriteContext, { name, text }: SnapshotFileDto) {
    this.own(ctx)
    const { records, problems } = parseSnapshotFile(name, text)
    if (problems.length) throw new BadRequestException(problems.join(' '))
    const { platform, date } = records[0]
    // A day ahead is still possible: the sender's date can be past this host's UTC date.
    if (date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new BadRequestException(`${date} is in the future.`)
    const docs = records.map(({ count, ...r }) => ({ ...r, sourceType: SOURCE_TYPE[ctx.actor.role], verified: false, metrics: normalizeMetrics({ followers: count, following: exact(r.totals?.following), posts: exact(r.totals?.posts) }) }))
    for (const d of docs) this.guard(() => this.checkWrite(ctx, null, d))

    const first = records[0].id
    const before = (await this.list({ platform })).filter((s) => s.id === first || (s.id.startsWith(`${first}-`) && s.date === date && s.id.length === first.length + 2))
    const plain = before.map(({ _meta: _m, sourceType: _s, verified: _v, ...s }) => s).sort((a, b) => a.id.localeCompare(b.id))
    if (isDeepStrictEqual(plain, docs.map(({ sourceType: _s, verified: _v, ...d }) => d))) return { status: 'unchanged' as const, snapshots: before }
    if (before.some((s) => s.verified) && !isCreator(ctx.actor)) throw new ConflictException(`The creator verified the ${platform} snapshot for ${date}. Only she can replace it.`)
    let after = ''
    for (const s of before) {
      await this.repo.remove(s.id)
      await this.audit.record(ctx, 'delete', this.collectionName, s.id)
      after = await this.analytics.appendRetraction(ctx, s)
    }
    const snapshots: AudienceSnapshot[] = []
    for (const d of docs) {
      const doc = await super.create(ctx, d)
      await this.analytics.appendSnapshot(ctx, doc, after)
      snapshots.push(doc)
    }
    return { status: before.length ? ('replaced' as const) : ('added' as const), snapshots }
  }

  async importOne(ctx: WriteContext, doc: AudienceSnapshot) {
    const r = await super.importOne(ctx, doc)
    if (r === 'inserted') await this.analytics.appendSnapshot(ctx, await this.get(doc.id))
    return r
  }

  protected defaults(input: Partial<AudienceSnapshot>): Omit<AudienceSnapshot, 'id'> {
    return { platform: input.platform ?? 'tiktok', date: '', source: '', sourceType: 'manual', metrics: normalizeMetrics(), verified: false }
  }

  protected checkWrite(ctx: WriteContext, prev: AudienceSnapshot | null, next: AudienceSnapshot) {
    if (ctx.actor.role === 'creative' && ![prev?.platform ?? next.platform, next.platform].every((p) => (CREATIVE_PLATFORMS as readonly string[]).includes(p)))
      throw new ForbiddenException(`The creative agent records ${CREATIVE_PLATFORMS.join(' and ')} snapshots only.`)
    checkVerified(ctx.actor, prev?.verified, next.verified)
  }

  createSnapshot(ctx: WriteContext, body: CreateSnapshotDto) {
    return this.create(ctx, { ...body, metrics: normalizeMetrics(body.metrics as Record<string, unknown>) })
  }

  /** Snapshots for one platform (or all, each still per platform), optionally since a date: e.g. the last four weeks. */
  async query(q: SnapshotQuery) {
    const items = await this.list(q.platform ? { platform: q.platform } : undefined)
    return items.filter((s) => !q.since || s.date >= q.since).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  }

  /** Latest snapshot for exactly one platform. There is no cross-platform total. */
  async latest(platform: Platform) {
    const items = (await this.list({ platform })).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    if (!items.length) throw new NotFoundException(`No ${platform} snapshot yet.`)
    return items[0]
  }

  private get vault() {
    return this.store.collection<Singleton<TikTokVaultDto>>('tiktok_vault')
  }

  async getVault() {
    return (await this.vault.get('latest'))?.value ?? null
  }

  /** Normalised TikTok Studio export data produced by the ingest script. Creator only. */
  async putVault(ctx: WriteContext, value: TikTokVaultDto) {
    if (!isCreator(ctx.actor)) throw new ForbiddenException('Only the creator uploads export data.')
    const prev = await this.vault.get('latest')
    const doc = { id: 'latest', value, _meta: stamp(ctx, prev?._meta) }
    if (!(await this.vault.replace(doc))) await this.vault.insert(doc)
    await this.audit.record(ctx, prev ? 'update' : 'create', 'tiktok_vault', 'latest')
    return { exports: value.exports.length, generatedAt: value.generatedAt }
  }
}

@Controller('api/audience')
export class AudienceController {
  constructor(private readonly audience: AudienceService) {}

  @Get('latest')
  latest(@Query() q: LatestQuery) {
    return this.audience.latest(q.platform)
  }

  @Get('snapshots')
  list(@Query() q: SnapshotQuery) {
    return this.audience.query(q)
  }

  @Post('snapshots')
  create(@Writer() w: WriteContext, @Body() body: CreateSnapshotDto) {
    return this.audience.createSnapshot(w, body)
  }

  @Post('snapshot-file')
  file(@Writer() w: WriteContext, @Body() body: SnapshotFileDto) {
    return this.audience.recordFile(w, body)
  }

  @Delete('snapshots/:id')
  remove(@Writer() w: WriteContext, @Param('id') id: string) {
    return this.audience.remove(w, id)
  }

  @Get('tiktok-vault')
  vault() {
    return this.audience.getVault()
  }

  @Put('tiktok-vault')
  putVault(@Writer() w: WriteContext, @Body() body: TikTokVaultDto) {
    return this.audience.putVault(w, body)
  }
}

@Module({ imports: [AnalyticsModule], controllers: [AudienceController], providers: [AudienceService], exports: [AudienceService] })
export class AudienceModule {}
