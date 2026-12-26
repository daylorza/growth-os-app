import type { Point } from '../components/Light'
import { addDays, shortDate } from './dates'
import { latestSnapshot, milestoneProgress, periodChange, sortedSnapshots } from './metrics'
import { viewWindow, type TikTokSnapshot } from './tiktok'
import type { FollowerSnapshot, Platform } from './types'

const DAYS = 84

export interface Velocity {
  followers: number | null
  followersNote: string
  views28d: number | null
  engagementRate: number | null
  net: number | null
  /** The last day the 28-day views and the 28-day follower change cover. null when unknown. */
  viewsTo: string | null
  netTo: string | null
  growth: number | null
  wave: Point[]
  waveLabel: string
  progress: { pct: number; remaining: number } | null
}

/** One platform's numbers for the Overview instrument. Anything not observed is null and shown as UNKNOWN. */
export function velocity(platform: Platform, snaps: FollowerSnapshot[], tk: TikTokSnapshot, today: string, goal: number): Velocity {
  const latest = latestSnapshot(snaps, platform)
  // Both windows end where the data ends, and say so: an old export must not read as this month.
  const change = latest ? periodChange(snaps, platform, addDays(latest.date, -28), latest.date) : null
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1))
  const window28 = platform === 'tiktok' ? viewWindow(tk.daily, 28) : null
  const w28 = window28?.coveredDays ? window28 : null
  const views = new Map(platform === 'tiktok' ? tk.daily.map((d) => [d.date, d.views] as const) : [])
  const counts = new Map(sortedSnapshots(snaps, platform).map((s) => [s.date, s.count] as const))
  const useViews = [...views.values()].some((v) => v != null)
  const series = days.map((d) => ({ label: shortDate(d), value: (useViews ? views.get(d) : counts.get(d)) ?? null }))
  const first = series.findIndex((p) => p.value != null)
  return {
    followers: latest?.count ?? null,
    followersNote: latest ? `${shortDate(latest.date)}, ${latest.verified ? 'verified' : 'unverified'}` : 'No snapshot yet',
    views28d: w28?.views ?? latest?.views28d ?? null,
    engagementRate: w28?.engagement ?? latest?.engagementRate ?? null,
    net: change?.net ?? null,
    viewsTo: w28 ? shortDate(w28.to) : latest?.views28d != null ? shortDate(latest.date) : null,
    netTo: change ? shortDate(change.end.date) : null,
    growth: change?.pct ?? null,
    // Followers barely move against their total, so the lines show the distance above the period's low.
    wave: first < 0 ? series : lift(series.slice(first), useViews),
    waveLabel: useViews ? 'Views per day, square-root scale' : 'Followers above the lowest day, square-root scale',
    progress: platform === 'tiktok' ? milestoneProgress(latest?.count, goal) : null,
  }
}

const lift = (points: Point[], absolute: boolean): Point[] => {
  if (absolute) return points
  const low = Math.min(...points.flatMap((p) => (p.value == null ? [] : [p.value])))
  return points.map((p) => ({ ...p, value: p.value == null ? null : p.value - low }))
}
