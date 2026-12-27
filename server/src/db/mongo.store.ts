import { MongoClient, MongoServerError, type Collection, type Db, type Document, type IndexSpecification } from 'mongodb'
import type { BaseDoc } from '@growth-os/contracts'
import { COLLECTIONS, DuplicateIdError, Store, type CollectionName, type Filter, type ListOptions, type Repository } from './store'

const NO_MONGO_ID = { projection: { _id: 0 } } as const
const ONLY_ID = { projection: { _id: 0, id: 1 } } as const

/** Secondary indexes matching every filtered query in the API. */
const SECONDARY_INDEXES: [CollectionName, IndexSpecification, { unique?: boolean }?][] = [
  ['analytics_facts', { platform: 1, metric: 1, date: 1 }],
  ['analytics_facts', { platform: 1, id: 1 }],
  ['handoffs', { contentItemId: 1, id: 1 }],
  ['handoffs', { to: 1, id: 1 }],
  ['audience_snapshots', { platform: 1, date: 1 }],
  ['briefs', { contentItemId: 1, id: 1 }],
  ['hooks', { contentItemId: 1, id: 1 }],
  ['scripts', { contentItemId: 1, id: 1 }],
  ['scripts', { file: 1, id: 1 }],
  ['captions', { contentItemId: 1, id: 1 }],
  ['experiments', { contentItemId: 1, id: 1 }],
  ['content_items', { status: 1, id: 1 }],
  ['coupons', { code: 1 }, { unique: true }],
  ['campaign_deliveries', { campaignId: 1, id: 1 }],
  ['keywords', { active: 1, id: 1 }],
  ['audit_log', { at: -1 }],
]

class MongoRepository<T extends BaseDoc> implements Repository<T> {
  constructor(private readonly c: Collection<Document>) {}

  async list(filter: Filter = {}, options?: ListOptions) {
    for (const [k, v] of Object.entries(filter)) {
      if (k.startsWith('$') || (v !== null && typeof v === 'object')) throw new Error(`Invalid query filter for ${k}.`)
    }
    const query: Document = options?.absent ? { ...filter, [options.absent]: { $exists: false } } : filter
    return (await this.c.find(query, NO_MONGO_ID).sort({ id: 1 }).toArray()) as unknown as T[]
  }
  async listIds() {
    const rows = (await this.c.find({}, ONLY_ID).toArray()) as unknown as { id: string }[]
    return rows.map((r) => r.id)
  }
  async get(id: string) {
    return (await this.c.findOne({ id }, NO_MONGO_ID)) as unknown as T | null
  }
  async insert(doc: T) {
    try {
      await this.c.insertOne({ ...doc })
    } catch (e) {
      if (e instanceof MongoServerError && e.code === 11000) throw new DuplicateIdError(doc.id)
      throw e
    }
    return doc
  }
  async replace(doc: T) {
    const r = await this.c.replaceOne({ id: doc.id }, { ...doc })
    return r.matchedCount ? doc : null
  }
  async upsert(doc: T) {
    await this.c.replaceOne({ id: doc.id }, { ...doc }, { upsert: true })
    return doc
  }
  async remove(id: string) {
    return (await this.c.deleteOne({ id })).deletedCount === 1
  }
}

async function ensureIndexes(db: Db) {
  await Promise.all([
    ...COLLECTIONS.map((name) => db.collection(name).createIndex({ id: 1 }, { unique: true })),
    ...SECONDARY_INDEXES.map(([name, spec, opts]) => db.collection(name).createIndex(spec, opts ?? {})),
  ])
}

export class MongoStore extends Store {
  private constructor(
    private readonly client: MongoClient,
    private readonly db: Db,
    private readonly ownsClient = true,
  ) {
    super()
  }

  static async connect(url: string, dbName: string): Promise<MongoStore> {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 10_000 })
    await client.connect()
    const db = client.db(dbName)
    await ensureIndexes(db)
    return new MongoStore(client, db, true)
  }

  /** Reuses this store's MongoClient pool for another tenant database on the same cluster. */
  async forDatabase(dbName: string): Promise<MongoStore> {
    const db = this.client.db(dbName)
    await ensureIndexes(db)
    return new MongoStore(this.client, db, false)
  }

  collection<T extends BaseDoc>(name: CollectionName): Repository<T> {
    return new MongoRepository<T>(this.db.collection(name))
  }

  async ping() {
    try {
      await this.db.command({ ping: 1 })
      return true
    } catch {
      return false
    }
  }

  close() {
    return this.ownsClient ? this.client.close() : Promise.resolve()
  }
}
