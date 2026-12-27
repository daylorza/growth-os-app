import { createContext, useContext, useSyncExternalStore } from 'react'
import { today } from './dates'
import { privateWorkspace, sampleMode, setPrivateData, type PrivateData } from './private'
import { diff, fetchStateIfChanged, fromEndpoint, isRedirecting401, send, type EndpointState } from './remote'
import { createBlankSeed, createSeed, migrateState, realOnly, type Migrations } from './seed'
import type { AppState, CollectionKey, FollowerSnapshot } from './types'

const REAL_KEY = 'growth-os:v1'
/** The sample keeps its own copy, so trying it never touches real data. */
const KEY = () => (sampleMode() ? `${REAL_KEY}:sample` : REAL_KEY)
/** Offline copy of the endpoint's data. Never the source of truth: read-only when the endpoint is unreachable. */
const CACHE_KEY = 'growth-os:v1:endpoint-cache'
/** Storage keys used by older builds, listed in the private workspace's migrations. */
const legacyKeys = () => (privateWorkspace() as { migrations?: Migrations } | undefined)?.migrations?.storageKeys ?? []

/**
 * Where data lives:
 * - local: this browser's localStorage (no endpoint configured, e.g. the public demo or dev).
 * - endpoint: the Growth OS API is the source of truth; edits are sent as REST calls.
 * - empty: the endpoint has no workspace yet (run the migration). Shows an empty dashboard, saves nothing.
 * - offline: the endpoint is unreachable; the last cached copy is shown read-only.
 */
export type SyncMode = 'local' | 'endpoint' | 'empty' | 'offline'

/** `today` is the server's date, so the first client render matches the server HTML. */
export type InitialData = (
  | { mode: 'local'; private: PrivateData }
  | { mode: 'endpoint'; state: EndpointState }
  | { mode: 'offline'; error: string }
) & { today: string }

export interface SyncStatus {
  mode: SyncMode
  pending: boolean
  error: string | null
  lastSync: string | null
}

function loadLocal(): AppState | null {
  try {
    const raw = localStorage.getItem(KEY()) ?? legacyKeys().map((k) => localStorage.getItem(k)).find(Boolean)
    if (raw) {
      const parsed = JSON.parse(raw) as AppState
      // Older builds saved the sample under the same key. It is not this person's data.
      if (parsed.version === 1 && !!parsed.profile?.sample === sampleMode()) return realOnly(migrateState(parsed as AppState & Record<string, unknown>, createSeed()))
    }
  } catch {
    /* fall through to a fresh seed */
  }
  return null
}

const hasStorage = () => typeof localStorage !== 'undefined'

let state: AppState | null = null
/** Last state confirmed by the endpoint. Edits are diffed against it. */
let synced: AppState | null = null
let status: SyncStatus = { mode: 'local', pending: false, error: null, lastSync: null }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const ensure = (): AppState => (state ??= (hasStorage() && loadLocal()) || createSeed())

const setStatus = (s: Partial<SyncStatus>) => {
  const keys = Object.keys(s) as (keyof SyncStatus)[]
  if (keys.every((k) => Object.is(status[k], s[k]))) return
  status = { ...status, ...s }
  emit()
}

function applyEndpoint(s: EndpointState) {
  const base = s.profile ? createBlankSeed(s.profile, state?.settings.campaignStart) : createSeed()
  const mapped = fromEndpoint(s, { ...base, tiktokImport: state?.tiktokImport ?? null })
  setPrivateData(mapped.private)
  state = synced = realOnly(mapped.state)
  if (hasStorage())
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(s))
    } catch {
      /* cache is best-effort */
    }
  return state
}

/** Signing out takes the offline copy along, so the next person to sign in here never sees it. */
export const forgetOfflineCopy = () => {
  if (hasStorage()) localStorage.removeItem(CACHE_KEY)
}

/** The state the server rendered with. Pure (no localStorage), so server and client hydrate identically. */
export function initialView(initial: InitialData): AppState {
  if (initial.mode === 'local') {
    setPrivateData(initial.private)
    return createSeed(initial.today)
  }
  if (initial.mode === 'endpoint' && initial.state.initialized) {
    const base = createBlankSeed(initial.state.profile!, initial.today)
    const mapped = fromEndpoint(initial.state, base)
    setPrivateData(mapped.private)
    return realOnly(mapped.state)
  }
  setPrivateData({})
  return createSeed(initial.today)
}

/** Called once in the browser by the workspace provider. */
export function initStore(initial: InitialData) {
  if (initial.mode === 'local') {
    setPrivateData(initial.private)
    state = (hasStorage() && loadLocal()) || createSeed()
    status = { mode: 'local', pending: false, error: null, lastSync: null }
  } else if (initial.mode === 'endpoint' && initial.state.initialized) {
    applyEndpoint(initial.state)
    status = { mode: 'endpoint', pending: false, error: null, lastSync: new Date().toISOString() }
  } else if (initial.mode === 'endpoint') {
    setPrivateData({})
    state = createSeed()
    status = { mode: 'empty', pending: false, error: 'The endpoint has no workspace yet. Run the one-time migration.', lastSync: null }
  } else {
    const cached = hasStorage() ? localStorage.getItem(CACHE_KEY) : null
    if (cached) {
      try {
        applyEndpoint(JSON.parse(cached) as EndpointState)
      } catch {
        forgetOfflineCopy()
        state = createSeed()
      }
    } else state = createSeed()
    status = { mode: 'offline', pending: false, error: `Endpoint unreachable (${initial.error}). Showing the last cached copy, read-only.`, lastSync: null }
  }
  clearTimeout(timer)
  timer = undefined
  clearTimeout(localSaveTimer)
  localSaveTimer = undefined
  flushPromise = null
  lastEtag = null
  emit()
}

let timer: ReturnType<typeof setTimeout> | undefined
let flushPromise: Promise<void> | null = null
let lastEtag: string | null = null
let localSaveTimer: ReturnType<typeof setTimeout> | undefined
let lifecycleWired = false
const SYNC_DELAY_MS = 600
const LOCAL_SAVE_DELAY_MS = 300

function persistLocalNow() {
  clearTimeout(localSaveTimer)
  localSaveTimer = undefined
  if (status.mode !== 'local' || !state || !hasStorage()) return
  try {
    localStorage.setItem(KEY(), JSON.stringify(state))
  } catch {
    /* storage full or unavailable: keep in memory */
  }
}

function wireLifecycle() {
  if (lifecycleWired || typeof window === 'undefined') return
  lifecycleWired = true
  window.addEventListener('pagehide', persistLocalNow)
  window.addEventListener('beforeunload', (e) => {
    persistLocalNow()
    if (status.mode === 'endpoint' && (state !== synced || flushPromise)) {
      e.preventDefault()
      e.returnValue = ''
    }
  })
}

async function flush(): Promise<void> {
  if (flushPromise) return flushPromise
  if (status.mode !== 'endpoint' || !synced || !state) return
  const target = state
  const ops = diff(synced, target)
  if (!ops.length) {
    synced = target
    setStatus({ pending: state !== synced })
    return
  }
  let run!: Promise<void>
  run = Promise.resolve().then(async () => {
    try {
      for (const op of ops) await send(op)
      synced = target
      lastEtag = null
      setStatus({ pending: state !== synced, error: null, lastSync: new Date().toISOString() })
    } catch (e) {
      if (isRedirecting401()) return
      setStatus({ error: e instanceof Error ? e.message : String(e) })
      // Roll back to what the endpoint actually holds, unless newer concurrent edits superseded target.
      if (state === target) await refresh(true)
    } finally {
      if (flushPromise === run) flushPromise = null
      if (!isRedirecting401() && state !== synced) schedule()
    }
  })
  flushPromise = run
  return run
}

const schedule = () => {
  clearTimeout(timer)
  timer = setTimeout(() => void flush(), SYNC_DELAY_MS)
}

/** Pull the endpoint's latest data (e.g. handoffs written by agents). Skipped while local edits are pending. */
export async function refresh(force = false) {
  if (status.mode !== 'endpoint' && status.mode !== 'offline') return
  if (!force && state !== synced) return
  const before = state
  try {
    const res = await fetchStateIfChanged(force ? null : lastEtag)
    if ('unchanged' in res) {
      setStatus({ mode: 'endpoint', pending: false, lastSync: new Date().toISOString(), error: null })
      return
    }
    if (!force && state !== before) return
    if (!res.state.initialized) return
    lastEtag = res.etag
    applyEndpoint(res.state)
    setStatus({ mode: 'endpoint', pending: false, lastSync: new Date().toISOString(), ...(force ? {} : { error: null }) })
  } catch (e) {
    if (!force && !isRedirecting401()) setStatus({ error: e instanceof Error ? e.message : String(e) })
  }
}

/** A call that is more than an edit (e.g. switching auto-send on): saves open edits first, then reloads. Returns the error, if any. */
export async function act(path: string, body: object): Promise<string | null> {
  if (status.mode !== 'endpoint') return 'This runs on your Growth OS server. This browser-only workspace cannot do it.'
  clearTimeout(timer)
  await flush()
  if (state !== synced) await flush()
  if (state !== synced) return status.error ?? 'Your last edit is still saving. Try again in a moment.'
  try {
    await send({ method: 'POST', path, body })
    await refresh(true)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

function commit(next: AppState, immediate = false) {
  wireLifecycle()
  if (status.mode === 'offline' || status.mode === 'empty') {
    setStatus({ error: status.mode === 'offline' ? 'Offline: changes are not saved until the endpoint is reachable.' : 'The endpoint has no workspace yet. Run the one-time migration first.' })
    return
  }
  state = next
  if (status.mode === 'endpoint') {
    if (!status.pending) setStatus({ pending: true })
    else emit()
    schedule()
    return
  }
  if (immediate) persistLocalNow()
  else {
    clearTimeout(localSaveTimer)
    localSaveTimer = setTimeout(persistLocalNow, LOCAL_SAVE_DELAY_MS)
  }
  emit()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** The state the server rendered with, provided by the workspace provider for hydration. */
export const ServerStateContext = createContext<AppState | null>(null)

export function useAppState() {
  const server = useContext(ServerStateContext)
  return useSyncExternalStore(subscribe, ensure, () => server ?? ensure())
}

/** The date the server rendered with, provided by the workspace provider for hydration. */
export const ServerTodayContext = createContext<string | null>(null)

export interface SnapshotFiles {
  snapshots: FollowerSnapshot[]
  /** Files or lines that could not be read, in plain words. */
  problems: string[]
}
/** Snapshot files the server read for this request (local mode). A refreshed page brings new ones. */
export const SnapshotFilesContext = createContext<SnapshotFiles>({ snapshots: [], problems: [] })

const noSubscribe = () => () => {}

/** Today's date: the server's during hydration, then the browser's own. Use this in render instead of today(). */
export function useToday() {
  const server = useContext(ServerTodayContext)
  return useSyncExternalStore(noSubscribe, today, () => server ?? today())
}

const getStatus = () => status
const serverStatus: SyncStatus = { mode: 'local', pending: false, error: null, lastSync: null }
export const useSyncStatus = () => useSyncExternalStore(subscribe, getStatus, () => serverStatus)

export const getState = () => ensure()

export const update = (fn: (s: AppState) => AppState) => commit(fn(ensure()))

type Item<K extends CollectionKey> = AppState[K][number]

export function upsert<K extends CollectionKey>(key: K, item: Item<K>) {
  update((s) => {
    const list = s[key] as Item<K>[]
    const exists = list.some((i) => i.id === item.id)
    return { ...s, [key]: exists ? list.map((i) => (i.id === item.id ? item : i)) : [...list, item] }
  })
}

export function patch<K extends CollectionKey>(key: K, id: string, changes: Partial<Item<K>>) {
  update((s) => ({
    ...s,
    [key]: (s[key] as Item<K>[]).map((i) => (i.id === id ? { ...i, ...changes } : i)),
  }))
}

export function remove<K extends CollectionKey>(key: K, id: string) {
  update((s) => ({ ...s, [key]: (s[key] as Item<K>[]).filter((i) => i.id !== id) }))
}

export const exportJSON = () => JSON.stringify(ensure(), null, 2)

export function importJSON(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as AppState
    if (parsed.version !== 1 || !Array.isArray(parsed.content)) return 'That file is not a Growth OS export.'
    commit(migrateState(parsed as AppState & Record<string, unknown>, createSeed()), true)
    return null
  } catch {
    return 'That file is not valid JSON.'
  }
}

export const resetAll = (seed: AppState = createSeed()) => commit(seed, true)
