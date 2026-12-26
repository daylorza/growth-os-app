/**
 * Copies the snapshot files on this machine to the Growth OS endpoint. Prints the plan unless --write is given.
 * Scripts have their own two-way sync: pnpm scripts:sync.
 *
 *   GROWTH_OS_API=http://host:8767 GROWTH_OS_CREATOR_KEY=… pnpm endpoint:seed [--write]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { isSnapshotName } from '@growth-os/contracts/dist/src/snapshotFile.js'

const env = (k: string) => process.env[k]?.trim() ?? ''
const api = env('GROWTH_OS_API').replace(/\/$/, '')
const key = env('GROWTH_OS_CREATOR_KEY')
const write = process.argv.includes('--write')
if (!api || !key) throw new Error('GROWTH_OS_API and GROWTH_OS_CREATOR_KEY are required.')

async function call<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${api}${path}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

// Each file goes up unchanged, in one call. Sending a day again replaces it or changes nothing.
const dirs = [join(env('GROWTH_OS_PRIVATE_DIR') || join(process.cwd(), '..', 'private'), 'snapshots'), ...env('GROWTH_OS_SNAPSHOT_DIRS').split(delimiter)].filter((d) => d && existsSync(d))
for (const [name, dir] of new Map(dirs.toReversed().flatMap((d) => readdirSync(d).filter(isSnapshotName).map((f) => [f, d] as const)))) {
  const r = write ? await call<{ status: string }>('/api/audience/snapshot-file', { name, text: readFileSync(join(dir, name), 'utf8') }) : null
  console.log(`${(r?.status ?? 'would send').padEnd(15)}${name}`)
}
if (!write) console.log('\nNothing was written. Run again with --write.')
