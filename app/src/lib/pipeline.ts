import { hookText, type nextBrief } from '@growth-os/contracts/dist/src/engine'
import { addDays, fromLocalInput, today } from './dates'
import { MIN_LEAD_MINUTES, nextId } from './rules'
import { blankContent } from './seed'
import { getState, patch, upsert } from './store'
import type { ContentItem, HookKind, Platform } from './types'

export const STEPS = ['Brief', 'Hook', 'Script', 'Captions', 'Approve', 'Live', 'Learn'] as const
export type Step = (typeof STEPS)[number]
export const HOOK_FIELD = { curiosity: 'hookCuriosity', opinion: 'hookOpinion', outcome: 'hookOutcome' } as const satisfies Record<HookKind, keyof ContentItem>

/** Which steps are finished, from the item itself: nothing to tick by hand. */
export function done(c: ContentItem): Record<Step, boolean> {
  const open = (c.targets ?? []).filter((t) => t.status !== 'cancelled')
  const live = open.filter((t) => t.status === 'sent')
  return {
    Brief: !!c.title.trim() && !!c.objective.trim(),
    Hook: !!c.leadHook && !!hookText(c, c.leadHook).trim(),
    Script: !!c.talkingPoints.trim(),
    Captions: open.length > 0 && open.every((t) => t.caption.trim() && t.scheduledAt),
    Approve: c.approval === 'approved' && open.length > 0 && open.every((t) => t.status !== 'draft' && t.status !== 'failed'),
    Live: open.length > 0 && live.length === open.length,
    Learn: live.length > 0 && live.every((t) => t.checkpoints?.d7),
  }
}
export const firstOpen = (c: ContentItem): Step => STEPS.find((x) => !done(c)[x]) ?? 'Learn'

/** The best-performing hour is not known, so this only proposes the planned day at 6 PM, or tomorrow when that has passed. */
export const proposeTime = (date: string, now = Date.now()) => {
  const at = (d: string) => fromLocalInput(`${d}T18:00`)
  return Date.parse(at(date)) > now + MIN_LEAD_MINUTES * 60_000 ? at(date) : at(addDays(today(), 1))
}

/** A new item, or one built from the best measured post on a platform. */
export function startItem(platform: Platform, learned: ReturnType<typeof nextBrief>): string {
  const s = getState()
  const id = nextId('C', s.content)
  const base = { ...blankContent(id, today()), owner: 'creator' as const, platform }
  upsert('content', learned ? { ...base, title: learned.title, pillar: learned.pillar as ContentItem['pillar'], format: learned.format, audience: learned.audience, objective: learned.objective, talkingPoints: learned.talkingPoints, learnedFrom: learned.learnedFrom, ...(learned.leadHook ? { leadHook: learned.leadHook, [HOOK_FIELD[learned.leadHook]]: learned.hook } : {}) } : base)
  return id
}

/** A sentence becomes a brief. The first line is the idea; anything after it goes to the script notes. */
export function startFromText(text: string, platform: Platform): string {
  const [first, ...rest] = text.trim().split('\n')
  const id = startItem(platform, null)
  patch('content', id, { title: first.trim(), ...(rest.join('\n').trim() ? { talkingPoints: rest.join('\n').trim() } : {}) })
  return id
}
