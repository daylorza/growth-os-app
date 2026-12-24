import type { BaseDoc, TenantConfig } from '@growth-os/contracts'
import { MemoryStore } from './memory.store'
import { MongoStore } from './mongo.store'
import type { Store } from './store'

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

  /** Resolves an isolated Store for a configured tenant id. Never shares collections across tenants. */
  async forTenant(tenantId?: string): Promise<Store> {
    const id = tenantId?.trim().toLowerCase() || 'default'
    if (id === 'default') return this.defaultStore
    const existing = this.stores.get(id)
    if (existing) return existing
    const cfg = await this.defaultStore.collection<TenantConfig>('tenants').get(id)
    if (!cfg || !cfg.active) throw new Error(`Unknown or inactive tenant: ${id}`)
    const dbName = cfg.dbName?.trim() || `growth_os_${id.replace(/[^a-z0-9]/g, '_')}`
    const store = this.mongoUrl ? await MongoStore.connect(this.mongoUrl, dbName) : new MemoryStore()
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
  async collectionFor<T extends BaseDoc>(tenantId: string | undefined, name: Parameters<Store['collection']>[0]) {
    return (await this.forTenant(tenantId)).collection<T>(name)
  }
}
