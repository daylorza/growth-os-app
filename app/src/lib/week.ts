import { addDays, toISODate } from './dates'
import type { AppState, ContentItem, Platform, PublishTarget } from './types'

export interface Slot {
  key: string
  item: ContentItem
  platform: Platform
  date: string
  hour: number | null
  time: string
  state: string
  tone: 'wait' | 'draft' | 'queued' | 'live' | 'failed'
}

/** What a scheduled card says: who has it now. */
export function slotState(c: ContentItem, t: PublishTarget | null, p: AppState['profile']): Pick<Slot, 'state' | 'tone'> {
  if (t?.status === 'failed') return { state: 'Failed in Buffer', tone: 'failed' }
  if (t?.status === 'sent' || c.status === 'published') return { state: 'Live', tone: 'live' }
  if (t?.status === 'scheduled') return { state: 'Buffer queued', tone: 'queued' }
  if (t?.status === 'approved') return { state: 'Approved, going to Buffer', tone: 'queued' }
  if (t?.status === 'cancelled') return { state: 'Cancelled', tone: 'draft' }
  if (c.status === 'needs_review' || c.approval === 'approved') return { state: `Ready for ${p.creatorName}`, tone: 'wait' }
  return { state: c.owner === 'creator' ? 'Draft' : `Drafted by ${p.agents[c.owner].name}`, tone: 'draft' }
}

export function weekSlots(s: Pick<AppState, 'content' | 'profile'>, start: string, platform: Platform | 'all'): Slot[] {
  const end = addDays(start, 6)
  return s.content
    .filter((c) => c.status !== 'killed')
    .flatMap((item) =>
      (item.targets?.length ? item.targets : [null]).map((t): Slot => {
        const at = t?.scheduledAt ? new Date(t.scheduledAt) : null
        const p = t?.platform ?? item.platform
        return { key: `${item.id}-${p}`, item, platform: p, date: at ? toISODate(at) : item.plannedDate, hour: at?.getHours() ?? null, time: at ? at.toLocaleTimeString('en-US', { hour: 'numeric', ...(at.getMinutes() ? { minute: '2-digit' as const } : {}) }) : 'No time', ...slotState(item, t, s.profile) }
      }),
    )
    .filter((x) => x.date >= start && x.date <= end && (platform === 'all' || x.platform === platform))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.hour ?? 24) - (b.hour ?? 24))
}
