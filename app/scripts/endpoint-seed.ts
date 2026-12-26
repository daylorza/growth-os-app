/**
 * Copies scripts and dated snapshots from this machine to the Growth OS endpoint, once. It is a copy, not a sync:
 * later edits in the folder do not follow. Records already there are left alone. Prints the plan unless --write is given.
 *
 *   GROWTH_OS_API=http://host:8767 GROWTH_OS_CREATOR_KEY=… GROWTH_OS_SCRIPTS_DIR=… pnpm endpoint:seed [--write]
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readFolder } from '../src/lib/scriptsFolder.ts'
import type { FollowerSnapshot } from '../src/lib/types'

const env = (k: string) => process.env[k]?.trim() ?? ''
const api = env('GROWTH_OS_API').replace(/\/$/, '')
const key = env('GROWTH_OS_CREATOR_KEY')
const write = process.argv.includes('--write')
if (!api || !key) throw new Error('GROWTH_OS_API and GROWTH_OS_CREATOR_KEY are required.')

async function call<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(`${api}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

async function add(path: string, items: { id: string }[], name: (x: { id: string }) => string) {
  const have = new Set((await call<{ id: string }[]>(path)).map((x) => x.id))
  for (const x of items) {
    if (have.has(x.id)) console.log(`already there  ${name(x)}`)
    else {
      if (write) await call(path, x)
      console.log(`${write ? 'added          ' : 'would add      '}${name(x)}`)
    }
  }
}

const scriptsDir = env('GROWTH_OS_SCRIPTS_DIR')
if (scriptsDir) {
  const items = readFolder(scriptsDir).scripts.map((s) => ({
    id: `C-SCRIPT-${createHash('sha256').update(`${s.file}:${s.title}`).digest('hex').slice(0, 8)}`,
    title: s.title,
    owner: 'creator',
    status: s.status === 'idea' ? 'idea' : 'draft',
    talkingPoints: s.body,
    ...(s.caption?.final ? { caption: s.caption.text } : {}),
  }))
  await add('/api/content', items, (x) => `script    ${(x as (typeof items)[number]).title}`)
}

const snapshots = join(env('GROWTH_OS_PRIVATE_DIR') || join(process.cwd(), '..', 'private'), 'snapshots')
if (existsSync(snapshots)) {
  const all = readdirSync(snapshots).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(snapshots, f), 'utf8')) as FollowerSnapshot[])
  // The endpoint stores exact counts on exact days. "About" and "sometime in a month" stay out rather than turn exact.
  const exact = all.filter((s) => !s.approx && !s.dateLabel)
  for (const s of all.filter((x) => !exact.includes(x))) console.log(`left out       snapshot  ${s.platform}: not an exact count on an exact day`)
  const items = exact.map((s) => ({ id: s.id, platform: s.platform, date: s.date, source: [s.source, s.reading].filter(Boolean).join(', '), sourceType: 'manual', metrics: { followers: s.count, ...(/^\d+$/.test(s.totals?.Following ?? '') ? { following: Number(s.totals!.Following) } : {}) }, verified: s.verified }))
  await add('/api/audience/snapshots', items, (x) => `snapshot  ${(x as (typeof items)[number]).platform} ${(x as (typeof items)[number]).date}`)
}
if (!write) console.log('\nNothing was written. Run again with --write.')
