import type { BaseDoc } from '@growth-os/contracts'

/** Equality filter on top-level fields. Kept deliberately small so any backend (MongoDB now, SQL later) can serve it. */
export type Filter = Record<string, string | number | boolean>

export class DuplicateIdError extends Error {
  constructor(readonly id: string) {
    super(`An item with id ${id} already exists.`)
  }
}

export interface ListOptions {
  /** Exclude documents where this top-level field exists. */
  absent?: string
}

/** Storage-agnostic access to one collection. Services depend on this, never on a driver. */
export interface Repository<T extends BaseDoc> {
  list(filter?: Filter, options?: ListOptions): Promise<T[]>
  /** Returns only document ids, avoiding transferring full documents when allocating sequential ids. */
  listIds(): Promise<string[]>
  get(id: string): Promise<T | null>
  /** Throws DuplicateIdError if the id exists. */
  insert(doc: T): Promise<T>
  /** Replaces the whole document. Returns null if it does not exist. */
  replace(doc: T): Promise<T | null>
  /** Atomically inserts or replaces the document by id. */
  upsert(doc: T): Promise<T>
  remove(id: string): Promise<boolean>
}

export const COLLECTIONS = [
  'profiles',
  'brief',
  'settings',
  'audience_snapshots',
  'tiktok_vault',
  'content_items',
  'handoffs',
  'experiments',
  'engagement_queue',
  'leads',
  'keywords',
  'resources',
  'tasks',
  'checkins',
  'coupons',
  'redemptions',
  'campaign_deliveries',
  'reports',
  'briefs',
  'hooks',
  'scripts',
  'captions',
  'events',
  'analytics_facts',
  'audit_log',
  'migrations',
] as const
export type CollectionName = (typeof COLLECTIONS)[number]

export abstract class Store {
  abstract collection<T extends BaseDoc>(name: CollectionName): Repository<T>
  abstract ping(): Promise<boolean>
  close(): Promise<void> {
    return Promise.resolve()
  }
}
