import 'server-only'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_SCRIPTS } from './sampleScripts'
import { NO_SCRIPTS, parseScripts, sortScripts, withStatus, type ScriptsView, type ScriptStatus } from './scripts'
import { readFolder, revOf } from './scriptsFolder'
import { apiBase, isSample } from './workspace.server'

/** The creator's scripts folder on this machine. A public or empty preview never opens it. */
export const scriptsDir = () => (isSample() || (!apiBase() && process.env.GROWTH_OS_IGNORE_PRIVATE === '1') ? '' : (process.env.GROWTH_OS_SCRIPTS_DIR?.trim() ?? ''))

/** Reads the folder on every request, so a new file shows up without an import. */
export function loadScripts(dir = scriptsDir()): ScriptsView {
  if (isSample()) return { source: 'sample', scripts: sortScripts(parseScripts('sample.md', SAMPLE_SCRIPTS)), skipped: [] }
  if (!dir) return apiBase() ? { ...NO_SCRIPTS, source: 'content' } : NO_SCRIPTS
  try {
    return readFolder(dir)
  } catch (e) {
    return { source: 'folder', scripts: [], skipped: [], error: `The scripts folder could not be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).` }
  }
}

/** Writes one status line into one script file. Returns the error, if any. Nothing is approved for publishing here. */
export function saveStatus(id: string, rev: string, status: ScriptStatus, dir = scriptsDir()): string | null {
  if (!dir) return 'There is no scripts folder on this server.'
  // Only an id the folder listing produced is accepted, so no path from the browser is ever opened.
  const script = loadScripts(dir).scripts.find((s) => s.id === id)
  if (!script) return 'That script is no longer in the folder.'
  const path = join(dir, script.file)
  const text = readFileSync(/*turbopackIgnore: true*/ path, 'utf8')
  if (revOf(text) !== rev) return 'The file changed since you opened it. Read it again, then approve.'
  writeFileSync(/*turbopackIgnore: true*/ path, withStatus(text, Number(id.slice(id.lastIndexOf('#') + 1)), status))
  return null
}
