/**
 * Copies scripts and snapshot files from this machine to the Growth OS endpoint, once. It is a copy, not a sync:
 * later edits in the folder do not follow. Scripts already there are left alone. Prints the plan unless --write is given.
 *
 *   GROWTH_OS_API=http://host:8767 GROWTH_OS_CREATOR_KEY=… GROWTH_OS_SCRIPTS_DIR=… pnpm endpoint:seed [--write]
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { isSnapshotName } from '@growth-os/contracts/dist/src/snapshotFile.js'
import { readFolder } from '../src/lib/scriptsFolder.ts'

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

// Each file goes up unchanged, in one call. Sending a day again replaces it or changes nothing.
const dirs = [join(env('GROWTH_OS_PRIVATE_DIR') || join(process.cwd(), '..', 'private'), 'snapshots'), ...env('GROWTH_OS_SNAPSHOT_DIRS').split(delimiter)].filter((d) => d && existsSync(d))
for (const [name, dir] of new Map(dirs.toReversed().flatMap((d) => readdirSync(d).filter(isSnapshotName).map((f) => [f, d] as const)))) {
  const r = write ? await call<{ status: string }>('/api/audience/snapshot-file', { name, text: readFileSync(join(dir, name), 'utf8') }) : null
  console.log(`${(r?.status ?? 'would send').padEnd(15)}${name}`)
}
if (!write) console.log('\nNothing was written. Run again with --write.')
