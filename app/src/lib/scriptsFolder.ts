import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCRIPT_MAX_BYTES, scriptRev } from '@growth-os/contracts/dist/src/scriptFile.js'
import { isScriptFile, parseScripts, sortScripts, type ScriptsView, type ScriptVersion } from './scripts.ts'

const VERSIONS = '.versions'
const isMarkdown = (f: string) => /\.md$/i.test(f) && !f.startsWith('.') && !f.includes('.sync-conflict-')

export interface ScriptFile {
  file: string
  text: string
}

/** GROWTH_OS_SCRIPTS_DIR, or the `scripts` link in the private folder. A link that leads nowhere still counts, so it is reported. */
export function localScriptsDir(privateDir: string): string {
  const link = join(privateDir, 'scripts')
  return process.env.GROWTH_OS_SCRIPTS_DIR?.trim() || (lstatSync(/*turbopackIgnore: true*/ link, { throwIfNoEntry: false }) ? link : '')
}

/** Markdown files at the top of the folder and one level down. */
function names(dir: string): string[] {
  return readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isFile()) return isMarkdown(e.name) ? [e.name] : []
    if (!e.isDirectory() || e.name.startsWith('.')) return []
    return readdirSync(/*turbopackIgnore: true*/ join(dir, e.name), { withFileTypes: true }).filter((f) => f.isFile() && isMarkdown(f.name)).map((f) => `${e.name}/${f.name}`)
  })
}

/** Null when the file is too large or not UTF-8: writing it back would damage it, so it is never opened for changes. */
export function readScript(dir: string, file: string): string | null {
  const path = join(dir, file)
  if (statSync(/*turbopackIgnore: true*/ path).size > SCRIPT_MAX_BYTES) return null
  const bytes = readFileSync(/*turbopackIgnore: true*/ path)
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) ? text : null
}

/** Every script file in the folder. `other`: Markdown that is not a script. `unreadable`: too large, or not plain text. */
export function readScriptFiles(dir: string) {
  const out = { scripts: [] as ScriptFile[], other: [] as string[], unreadable: [] as string[] }
  for (const file of names(dir)) {
    const text = readScript(dir, file)
    if (text == null) out.unreadable.push(file)
    else if (isScriptFile(file, text)) out.scripts.push({ file, text })
    else out.other.push(file)
  }
  return out
}

export function readFolder(dir: string): ScriptsView {
  const { scripts, other, unreadable } = readScriptFiles(dir)
  return {
    source: 'folder',
    scripts: sortScripts(scripts.flatMap(({ file, text }) => parseScripts(file, text, scriptRev(text)))),
    skipped: [...other, ...unreadable].filter((f) => !f.includes('/')).sort(),
  }
}

const versionsDir = (dir: string, file: string) => join(dir, VERSIONS, file.replaceAll('/', '__'))

/** Writes a script file. With `keep`, the replaced text is saved first, in the hidden .versions folder next to the scripts. */
export function writeScript(dir: string, file: string, text: string, keep: boolean) {
  const path = join(dir, file)
  if (keep && existsSync(/*turbopackIgnore: true*/ path)) {
    const to = versionsDir(dir, file)
    mkdirSync(/*turbopackIgnore: true*/ to, { recursive: true })
    const prev = readFileSync(/*turbopackIgnore: true*/ path)
    const stamp = new Date().toISOString().replaceAll(':', '-')
    for (let n = 0; n < 100; n++) {
      try {
        writeFileSync(/*turbopackIgnore: true*/ join(to, `${stamp}${n ? `-${n}` : ''}.md`), prev, { flag: 'wx' })
        break
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || n === 99) throw e
      }
    }
  }
  writeFileSync(/*turbopackIgnore: true*/ path, text)
}

/** Earlier versions, newest first. */
export function readVersions(dir: string, file: string): ScriptVersion[] {
  const from = versionsDir(dir, file)
  if (!existsSync(/*turbopackIgnore: true*/ from)) return []
  return readdirSync(/*turbopackIgnore: true*/ from).filter((f) => f.endsWith('.md')).sort().toReversed()
    .map((f) => ({ replacedAt: f.slice(0, -3).replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'), text: readFileSync(/*turbopackIgnore: true*/ join(from, f), 'utf8') }))
}
