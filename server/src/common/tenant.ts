/**
 * Client workspaces. Each tenant is configuration: its own login, keys, webhooks and database. A request belongs to
 * the tenant whose credential it carries, and every service reads the store through here, so no service (and no
 * query) can name another tenant. With no tenants configured there is one workspace, exactly as before.
 */
import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { BaseDoc } from '@growth-os/contracts'
import type { CollectionName } from '../db/store'
import { Store, type Repository } from '../db/store'

export const MAIN = 'main'
const current = new AsyncLocalStorage<{ tenant?: string }>()

/** Express middleware: one empty workspace slot per request. The auth guard fills it in from the credential. */
export const tenantScope = (_req: unknown, _res: unknown, next: () => void) => current.run({}, next)

export const enterTenant = (tenant: string) => {
  const slot = current.getStore()
  if (slot) slot.tenant = tenant
}
/** Outside a request (startup, tests on a service) this is the main workspace. */
export const currentTenant = () => (current.getStore() ? current.getStore()!.tenant : MAIN)

@Injectable()
export class TenantStore extends Store implements OnModuleDestroy {
  constructor(
    private readonly main: Store,
    private readonly clients: ReadonlyMap<string, Store> = new Map(),
  ) {
    super()
  }

  collection<T extends BaseDoc>(name: CollectionName): Repository<T> {
    const tenant = currentTenant()
    const store = tenant === MAIN ? this.main : tenant && this.clients.get(tenant)
    if (!store) throw new Error('No workspace for this request.')
    return store.collection<T>(name)
  }

  async ping() {
    return (await Promise.all([this.main, ...this.clients.values()].map((s) => s.ping()))).every(Boolean)
  }

  async onModuleDestroy() {
    await Promise.all([this.main, ...this.clients.values()].map((s) => s.close()))
  }
}
