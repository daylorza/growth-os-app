import { daysBetween, longDate } from './dates'
import { sortedSnapshots } from './metrics'
import type { FollowerSnapshot, Platform } from './types'

/** Older than this and a number is flagged. */
export const STALE_AFTER_DAYS = 14
export const isStale = (date: string, today: string) => daysBetween(date, today) > STALE_AFTER_DAYS

export interface Headline {
  /** null: UNKNOWN. */
  value: string | null
  /** Where the number comes from and its date. Always shown with it. */
  note: string
  stale: boolean
}

export const snapshotDate = (s: FollowerSnapshot) => s.dateLabel ?? longDate(s.date)

/** One platform's latest follower count. Two counts read on the same day are both shown, never averaged or picked. */
export function headline(snaps: FollowerSnapshot[], platform: Platform, today: string): Headline {
  const all = sortedSnapshots(snaps, platform)
  const known = all.at(-1)
  const newest = snaps.filter((s) => s.platform === platform).sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  if (!newest) return { value: null, note: 'No snapshot yet', stale: false }
  // The newest snapshot could not read the count: say so, and offer the last one that could as history.
  if (!known || known.date < newest.date)
    return { value: null, note: `${snapshotDate(newest)} · ${newest.source}${known ? `. Last known ${known.count.toLocaleString('en-US')}, ${snapshotDate(known)}` : ''}`, stale: isStale(newest.date, today) }
  const latest = known
  const same = all.filter((s) => s.date === latest.date).filter((s, i, xs) => xs.findIndex((o) => o.count === s.count) === i)
  const n = (s: (typeof all)[number]) => `${s.approx ? 'about ' : ''}${s.count.toLocaleString('en-US')}`
  return {
    value: same.map(n).join(' / '),
    note: `${snapshotDate(latest)} · ${same.length > 1 ? `${same.every((s) => s.reading) ? `${latest.source}, ` : ''}${same.map((s) => `${n(s)} ${s.reading ?? s.source}`).join(', ')}` : latest.source}`,
    stale: isStale(latest.date, today),
  }
}

/** The snapshot whose totals and dated figures are shown: the newest snapshot file, else the newest reading. */
export function figuresFor(snaps: FollowerSnapshot[], platform: Platform): FollowerSnapshot | undefined {
  const all = snaps.filter((s) => s.platform === platform).sort((a, b) => a.date.localeCompare(b.date))
  return all.findLast((s) => s.periods) ?? all.at(-1)
}

export interface ChartPoint {
  /** Whole days since 1970, so the space between two points is the time between them. */
  day: number
  date: string
  count: number
  approx: boolean
  source: string
}
export interface FollowerLine {
  /** Which count this is, when a platform shows two for one day. Each gets its own line. */
  reading: string
  /** Oldest first. A null is a gap: at least one day in between has no snapshot. */
  points: (ChartPoint | null)[]
}

export const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000

/**
 * One platform's follower counts as chart lines. Only days with a snapshot become points, and only neighbouring days are
 * joined. A count known only by its month has no day to stand on, so it is listed in `undated` instead of drawn.
 */
export function followerLines(snaps: FollowerSnapshot[], platform: Platform, from = ''): { lines: FollowerLine[]; days: number; undated: FollowerSnapshot[] } {
  const all = sortedSnapshots(snaps, platform).filter((s) => s.date >= from)
  const dated = all.filter((s) => !s.dateLabel && Number.isFinite(dayNumber(s.date)))
  const lines = [...new Set(dated.map((s) => s.reading ?? ''))].map((reading) => {
    const own = dated.filter((s) => (s.reading ?? '') === reading).filter((s, i, xs) => xs.findIndex((o) => o.date === s.date && o.count === s.count) === i)
    // Two sources disagree about one day: both are shown, and the line does not pick one.
    const disputed = (date: string) => own.filter((s) => s.date === date).length > 1
    return {
      reading,
      points: own.flatMap((s, i): (ChartPoint | null)[] => {
        const point = { day: dayNumber(s.date), date: s.date, count: s.count, approx: !!s.approx, source: s.source }
        const before = own[i - 1]
        return before && (point.day - dayNumber(before.date) !== 1 || disputed(s.date) || disputed(before.date)) ? [null, point] : [point]
      }),
    }
  })
  return { lines, days: new Set(dated.map((s) => s.date)).size, undated: all.filter((s) => s.dateLabel) }
}
