import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isScriptFile, parseScripts, sortScripts, type ScriptsView } from './scripts.ts'

const MAX_BYTES = 300_000
export const revOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const isMarkdown = (f: string) => /\.md$/i.test(f) && !f.startsWith('.') && !f.includes('.sync-conflict-')

/** Markdown files at the top of the folder and one level down. */
function files(dir: string): string[] {
  return readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isFile()) return isMarkdown(e.name) ? [e.name] : []
    if (!e.isDirectory() || e.name.startsWith('.')) return []
    return readdirSync(/*turbopackIgnore: true*/ join(dir, e.name), { withFileTypes: true }).filter((f) => f.isFile() && isMarkdown(f.name)).map((f) => `${e.name}/${f.name}`)
  })
}

export function readFolder(dir: string): ScriptsView {
  const view: ScriptsView = { source: 'folder', scripts: [], skipped: [] }
  for (const file of files(dir)) {
    const path = join(dir, file)
    if (statSync(/*turbopackIgnore: true*/ path).size > MAX_BYTES) {
      view.skipped.push(file)
      continue
    }
    const text = readFileSync(/*turbopackIgnore: true*/ path, 'utf8')
    if (isScriptFile(file, text)) view.scripts.push(...parseScripts(file, text, revOf(text)))
    else if (!file.includes('/')) view.skipped.push(file)
  }
  return { ...view, scripts: sortScripts(view.scripts) }
}
