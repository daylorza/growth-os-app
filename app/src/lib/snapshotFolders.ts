import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isSnapshotName, parseSnapshotFile } from '@growth-os/contracts/dist/src/snapshotFile.js'
import type { SnapshotFiles } from './store'

const MAX_BYTES = 100_000

/** Reads the snapshot files at the top of each folder. The folders are read only: nothing is written, moved or deleted. */
export function readSnapshotFolders(dirs: string[], today: string): SnapshotFiles {
  const out: SnapshotFiles = { snapshots: [], problems: [] }
  const seen = new Set<string>()
  for (const [i, dir] of dirs.entries()) {
    if (!existsSync(/*turbopackIgnore: true*/ dir)) {
      if (i) out.problems.push(`Snapshot folder ${i} is missing. Check GROWTH_OS_SNAPSHOT_DIRS.`)
      continue
    }
    let names: string[]
    try {
      names = readdirSync(/*turbopackIgnore: true*/ dir).filter(isSnapshotName).sort()
    } catch (e) {
      out.problems.push(`Snapshot folder ${i || 'private/snapshots'} could not be read (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}).`)
      continue
    }
    for (const name of names) {
      const path = join(dir, name)
      try {
        if (statSync(/*turbopackIgnore: true*/ path).size > MAX_BYTES) throw new Error('it is too large')
        const { records, problems } = parseSnapshotFile(name, readFileSync(/*turbopackIgnore: true*/ path, 'utf8'))
        out.problems.push(...problems.map((p) => `${name}: ${p}`))
        for (const r of records) {
          if (r.date > today) out.problems.push(`${name}: the date is in the future, so it is not shown.`)
          // The same file in two folders counts once; the first folder wins.
          else if (!seen.has(`${r.id}:${r.count}`)) {
            const taken = seen.has(r.id)
            seen.add(r.id).add(`${r.id}:${r.count}`)
            out.snapshots.push({ ...r, id: taken ? `${r.id}:${i}` : r.id, verified: false })
          }
        }
      } catch (e) {
        out.problems.push(`${name} could not be read (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}).`)
      }
    }
  }
  return out
}
