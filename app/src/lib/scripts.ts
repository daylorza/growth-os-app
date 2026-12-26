/** Scripts are Markdown files the creator owns. This reads them, and makes the changes she asks for in the file's own text. */
export const SCRIPT_STATUSES = ['idea', 'outline ready', 'approved', 'redo', 'filmed', 'posted', 'rejected'] as const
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
  /** What a redo should change, in her words. */
  note: string
  /** The status before it was rejected, so putting it back restores it. */
  was: ScriptStatus | null
  body: string
  /** The script's own Markdown, as the editor shows it. */
  source: string
  caption: CopyText | null
  firstComment: CopyText | null
  order: number
  /** Changes with the file, so an approval never lands on a version nobody read. */
  rev: string
  /** Changed in the deployed dashboard; the next sync writes it to the folder. */
  unsynced?: boolean
}

/** One thing the creator does to a script. None of them posts, schedules or sends anything. */
export type ScriptChange = { kind: 'status'; status: Exclude<ScriptStatus, 'redo'> } | { kind: 'redo'; note: string } | { kind: 'restore' } | { kind: 'edit'; text: string }
export interface ScriptVersion {
  text: string
  replacedAt: string
}

export interface ScriptsView {
  /** folder: read from disk. server: the copy the sync keeps on the endpoint. */
  source: 'folder' | 'server' | 'sample' | 'none'
  scripts: Script[]
  /** Markdown files in the folder that do not look like scripts. Listed, so nothing goes missing silently. */
  skipped: string[]
  error?: string
}
export const NO_SCRIPTS: ScriptsView = { source: 'none', scripts: [], skipped: [] }

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const NUMBERED = /^##\s+\d+[.)]\s+\S/
const STATUS_LINE = /^\s*(?:[-*]\s+)?status:\s*(.+)$/i
/** `Was:` and `Redo:` belong to the status line directly above them. Anywhere else they are the script's own words. */
const MARK_LINE = /^(was|redo):\s*(.*)$/i
const NOTE_MAX = 1000
const plain = (line: string) => line.replace(/\*\*/g, '')
const tidy = (title: string) => title.replace(/^#+\s*/, '').replace(/^\d+[.)]\s+/, '').replace(/^script:\s*/i, '').replace(/\s+[—–]\s+/g, ', ').replace(/[*`]/g, '').trim()

const toStatus = (v: string | undefined) => SCRIPT_STATUSES.find((s) => s === v?.trim().toLowerCase().replace(/^["']|["']$/g, '').replace(/[-_]/g, ' '))

function unquote(v: string) {
  if (v.startsWith('"')) try { return String(JSON.parse(v)) } catch { /* not JSON: take the quotes off below */ }
  return v.replace(/^(["'])(.*)\1$/, '$2')
}

function frontMatter(text: string) {
  const found = FRONT.exec(text)
  const meta: Record<string, string> = {}
  for (const line of found?.[1].split(/\r?\n/) ?? []) {
    const kv = /^([a-z]+):\s*(.*)$/i.exec(line)
    if (kv) meta[kv[1].toLowerCase()] = unquote(kv[2].trim())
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

/** The first line after a status line and the marks under it. */
function endOfMarks(lines: string[], statusAt: number) {
  let end = statusAt + 1
  while (end < lines.length && MARK_LINE.test(lines[end])) end++
  return end
}

function toScript(file: string, n: number, heading: string, lines: string[], meta: Record<string, string>, series: string, rev: string, source: string): Script {
  const statusAt = lines.findIndex((l) => STATUS_LINE.test(plain(l)))
  const inline = toStatus(STATUS_LINE.exec(plain(lines[statusAt] ?? ''))?.[1])
  const marksEnd = inline ? endOfMarks(lines, statusAt) : statusAt
  const marks: Record<string, string> = { ...Object.fromEntries(inline ? lines.slice(statusAt + 1, marksEnd).map((l) => MARK_LINE.exec(l)!).map((m) => [m[1].toLowerCase(), m[2].trim()]) : []), ...meta }
  const written = toStatus(meta.status) ?? inline
  const body = (inline ? [...lines.slice(0, statusAt), ...lines.slice(marksEnd)] : lines).join('\n').trim()
  const outlined = /^\s*(?:#{2,6}\s+|[-*]\s+)?(beats|step 1|problem|outline)\b/im.test(plain(body))
  const unsettled = /^\s*(?:[-*]\s+)?confirm first\b/im.test(plain(body))
  return {
    id: `${file}#${n}`,
    file,
    title: tidy(meta.title || heading) || file,
    series: tidy(meta.series || series),
    status: written ?? (outlined && !unsettled ? 'outline ready' : 'idea'),
    note: marks.redo ?? '',
    was: toStatus(marks.was) ?? null,
    body,
    source,
    caption: copyText(lines, 'caption'),
    firstComment: copyText(lines, 'first comment'),
    order: Number(meta.order) || 100 + n,
    rev,
  }
}

const starts = (lines: string[]) => lines.flatMap((l, i) => (NUMBERED.test(l) ? [i] : []))
/** Two or more `## 1. Title` headings make the file a slate: each is its own script. */
const isSlate = (at: number[]) => at.length > 1
/** Where a slate's script starting at `from` ends. */
const sectionEnd = (lines: string[], from: number) => {
  const next = lines.findIndex((l, i) => i > from && /^#{1,2}\s/.test(l))
  return next < 0 ? lines.length : next
}

export function parseScripts(file: string, text: string, rev = ''): Script[] {
  const { meta, rest } = frontMatter(text)
  const lines = rest.split(/\r?\n/)
  const top = lines.findIndex((l) => /^#\s+\S/.test(l))
  const heading = lines[top] ?? ''
  const at = starts(lines)
  if (!isSlate(at)) return [toScript(file, 0, heading, top < 0 ? lines : [...lines.slice(0, top), ...lines.slice(top + 1)], meta, '', rev, lines.join('\n').trim())]
  return at.map((from, n) => {
    const own = lines.slice(from, sectionEnd(lines, from))
    return toScript(file, n, lines[from], own.slice(1), {}, meta.series || heading, rev, own.join('\n').trim())
  })
}

export interface Marks {
  status: ScriptStatus
  was?: ScriptStatus | null
  note?: string
}

/** The same file with one script's status line, and the marks under it, changed. Every other character stays as it was. */
export function withMarks(text: string, n: number, { status, was, note }: Marks): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT.exec(text)
  const head = front?.[0] ?? ''
  const lines = text.slice(head.length).split(eol)
  const at = starts(lines)
  if (!isSlate(at)) {
    // Front matter is YAML, where a free-text note needs quotes.
    const marks = [`status: ${status}`, ...(was ? [`was: ${was}`] : []), ...(note ? [`redo: ${JSON.stringify(note)}`] : [])]
    if (!front) return ['---', ...marks, '---', '', text].join(eol)
    const inner = front[1].split(/\r?\n/).filter((l) => !MARK_LINE.test(l))
    const line = inner.findIndex((l) => /^status:/i.test(l))
    inner.splice(Math.max(line, 0), line < 0 ? 0 : 1, ...marks)
    return ['---', ...inner, '---', text.slice(head.length)].join(eol)
  }
  const from = at[n]
  if (from == null) throw new Error('That script is no longer in the file.')
  const marks = [`Status: ${status}`, ...(was ? [`Was: ${was}`] : []), ...(note ? [`Redo: ${note}`] : [])]
  const end = sectionEnd(lines, from)
  const line = lines.findIndex((l, i) => i > from && i < end && !!toStatus(STATUS_LINE.exec(plain(l))?.[1]))
  if (line > 0) lines.splice(line, endOfMarks(lines, line) - line, ...marks)
  else lines.splice(from + 1, 0, '', ...marks)
  return head + lines.join(eol)
}

/** The same file with one script's own Markdown replaced. Throws when the edit would change any other script in the file. */
export function withSource(file: string, text: string, n: number, source: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const wanted = source.replace(/\r\n?/g, '\n').trim()
  if (!wanted) throw new Error('The script is empty. Reject it instead if you do not want it.')
  const head = FRONT.exec(text)?.[0] ?? ''
  const lines = text.slice(head.length).split(eol)
  const at = starts(lines)
  const [from, end] = isSlate(at) ? [at[n], sectionEnd(lines, at[n])] : [0, lines.length]
  if (from == null) throw new Error('That script is no longer in the file.')
  const own = lines.slice(from, end).join(eol)
  const lead = /^\s*/.exec(own)![0]
  const trail = own.trim() ? /\s*$/.exec(own)![0] : ''
  const next = head + [...lines.slice(0, from), lead + wanted.replaceAll('\n', eol) + trail, ...lines.slice(end)].join(eol)
  const others = (t: string) => JSON.stringify(parseScripts(file, t).filter((_, i) => i !== n).map((s) => s.source))
  if (parseScripts(file, next)[n]?.source !== wanted || others(next) !== others(text))
    throw new Error(isSlate(at) ? 'Keep the numbered heading on the first line, and use ### or lower for headings under it.' : 'This edit would split the file into several scripts. Use one numbered ## heading at most.')
  if (!isScriptFile(file, next)) throw new Error('Without a hook line this no longer reads as a script, and it would leave the list. Keep the hook.')
  return next
}

/** The file after one change, and whether the replaced text is worth keeping as an earlier version. Throws with a reason she can act on. */
export function applyChange(text: string, s: Script, change: ScriptChange): { text: string; keep: boolean } {
  const n = Number(s.id.slice(s.id.lastIndexOf('#') + 1))
  if (change.kind === 'edit') return { text: withSource(s.file, text, n, change.text), keep: true }
  if (change.kind === 'redo') {
    const note = change.note.replace(/\s+/g, ' ').trim()
    if (!note) throw new Error('Say what to change first.')
    if (note.length > NOTE_MAX) throw new Error(`Keep the note under ${NOTE_MAX} characters.`)
    return { text: withMarks(text, n, { status: 'redo', note }), keep: true }
  }
  const status = change.kind === 'restore' ? (s.was ?? 'outline ready') : change.status
  if (status === 'rejected') return { text: s.status === 'rejected' ? text : withMarks(text, n, { status, was: s.status, note: s.note }), keep: false }
  return { text: withMarks(text, n, { status, note: status === 'redo' ? s.note : '' }), keep: false }
}

/** False when only status lines differ: nothing she wrote was replaced. */
export const wordsDiffer = (file: string, a: string, b: string) => {
  const words = (t: string) => JSON.stringify(parseScripts(file, t).map((s) => [s.title, s.series, s.body]))
  return words(a) !== words(b)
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

const RANK: ScriptStatus[] = ['approved', 'redo', 'outline ready', 'idea', 'filmed', 'posted', 'rejected']
export const sortScripts = (xs: Script[]) => [...xs].sort((a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status) || a.order - b.order || a.id.localeCompare(b.id))
