import { addDays } from './dates'
import { PLATFORM } from './labels'
import { blankContent } from './seed'
import type { ContentItem, Platform, PublishTarget, TargetMetrics } from './types'

export const HOOKS = { curiosity: 'Curiosity', opinion: 'Opinion', outcome: 'Outcome' }
export const hookText = (c: ContentItem) => c.hookKind && ({ curiosity: c.hookCuriosity, opinion: c.hookOpinion, outcome: c.hookOutcome })[c.hookKind]
export const version = (platform: Platform, caption: string): PublishTarget =>
  ({ platform, caption, scheduledAt: '', status: 'draft', liveUrl: '', error: '', bufferPostId: '' })

/** Fill gaps only. A working draft never selects a time or grants approval. */
export function workingDraft(c: ContentItem, audience: string): ContentItem {
  const title = c.title.trim()
  const item: ContentItem = {
    ...c, status: 'draft', approval: 'pending', mode: 'educational',
    objective: c.objective || `Show how to put "${title}" into practice with a concrete example.`,
    audience: c.audience || audience,
    hookKind: c.hookKind ?? 'curiosity',
    hookCuriosity: c.hookCuriosity || `${title}: what changes when you try it for real?`,
    hookOpinion: c.hookOpinion || `${title}: the process matters more than the tools.`,
    hookOutcome: c.hookOutcome || `${title}. Let me show you the result first.`,
    cta: c.cta || 'What would you try differently?',
  }
  const hook = hookText(item)
  item.talkingPoints ||= `${hook}\nStart with the problem: ${title}.\nWalk through one example, then show the result and its limits.\n${item.cta}`
  if (!item.targets?.some(t => t.platform === c.platform))
    item.targets = [...(item.targets ?? []), version(c.platform, c.caption || `${hook}\n\n${item.cta}`)]
  return item
}

type Window = '24h' | '72h' | '168h' | 'latest'
const read = (m: TargetMetrics | undefined, key: string, unit = 'count') =>
  m?.values.find(v => v.type.toLowerCase() === key.toLowerCase() && v.unit === unit)?.value

export function rankedHooks(items: ContentItem[], platform: Platform, window: Window = 'latest') {
  return items.flatMap(c => {
    const hook = hookText(c)
    if (!hook || !c.hookKind) return []
    const t = c.targets?.find(t => t.platform === platform && t.status === 'sent')
    if (!t && (c.targets?.length || c.status !== 'published' || c.platform !== platform)) return []
    const m = window === 'latest' ? t?.metrics : t?.checkpoints?.[window]
    if (window !== 'latest' && !m) return []
    const impressions = read(m, 'impressions')
    const views = t ? read(m, 'views') ?? impressions : c.metrics.views
    const hours = t && m ? (Date.parse(m.measuredAt) - Date.parse(t.scheduledAt)) / 3600000 : c.metrics.ageHours
    const reactions = read(m, 'reactions') ?? read(m, 'likes')
    const comments = read(m, 'comments')
    const shares = read(m, 'shares')
    const rate = read(m, 'engagementRate', 'percentage') ??
      (views && reactions != null && comments != null && shares != null ? (reactions + comments + shares) * 100 / views : undefined)
    const score = rate == null ? undefined : rate * 10
    const velocity = views != null && hours && hours > 0 ? views / hours : undefined
    return [{ c, hook, kind: c.hookKind, platform, date: (t?.scheduledAt || c.publishedAt).slice(0, 10), views, impressions, score, rate, velocity, window }]
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
}

export type Result = ReturnType<typeof rankedHooks>[number]

export function nextBrief(row: Result, id: string, date: string) {
  const { c, hook, kind, platform, score, window } = row
  const result = `${c.id} / ${PLATFORM[platform]} / ${window}: ${hook} (${score?.toFixed(1) ?? 'UNKNOWN'} engagement points per 1,000)`
  return workingDraft({
    ...blankContent(id, date), title: `${c.title} - a second example`, platform, hookKind: kind, audience: c.audience,
    objective: `Test the ${kind} opening again with a different example. Compare engagement at the same age.`,
    claimSource: result, pillar: c.pillar, cta: c.cta, demo: c.demo,
  }, 'UNKNOWN')
}

export function weeklyLearning(items: ContentItem[], platform: Platform, today: string) {
  const rows = rankedHooks(items, platform, '24h').filter(r => r.date >= addDays(today, -7) && r.date < today && r.score != null)
  const formats = Object.keys(HOOKS).flatMap(kind => {
    const group = rows.filter(r => r.kind === kind)
    if (!group.length) return []
    return [{ best: group[0], mean: group.reduce((n, r) => n + r.score!, 0) / group.length, count: group.length }]
  }).sort((a, b) => b.mean - a.mean)
  const winner = formats.length > 1 && formats[0].mean > formats[1].mean ? formats[0] : undefined
  const weakest = rows.length > 1 && rows[0].score !== rows.at(-1)?.score ? rows.at(-1) : undefined
  return { winner, weakest, formats }
}
