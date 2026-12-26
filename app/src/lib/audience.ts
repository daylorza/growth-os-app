import { daysBetween, longDate } from './dates'
import { sortedSnapshots } from './metrics'
import type { FollowerSnapshot, Platform } from './types'

export const STALE_AFTER_DAYS = 7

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
  const latest = all.at(-1)
  if (!latest) return { value: null, note: 'No snapshot yet', stale: false }
  const same = all.filter((s) => s.date === latest.date).filter((s, i, xs) => xs.findIndex((o) => o.count === s.count) === i)
  const n = (s: FollowerSnapshot) => `${s.approx ? 'about ' : ''}${s.count.toLocaleString('en-US')}`
  return {
    value: same.map(n).join(' / '),
    note: `${snapshotDate(latest)} · ${same.length > 1 ? same.map((s) => `${n(s)} ${s.reading ?? s.source}`).join(', ') : latest.source}`,
    stale: daysBetween(latest.date, today) > STALE_AFTER_DAYS,
  }
}
