import { PILLARS } from './labels'
import type { ContentItem, FollowerSnapshot, Pillar, Platform } from './types'

export const netFollowers = (start: number, end: number) => end - start

export const growthPct = (start: number, end: number): number | null =>
  start > 0 ? ((end - start) / start) * 100 : null

export const per1k = (count: number | undefined, views: number | undefined): number | null =>
  count == null || !views ? null : (count / views) * 1000

export const profileToFollow = (
  follows: number | undefined,
  visits: number | undefined,
  sameCohort: boolean | undefined,
): number | null => (sameCohort && follows != null && visits ? (follows / visits) * 100 : null)

export const fmt = (v: number | null | undefined, digits = 1) =>
  v == null || Number.isNaN(v) ? 'UNKNOWN' : v.toLocaleString('en-US', { maximumFractionDigits: digits })

/** Snapshots that read a follower count, oldest first. */
export function sortedSnapshots(snaps: FollowerSnapshot[], platform: Platform) {
  return snaps.filter((s): s is FollowerSnapshot & { count: number } => s.platform === platform && s.count != null).sort((a, b) => a.date.localeCompare(b.date))
}

export function latestSnapshot(snaps: FollowerSnapshot[], platform: Platform) {
  return sortedSnapshots(snaps, platform).at(-1)
}

/**
 * Counts that can be compared over time. "About" counts, vague dates and days with two different readings are left out:
 * the gap between two readings is not growth.
 */
export function comparableSnapshots(snaps: FollowerSnapshot[], platform: Platform) {
  const all = sortedSnapshots(snaps, platform)
  return all.filter((s) => !s.approx && !s.dateLabel && !all.some((o) => o.date === s.date && o.count !== s.count))
}

export function periodChange(snaps: FollowerSnapshot[], platform: Platform, from: string, to: string) {
  const inRange = comparableSnapshots(snaps, platform).filter((s) => s.date >= from && s.date <= to)
  const start = inRange[0]
  const end = inRange.at(-1)
  if (!start || !end || start.date === end.date) return null
  return {
    start,
    end,
    net: netFollowers(start.count, end.count),
    pct: growthPct(start.count, end.count),
    verified: inRange.every((s) => s.verified),
  }
}

export function pillarMix(items: ContentItem[]) {
  const counted = items.filter((i) => i.status !== 'failed')
  const total = counted.length
  return (Object.keys(PILLARS) as Pillar[]).map((p) => {
    const n = counted.filter((i) => i.pillar === p).length
    return { pillar: p, count: n, actual: total ? (n / total) * 100 : 0, target: PILLARS[p].target }
  })
}

export function milestoneProgress(current: number | undefined, goal: number) {
  if (current == null || goal <= 0) return null
  return { pct: Math.min(100, (current / goal) * 100), remaining: Math.max(0, goal - current) }
}
