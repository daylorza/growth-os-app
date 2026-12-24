import { AsyncLocalStorage } from 'node:async_hooks'
import type { BaseDoc, Profile, Settings, Singleton, TenantConfig } from '@growth-os/contracts'
import { MemoryStore } from './memory.store'
import { MongoStore } from './mongo.store'
import { Store, type CollectionName, type Repository } from './store'

/**
 * Multi-tenant store registry: every client tenant gets its own isolated Store (a dedicated MongoDB database
 * or isolated in-memory namespace). Adding a second client is pure configuration, never a code rewrite.
 * The primary ("default") tenant always maps to the root Store so single-tenant setups work unchanged.
 */
export class TenantStoreRegistry {
  private readonly stores = new Map<string, Store>()

  constructor(
    private readonly defaultStore: Store,
    private readonly mongoUrl?: string,
  ) {
    this.stores.set('default', defaultStore)
  }

  /** Resolves an isolated Store for a configured tenant id, bootstrapping its profile & settings from config. */
  async forTenant(tenantId?: string): Promise<Store> {
    const id = tenantId?.trim().toLowerCase() || 'default'
    if (id === 'default') return this.defaultStore
    const existing = this.stores.get(id)
    if (existing) return existing
    const cfg = await this.defaultStore.collection<TenantConfig>('tenants').get(id)
    if (!cfg || !cfg.active) throw new Error(`Unknown or inactive tenant: ${id}`)
    const dbName = cfg.dbName?.trim() || `growth_os_${id.replace(/[^a-z0-9]/g, '_')}`
    const store = this.mongoUrl ? await MongoStore.connect(this.mongoUrl, dbName) : new MemoryStore()
    // Bootstrap isolated tenant store with its configured profile and discovery queries if not already seeded.
    if (!(await store.collection<Singleton<Profile>>('profiles').get('main'))) {
      await store.collection<Singleton<Profile>>('profiles').insert({ id: 'main', value: { ...cfg.profile, sample: false } })
    }
    if (!(await store.collection<Singleton<Settings>>('settings').get('main'))) {
      await store.collection<Singleton<Settings>>('settings').insert({
        id: 'main',
        value: {
          campaignStart: cfg.createdAt || new Date().toISOString().slice(0, 10),
          tiktokGoal: 1000,
          weeklyTikTokTarget: 5,
          planChecks: {},
          discoveryQueries: cfg.discoveryQueries ?? [],
          staggerBatchSize: 3,
          staggerIntervalMinutes: 45,
          bufferCommunityEnabled: false,
          threadsDiscoveryEnabled: false,
        },
      })
    }
    this.stores.set(id, store)
    return store
  }

  /** Drops a cached store handle if a tenant is removed or deactivated. */
  evict(tenantId: string) {
    if (tenantId !== 'default') this.stores.delete(tenantId)
  }

  has(tenantId: string) {
    return this.stores.has(tenantId)
  }

  /** Helper to read one collection directly from a tenant's isolated store. */
  async collectionFor<T extends BaseDoc>(tenantId: string | undefined, name: CollectionName) {
    return (await this.forTenant(tenantId)).collection<T>(name)
  }
}

/**
 * Request-scoped Store proxy backed by AsyncLocalStorage:
 * routes every service's `this.store.collection(...)` call to the active tenant's isolated Store
 * when `x-growth-tenant` (or `GROWTH_OS_TENANT`) is set, while defaulting transparently to the root Store.
 */
export class TenantAwareStore extends Store {
  private readonly als = new AsyncLocalStorage<Store>()
  readonly registry: TenantStoreRegistry

  constructor(
    private readonly rootStore: Store,
    mongoUrl?: string,
  ) {
    super()
    this.registry = new TenantStoreRegistry(rootStore, mongoUrl)
  }

  private current(): Store {
    return this.als.getStore() ?? this.rootStore
  }

  runWith<T>(store: Store, fn: () => T): T {
    return this.als.run(store, fn)
  }

  collection<T extends BaseDoc>(name: CollectionName): Repository<T> {
    return this.current().collection<T>(name)
  }

  ping(): Promise<boolean> {
    return this.current().ping()
  }
}
