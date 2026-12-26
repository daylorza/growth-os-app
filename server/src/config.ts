import type { Owner, Role } from '@growth-os/contracts'
import { existsSync, readFileSync } from 'node:fs'

export type KeyScope = 'mcp' | 'scripts'

export interface ApiKey {
  /** Recorded as the author of every write made with this key. */
  name: string
  role: Exclude<Role, 'creator'> | 'creator'
  token: string
  /** A key limited to the MCP endpoint (the analyst's connector) or to the scripts folder sync. Revocable on its own. */
  scope?: KeyScope
}

export interface Webhook {
  url: string
  key: string
}

/** A client workspace: its own login, keys, webhooks and database. */
export interface TenantConfig {
  id: string
  mongoDb: string
  creatorUser: string
  creatorPass: string
  keys: ApiKey[]
  webhooks: Partial<Record<Owner, Webhook>>
}

export interface AppConfig {
  host: string
  port: number
  mongoUrl: string | undefined
  mongoDb: string
  creatorUser: string
  creatorPass: string
  keys: ApiKey[]
  /** Where each role is woken up. A role without a webhook reads the API instead. */
  webhooks: Partial<Record<Owner, Webhook>>
  webhookRetryBaseMs: number
  /** Client workspaces next to the main one. Usually none. */
  tenants?: TenantConfig[]
}

export const CONFIG = Symbol('CONFIG')

const MIN_SECRET = 16

const key = (env: NodeJS.ProcessEnv, role: ApiKey['role'], fallbackName: string): ApiKey[] => {
  const prefix = `GROWTH_OS_${role.toUpperCase()}`
  const token = env[`${prefix}_KEY`]?.trim()
  if (!token) return []
  if (token.length < MIN_SECRET) throw new Error(`${prefix}_KEY is too short (min ${MIN_SECRET} characters).`)
  return [{ name: env[`${prefix}_NAME`]?.trim() || fallbackName, role, token }]
}

const webhook = (env: NodeJS.ProcessEnv, role: Owner): Webhook[] => {
  const url = env[`${role.toUpperCase()}_WEBHOOK_URL`]?.trim()
  if (!url) return []
  if (!/^https?:\/\//.test(url)) throw new Error(`${role.toUpperCase()}_WEBHOOK_URL must be an http(s) URL.`)
  return [{ url, key: env[`${role.toUpperCase()}_WEBHOOK_KEY`]?.trim() ?? '' }]
}

/**
 * Client workspaces from GROWTH_OS_TENANTS_FILE, a JSON file on the host (never in git): [{ "id", "env": { ... } }].
 * `env` takes the same names as the main workspace: GROWTH_OS_USER, GROWTH_OS_PASS, GROWTH_OS_<ROLE>_KEY, <ROLE>_WEBHOOK_URL.
 */
function loadTenants(file: string | undefined): TenantConfig[] {
  if (!file || !existsSync(file)) return []
  const list = JSON.parse(readFileSync(file, 'utf8')) as { id: string; env: NodeJS.ProcessEnv }[]
  return list.map(({ id, env }) => {
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(id) || id === 'main') throw new Error(`Workspace id "${id}" must be lowercase letters, digits or _, and not "main".`)
    const { GROWTH_OS_TENANTS_FILE: _none, ...own } = env
    const { creatorUser, creatorPass, keys, webhooks } = loadConfig(own)
    return { id, mongoDb: `growth_os_${id}`, creatorUser, creatorPass, keys, webhooks }
  })
}

/**
 * Fails closed: the server refuses to start without a creator login.
 * Keys: GROWTH_OS_ANALYST_KEY, GROWTH_OS_CREATIVE_KEY, GROWTH_OS_CREATOR_KEY (scripts), GROWTH_OS_WORKER_KEY (scheduler),
 * GROWTH_OS_CONNECTOR_KEY (analyst, /mcp only; the one the dashboard host accepts as ?key=).
 * GROWTH_OS_SCRIPTS_KEY (creator, the scripts folder sync only; the one key that lives on the creator's Mac).
 * Names for attribution: GROWTH_OS_<ROLE>_NAME. Webhooks: ANALYST_WEBHOOK_URL / ANALYST_WEBHOOK_KEY (and CREATIVE_…).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const creatorUser = env.GROWTH_OS_USER?.trim() ?? ''
  const creatorPass = env.GROWTH_OS_PASS ?? ''
  if (!creatorUser || creatorPass.length < MIN_SECRET) throw new Error(`GROWTH_OS_USER and GROWTH_OS_PASS (min ${MIN_SECRET} characters) are required.`)
  const connector = env.GROWTH_OS_CONNECTOR_KEY?.trim()
  if (connector && connector.length < 32) throw new Error('GROWTH_OS_CONNECTOR_KEY is too short (min 32 characters).')
  const scripts = env.GROWTH_OS_SCRIPTS_KEY?.trim()
  if (scripts && scripts.length < 32) throw new Error('GROWTH_OS_SCRIPTS_KEY is too short (min 32 characters).')
  const keys: ApiKey[] = [
    ...key(env, 'analyst', 'analyst'),
    ...key(env, 'creative', 'creative'),
    ...key(env, 'creator', creatorUser),
    ...key(env, 'worker', 'scheduler'),
    ...(connector ? [{ name: env.GROWTH_OS_CONNECTOR_NAME?.trim() || 'analyst-connector', role: 'analyst' as const, token: connector, scope: 'mcp' as const }] : []),
    ...(scripts ? [{ name: 'scripts-sync', role: 'creator' as const, token: scripts, scope: 'scripts' as const }] : []),
  ]
  const tenants = loadTenants(env.GROWTH_OS_TENANTS_FILE?.trim())
  const tokens = [...keys, ...tenants.flatMap((t) => t.keys)].map((k) => k.token)
  if (new Set(tokens).size !== tokens.length) throw new Error('Every key must be different.')
  const users = [creatorUser, ...tenants.map((t) => t.creatorUser)]
  if (new Set(users).size !== users.length || new Set(tenants.map((t) => t.id)).size !== tenants.length) throw new Error('Every workspace needs its own id and creator login.')
  return {
    host: env.GROWTH_OS_HOST?.trim() || '127.0.0.1',
    port: Number(env.GROWTH_OS_PORT ?? 8767),
    mongoUrl: env.GROWTH_OS_MONGO_URL?.trim() || undefined,
    mongoDb: env.GROWTH_OS_MONGO_DB?.trim() || 'growth_os',
    creatorUser,
    creatorPass,
    keys,
    webhooks: Object.fromEntries((['analyst', 'creative'] as const).flatMap((r) => webhook(env, r).map((w) => [r, w]))),
    webhookRetryBaseMs: Number(env.WEBHOOK_RETRY_BASE_MS ?? 1000),
    tenants,
  }
}
