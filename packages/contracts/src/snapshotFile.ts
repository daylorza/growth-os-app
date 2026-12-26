/**
 * One dated audience snapshot per platform, as a small Markdown file: `threads-snapshot-2026-01-10.md`.
 * The dashboard reads these files from a folder and the API accepts the same text, so both use this parser.
 * Figures stay exactly as the platform displayed them ("9.9K"). Missing is absent (UNKNOWN), never 0, and a line that
 * cannot be read is reported instead of guessed. No runtime imports, so the app can use it without the server bundle.
 */
import type { AudienceSnapshot, Platform, SnapshotPeriod, SnapshotTotals } from './domain'

const FILE = /^(tiktok|threads|x)-snapshot-(\d{4})-(\d{2})(?:-(\d{2}))?\.md$/i
/** Meant as a snapshot, whether or not the name is right. Sync conflict copies are not. */
export const isSnapshotName = (name: string) => /^(tiktok|threads|x)[-_ ]?snapshot.*\.md$/i.test(name) && !name.includes('.sync-conflict-')

export type SnapshotRecord = Pick<AudienceSnapshot, 'platform' | 'date' | 'source' | 'dateLabel' | 'approx' | 'reading' | 'totals' | 'periods'> & { id: string; count?: number }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`
const pad = (n: number | string) => String(n).padStart(2, '0')
const isDate = (s: string) => {
  const t = Date.parse(`${s}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(s)
}

/** The dates in a heading such as "Last 28 days, Nov 28 to Dec 25". A year left out is the latest one that fits before `on`. */
function dateRange(text: string, on: string): { from: string; to: string } | null {
  const same = new RegExp(`${MONTH}\\s+(\\d{1,2})\\s*(?:to|-|\\u2013)\\s*(\\d{1,2})(?:,?\\s+(\\d{4}))?(?!\\d)`, 'i').exec(text)
  const found = same
    ? [2, 3].map((i) => ({ md: `${pad(MONTHS.indexOf(same[1].toLowerCase()) + 1)}-${pad(same[i])}`, year: same[4] }))
    : [...text.matchAll(new RegExp(`(\\d{4})-(\\d{2}-\\d{2})|${MONTH}\\s+(\\d{1,2})(?!\\d)(?:,?\\s+(\\d{4}))?`, 'gi'))].map((m) => (m[1] ? { md: m[2], year: m[1] } : { md: `${pad(MONTHS.indexOf(m[3].toLowerCase()) + 1)}-${pad(m[4])}`, year: m[5] }))
  if (!found.length) return null
  const place = (d: { md: string; year?: string }, limit: string) => {
    const year = Number(limit.slice(0, 4))
    return `${d.year ?? (`${year}-${d.md}` > limit ? year - 1 : year)}-${d.md}`
  }
  const to = place(found[1] ?? found[0], on)
  const from = place(found[0], to)
  return isDate(from) && isDate(to) && from <= to && to <= on ? { from, to } : null
}

type Value = { text: string; approx: boolean; note: string } | 'UNKNOWN' | null
/** One displayed number. Notes in brackets are set aside; anything else with a second number in it is not readable. */
function readValue(raw: string): Value {
  const note = /\(([^)]*)\)/.exec(raw)?.[1]?.trim() ?? ''
  const bare = raw.replace(/\([^)]*\)/g, ' ').replace(/\u2212/g, '-').trim()
  if (!bare || /^(unknown|n\/a|none shown|not (shown|available|visible))\b|^-+$/i.test(bare)) return 'UNKNOWN'
  const m = /^(about\s+|approx\.?\s+|~\s*)?([+-]?\d[\d,]*(?:\.\d+)?\s?[KMB]?)(?![a-z\d%])[\s,.]*([^\d]*)$/i.exec(bare)
  return m && { text: m[2].replace(/\s/g, '').toUpperCase(), approx: !!m[1], note: m[3].trim() || note }
}
const SCALE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 }
const toCount = (text: string) => Math.round(Number(text.replace(/[,KMB]/g, '')) * (SCALE[text.at(-1)!] ?? 1))

const TOTALS: Record<string, keyof SnapshotTotals | 'followers'> = { followers: 'followers', follower: 'followers', 'follower count': 'followers', following: 'following', posts: 'posts', likes: 'likes' }
const FIGURES: Record<string, keyof SnapshotPeriod['values']> = {
  views: 'views', impressions: 'views', 'profile views': 'profileViews', 'profile visits': 'profileViews', likes: 'likes',
  comments: 'comments', replies: 'comments', shares: 'shares', 'net followers': 'netFollowers', 'net new followers': 'netFollowers',
}

export function parseSnapshotFile(name: string, text: string): { records: SnapshotRecord[]; problems: string[] } {
  const file = FILE.exec(name)
  const fail = (problem: string) => ({ records: [], problems: [problem] })
  if (!file) return fail('The name must look like threads-snapshot-2026-01-10.md (tiktok, threads or x).')
  const platform = file[1].toLowerCase() as Platform
  const [, , year, month, day] = file
  const date = `${year}-${month}-${day ?? '01'}`
  if (!isDate(date)) return fail(`${year}-${month}${day ? `-${day}` : ''} is not a date.`)
  // With only a month in the name, periods can end on any day of it.
  const on = day ? date : new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10)

  const problems: string[] = []
  const totals: SnapshotTotals = {}
  const periods: SnapshotPeriod[] = []
  const counts: { count: number; approx: boolean; note: string }[] = []
  let source = ''
  let followersLine = false
  let section: 'totals' | 'skip' | SnapshotPeriod = 'totals'

  for (const line of text.replace(/\*\*|`/g, '').split(/\r?\n/)) {
    const heading = /^#{2,}\s+(.+)$/.exec(line)?.[1].trim()
    if (heading) {
      section = 'skip'
      if (/\b(top|posts?)\b/i.test(heading) || !/\b\d+[ -](days?|hours?)\b|^last\b|^\d{4}-\d{2}-\d{2}/i.test(heading)) {
        if (/^(totals?|account|profile|now|current)\b/i.test(heading)) section = 'totals'
        continue
      }
      const range = dateRange(heading, on)
      if (range) periods.push((section = { label: heading.split(/[,(:]/)[0].trim(), ...range, values: {} }))
      else problems.push(`"${heading}" has no usable date range, so its figures are left out.`)
      continue
    }
    const m = /^\s*(?:[-*]\s+)?([A-Za-z][^:]*):\s*(.*)$/.exec(line)
    if (!m) continue
    if (/^source$/i.test(m[1].trim())) {
      source ||= m[2].split(/[,;(]|\.\s|\.$/)[0].trim().slice(0, 120)
      continue
    }
    if (section === 'skip') continue
    const label = m[1].replace(/\s*[,(].*$/, '').trim().toLowerCase().replace(/^(total|video)\s+/, '')
    const labelNote = /[,(]\s*([^)]*)\)?\s*$/.exec(m[1])?.[1].trim() ?? ''
    // X calls a share a repost. Threads counts both, so there a repost is not a share.
    const figure = FIGURES[label] ?? (platform === 'x' && label === 'reposts' ? 'shares' : undefined)
    const total = TOTALS[label]
    if (section === 'totals' ? !total : !figure) {
      if (section === 'totals' && figure) problems.push(`"${m[1].trim()}" needs a dated section, such as "## Last 7 days, Jan 3 to Jan 9".`)
      continue
    }
    if (section === 'totals' && total === 'followers') followersLine = true
    // Two readings on one line: "200 (profile) / 205 (insights)".
    for (const part of section === 'totals' && total === 'followers' ? m[2].split(' / ') : [m[2]]) {
      const v = readValue(part)
      if (v === 'UNKNOWN') continue
      if (!v || (/^[+-]/.test(v.text) && figure !== 'netFollowers')) problems.push(`"${line.trim().slice(0, 120)}" is not one number, so it is UNKNOWN.`)
      else if (section !== 'totals') section.values[figure!] ??= `${v.approx ? 'about ' : ''}${v.text}`
      else if (total === 'followers') counts.push({ count: toCount(v.text), approx: v.approx || /[KMB]$/.test(v.text), note: labelNote || v.note })
      else totals[total as keyof SnapshotTotals] ??= `${v.approx ? 'about ' : ''}${v.text}`
    }
  }
  if (!source) problems.push('There is no "Source:" line.')
  if (!followersLine) problems.push('There is no "Followers:" line. Write "Followers: UNKNOWN" when it could not be read.')

  const readings = counts.filter((c, i) => counts.findIndex((o) => o.count === c.count) === i)
  const base = { platform, date, source: source || 'source not recorded', ...(day ? {} : { dateLabel: `${LONG_MONTHS[Number(month) - 1]} ${year}` }) }
  const id = `S-FILE-${platform}-${year}-${month}${day ? `-${day}` : ''}`
  const records: SnapshotRecord[] = (readings.length ? readings : [undefined]).map((r, i) => ({
    id: i ? `${id}-${i + 1}` : id,
    ...base,
    ...(r && { count: r.count, ...(r.approx ? { approx: true } : {}), ...(readings.length > 1 ? { reading: r.note || `reading ${i + 1}` } : {}) }),
    ...(i ? {} : { totals, periods }),
  }))
  return { records, problems }
}
