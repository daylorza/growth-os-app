import 'server-only'
import type { Script as StoredScript } from '@growth-os/contracts'
import { scriptRev } from '@growth-os/contracts/dist/src/scriptFile.js'
import { SAMPLE_SCRIPTS } from './sampleScripts'
import { applyChange, NO_SCRIPTS, parseScripts, sortScripts, type ScriptChange, type ScriptsView, type ScriptVersion } from './scripts'
import { localScriptsDir, readFolder, readScript, readVersions, writeScript } from './scriptsFolder'
import { apiBase, apiCall, isSample, privateDir } from './workspace.server'

/** The creator's scripts folder on this machine. A public, empty or deployed dashboard opens one only when it is named outright. */
export const scriptsDir = () => {
  if (isSample()) return ''
  if (process.env.GROWTH_OS_IGNORE_PRIVATE === '1') return apiBase() ? (process.env.GROWTH_OS_SCRIPTS_DIR?.trim() ?? '') : ''
  return localScriptsDir(privateDir())
}

type ServerFile = StoredScript & { file: string; rev: string }
const serverFiles = async () => (await apiCall<StoredScript[]>('/api/scripts')).filter((s): s is ServerFile => !!s.file && !s.gone)

/** Read on every request: from the folder, so a new file needs no import, or from the copy the sync keeps on the endpoint. */
export async function loadScripts(dir = scriptsDir()): Promise<ScriptsView> {
  if (isSample()) return { source: 'sample', scripts: sortScripts(parseScripts('sample.md', SAMPLE_SCRIPTS)), skipped: [] }
  if (!dir && !apiBase()) return NO_SCRIPTS
  try {
    if (dir) return readFolder(dir)
    const scripts = (await serverFiles()).flatMap((f) => parseScripts(f.file, f.body, f.rev).map((s) => ({ ...s, unsynced: f.rev !== f.folderRev })))
    return { source: 'server', scripts: sortScripts(scripts), skipped: [] }
  } catch (e) {
    return dir
      ? { source: 'folder', scripts: [], skipped: [], error: `The scripts folder could not be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).` }
      : { source: 'server', scripts: [], skipped: [], error: 'The scripts could not be loaded from the server. Try again in a minute.' }
  }
}

/** Makes one change in one script file, in the folder or on the endpoint. Returns the reason if it did not. Nothing is published here. */
export async function saveChange(id: string, rev: string, change: ScriptChange, dir = scriptsDir()): Promise<string | null> {
  if (!dir && !apiBase()) return 'There is no scripts folder on this server.'
  // Fetch once: only an id the listing produced is accepted, so no path from the browser is ever opened.
  const files = dir ? null : await serverFiles()
  const scripts = dir
    ? readFolder(dir).scripts
    : sortScripts(files!.flatMap((f) => parseScripts(f.file, f.body, f.rev).map((s) => ({ ...s, unsynced: f.rev !== f.folderRev }))))
  const script = scripts.find((s) => s.id === id)
  if (!script) return 'That script is no longer in the folder.'
  const text = dir ? readScript(dir, script.file) : files!.find((f) => f.file === script.file)?.body
  if (text == null || scriptRev(text) !== rev || script.rev !== rev) return 'The file changed since you opened it. Nothing was saved. Close it, open it again, then repeat this.'
  try {
    const next = applyChange(text, script, change)
    if (next.text === text) return null
    if (dir) writeScript(dir, script.file, next.text, next.keep)
    else await apiCall('/api/scripts/file', { method: 'PUT', body: { file: script.file, text: next.text, base: rev, keep: next.keep } })
    return null
  } catch (e) {
    return (e as Error).message
  }
}

export async function loadVersions(file: string, dir = scriptsDir()): Promise<ScriptVersion[]> {
  if (dir) {
    if (!readFolder(dir).scripts.some((s) => s.file === file)) return []
    return readVersions(dir, file)
  }
  const files = await serverFiles()
  const match = files.find((f) => f.file === file)
  if (!match) return []
  return (match.previous ?? []).map((v) => ({ text: v.body, replacedAt: v.replacedAt })).toReversed()
}
