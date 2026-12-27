import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Script, ScriptFileDto } from '@growth-os/contracts'
import { SCRIPT_FILE_PATTERN, scriptRev } from '@growth-os/contracts/dist/src/scriptFile.js'
import { wordsDiffer } from './scripts.ts'
import { readScript, readScriptFiles, writeScript } from './scriptsFolder.ts'

export interface SyncApi {
  list: () => Promise<Script[]>
  save: (body: ScriptFileDto) => Promise<unknown>
}
export interface SyncOptions {
  dir: string
  api: SyncApi
  log: (line: string) => void
  dryRun?: boolean
  /** Settles one conflict: which side's version of the file wins. The other is kept as an earlier version. */
  keep?: { side: 'mac' | 'server'; file: string }
}
export interface SyncResult {
  sent: number
  written: number
  removed: number
  conflicts: string[]
}

const key = (file: string) => file.normalize('NFC')

/**
 * Two-way sync of script files, by name. The server remembers the version the folder last had, so each side is compared
 * with that: whichever changed wins, and if both did, neither is touched and the file is reported.
 */
export async function syncScripts({ dir, api, log, dryRun = false, keep }: SyncOptions): Promise<SyncResult> {
  const { scripts, unreadable } = readScriptFiles(dir)
  const local = new Map(scripts.map((s) => [key(s.file), s]))
  const remote = new Map((await api.list()).filter((s) => s.file).map((s) => [key(s.file!), s]))
  const result: SyncResult = { sent: 0, written: 0, removed: 0, conflicts: [] }
  // An unmounted or wrong folder looks like "everything was deleted". It never is.
  if (!local.size && [...remote.values()].some((r) => !r.gone)) throw new Error('The scripts folder has no scripts in it, but the server does. Nothing was changed. Check the folder.')
  const picked = keep && key(keep.file)
  if (picked && !local.has(picked) && !remote.has(picked)) throw new Error(`There is no script file called ${keep.file}.`)

  const say = (what: string, file: string, why = '') => log(`${(dryRun ? `would ${what}` : what).padEnd(dryRun ? 22 : 14)}${file}${why && `  (${why})`}`)
  const save = (body: ScriptFileDto) => (dryRun ? undefined : api.save(body))
  const send = async (file: string, text: string, base: string, keepOld: boolean, why?: string) => {
    await save({ file, text, base, keep: keepOld, inFolder: true, gone: false })
    result.sent++
    say('send', file, why)
  }
  const write = async (r: Script, name: string, before: string | null) => {
    if (!dryRun) {
      // The file may have been saved in an editor since the listing.
      const now = existsSync(join(dir, name)) ? readScript(dir, name) : null
      if (now !== before) throw new Error(`${name} changed during the sync. Run it again.`)
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeScript(dir, name, r.body, before != null && wordsDiffer(name, before, r.body))
      await save({ file: r.file!, text: r.body, base: r.rev!, inFolder: true, gone: false })
    }
    result.written++
    say('write', name, 'changed in the dashboard')
  }
  const conflict = (file: string, why: string) => {
    result.conflicts.push(file)
    log(`CONFLICT      ${file}  (${why})`)
  }

  for (const name of [...new Set([...local.keys(), ...remote.keys()])].sort()) {
    if (picked && name !== picked) continue
    const l = local.get(name)
    const r = remote.get(name)
    const rev = l && scriptRev(l.text)
    if (!l && unreadable.some((f) => key(f) === name)) {
      log(`left alone    ${name}  (over 300 KB, or not plain text)`)
      continue
    }
    const edited = !!r && r.rev !== r.folderRev
    if (l && !r) await send(name, l.text, '', false, 'new')
    else if (l && r) {
      if (rev === r.rev) {
        if (edited || r.gone) await save({ file: name, text: l.text, base: r.rev!, inFolder: true, gone: false })
      } else if (picked ? keep!.side === 'mac' : !edited || r.gone) await send(name, l.text, r.rev!, picked != null || wordsDiffer(name, r.body, l.text), 'changed in the folder')
      else if (picked ? keep!.side === 'server' : rev === r.folderRev) await write(r, l.file, l.text)
      else conflict(name, 'changed in the folder and in the dashboard')
    } else if (r && !r.gone) {
      if (picked && keep!.side === 'server') {
        if (!SCRIPT_FILE_PATTERN.test(name)) throw new Error(`${name} is not a name this folder can have.`)
        await write(r, name, existsSync(join(dir, name)) ? readScript(dir, name) : null)
      } else if (edited && !picked) conflict(name, 'gone from the folder, but changed in the dashboard')
      else {
        await save({ file: name, text: r.body, base: r.rev!, inFolder: true, gone: true })
        result.removed++
        const moved = scripts.find((s) => !remote.has(key(s.file)) && scriptRev(s.text) === r.rev)
        say('hide', name, moved ? `renamed to ${moved.file}` : 'no longer a script in the folder')
      }
    }
  }
  return result
}
