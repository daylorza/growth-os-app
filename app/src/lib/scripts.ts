import type { ContentItem } from './types'

/** Scripts are Markdown files the creator owns. This reads them and changes one status line, nothing else. */
export const SCRIPT_STATUSES = ['idea', 'outline ready', 'approved', 'filmed', 'posted'] as const
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number]

export interface CopyText {
  text: string
  /** false: the file has a note about this ("audit link"), not the words to paste. */
  final: boolean
}

export interface Script {
  /** `folder/file.md#0`: the file, and which script in it. */
  id: string
  file: string
  title: string
  series: string
  status: ScriptStatus
  body: string
  caption: CopyText | null
  firstComment: CopyText | null
  order: number
  /** Changes with the file, so an approval never lands on a version nobody read. */
  rev: string
}

export interface ScriptsView {
  source: 'folder' | 'content' | 'sample' | 'none'
  scripts: Script[]
  /** Markdown files in the folder that do not look like scripts. Listed, so nothing goes missing silently. */
  skipped: string[]
  error?: string
}
export const NO_SCRIPTS: ScriptsView = { source: 'none', scripts: [], skipped: [] }

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const NUMBERED = /^##\s+\d+[.)]\s+\S/
const STATUS_LINE = /^\s*(?:[-*]\s+)?status:\s*(.+)$/i
const plain = (line: string) => line.replace(/\*\*/g, '')
const tidy = (title: string) => title.replace(/^#+\s*/, '').replace(/^\d+[.)]\s+/, '').replace(/^script:\s*/i, '').replace(/\s+[—–]\s+/g, ', ').replace(/[*`]/g, '').trim()

const toStatus = (v: string | undefined) => SCRIPT_STATUSES.find((s) => s === v?.trim().toLowerCase().replace(/^["']|["']$/g, '').replace(/[-_]/g, ' '))

function frontMatter(text: string) {
  const found = FRONT.exec(text)
  const meta: Record<string, string> = {}
  for (const line of found?.[1].split(/\r?\n/) ?? []) {
    const kv = /^([a-z]+):\s*(.*)$/i.exec(line)
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  return { meta, rest: found ? text.slice(found[0].length) : text }
}

/** The words under a `## Caption` heading, or after a `- Caption:` bullet. */
function copyText(lines: string[], label: string): CopyText | null {
  const heading = lines.findIndex((l) => new RegExp(`^#{2,6}\\s+${label}\\b`, 'i').test(plain(l)))
  if (heading >= 0) {
    const end = lines.findIndex((l, i) => i > heading && /^#{1,6}\s/.test(l))
    const text = lines.slice(heading + 1, end < 0 ? undefined : end).join('\n').trim()
    return text ? { text, final: true } : null
  }
  const bullet = lines.map((l) => new RegExp(`^\\s*(?:[-*]\\s+)?${label}:\\s*(.+)$`, 'i').exec(plain(l))?.[1]).find(Boolean)
  if (!bullet) return null
  const quoted = /^["“](.*)["”]$/.exec(bullet.trim())
  return { text: quoted?.[1] ?? bullet.trim(), final: !!quoted }
}

function toScript(file: string, n: number, heading: string, lines: string[], meta: Record<string, string>, series: string, rev: string): Script {
  const statusAt = lines.findIndex((l) => STATUS_LINE.test(plain(l)))
  const written = toStatus(meta.status) ?? toStatus(STATUS_LINE.exec(plain(lines[statusAt] ?? ''))?.[1])
  const body = lines.filter((_, i) => i !== statusAt || !toStatus(STATUS_LINE.exec(plain(lines[i]))?.[1])).join('\n').trim()
  const outlined = /^\s*(?:#{2,6}\s+|[-*]\s+)?(beats|step 1|problem|outline)\b/im.test(plain(body))
  const unsettled = /^\s*(?:[-*]\s+)?confirm first\b/im.test(plain(body))
  return {
    id: `${file}#${n}`,
    file,
    title: tidy(meta.title || heading) || file,
    series: tidy(meta.series || series),
    status: written ?? (outlined && !unsettled ? 'outline ready' : 'idea'),
    body,
    caption: copyText(lines, 'caption'),
    firstComment: copyText(lines, 'first comment'),
    order: Number(meta.order) || 100 + n,
    rev,
  }
}

const starts = (lines: string[]) => lines.flatMap((l, i) => (NUMBERED.test(l) ? [i] : []))
/** Two or more `## 1. Title` headings make the file a slate: each is its own script. */
const isSlate = (at: number[]) => at.length > 1

export function parseScripts(file: string, text: string, rev = ''): Script[] {
  const { meta, rest } = frontMatter(text)
  const lines = rest.split(/\r?\n/)
  const top = lines.findIndex((l) => /^#\s+\S/.test(l))
  const heading = lines[top] ?? ''
  const at = starts(lines)
  if (!isSlate(at)) return [toScript(file, 0, heading, top < 0 ? lines : [...lines.slice(0, top), ...lines.slice(top + 1)], meta, '', rev)]
  return at.map((from, n) => {
    const end = lines.findIndex((l, i) => i > from && /^#{1,2}\s/.test(l))
    return toScript(file, n, lines[from], lines.slice(from + 1, end < 0 ? undefined : end), {}, meta.series || heading, rev)
  })
}

/** The same file with one script's status line changed. Every other character stays as it was. */
export function withStatus(text: string, n: number, status: ScriptStatus): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT.exec(text)
  const head = front?.[0] ?? ''
  const lines = text.slice(head.length).split(eol)
  const at = starts(lines)
  if (!isSlate(at)) {
    if (!front) return `---${eol}status: ${status}${eol}---${eol}${eol}${text}`
    const inner = /^status:.*$/im.test(front[1]) ? front[1].replace(/^status:[^\r\n]*/im, `status: ${status}`) : `status: ${status}${eol}${front[1]}`
    return `---${eol}${inner}${eol}---${eol}${text.slice(head.length)}`
  }
  const from = at[n]
  if (from == null) throw new Error('That script is no longer in the file.')
  const next = lines.findIndex((l, i) => i > from && /^#{1,2}\s/.test(l))
  const end = next < 0 ? lines.length : next
  const line = lines.findIndex((l, i) => i > from && i < end && !!toStatus(STATUS_LINE.exec(plain(l))?.[1]))
  if (line > 0) lines[line] = `Status: ${status}`
  else lines.splice(from + 1, 0, '', `Status: ${status}`)
  return head + lines.join(eol)
}

/** Which Markdown files in the folder are scripts. */
export function isScriptFile(file: string, text: string): boolean {
  const { meta, rest } = frontMatter(text)
  if (toStatus(meta.status)) return true
  const parts = file.split('/')
  // Other subfolders hold drafts, reports and retired scripts: a file there opts in with a status line.
  if (parts.length > 1 && !/-series$/i.test(parts[0])) return false
  return /script|outline|idea/i.test(parts.at(-1)!) || /^\s*(?:#{2,6}\s+|[-*]\s+)hook\b/im.test(plain(rest))
}

const RANK: ScriptStatus[] = ['approved', 'outline ready', 'idea', 'filmed', 'posted']
export const sortScripts = (xs: Script[]) => [...xs].sort((a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status) || a.order - b.order || a.id.localeCompare(b.id))

/** Without a folder on the server, a script is a content item with a script body. */
export function fromContent(items: ContentItem[]): Script[] {
  return items
    .filter((c) => c.talkingPoints.trim() && c.status !== 'killed' && c.status !== 'failed')
    .map((c) => {
      const s = parseScripts(c.id, `# ${c.title || 'Untitled'}\n${c.talkingPoints}`)[0]
      const status: ScriptStatus = c.status === 'published' ? 'posted' : c.approval === 'approved' ? 'approved' : 'outline ready'
      return { ...s, title: c.title || 'Untitled', series: c.format, status, caption: s.caption ?? (c.caption.trim() ? { text: c.caption, final: true } : null) }
    })
}
