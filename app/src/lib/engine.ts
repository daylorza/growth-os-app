import { addDays } from './dates'
import { PLATFORM } from './labels'
import { engagementPct } from './tiktok'
import { blankContent } from './seed'
import type { ContentItem, Platform, PublishTarget, TargetMetrics } from './types'

export const HOOKS = { curiosity: 'Curiosity', opinion: 'Opinion', outcome: 'Outcome', other: 'Other' }
export const hookText = (c: ContentItem) => c.hookKind && ({ curiosity: c.hookCuriosity, opinion: c.hookOpinion, outcome: c.hookOutcome, other: c.caption || c.title })[c.hookKind]
export const version = (platform: Platform, caption: string): PublishTarget =>
  ({ platform, caption, scheduledAt: '', status: 'draft', liveUrl: '', error: '', bufferPostId: '' })

/** Fill gaps only. A working draft never selects a time or grants approval. */
export function workingDraft(c: ContentItem, audience: string): ContentItem {
  const title = c.title.trim()
  const item: ContentItem = {
    ...c, status: 'draft', approval: 'pending', mode: 'educational',
    objective: c.objective || `Show how to put "${title}" into practice with a concrete example.`,
    audience: c.audience || audience,
    claimSource: c.claimSource || 'No measurements cited. This is an untested idea.',
    hookCuriosity: c.hookCuriosity || `${title}: what changes when you try it for real?`,
    hookOpinion: c.hookOpinion || `${title}: the process matters more than the tools.`,
    hookOutcome: c.hookOutcome || `${title}. Let me show you the result first.`,
    cta: c.cta || 'What would you try differently?',
  }
  const hook = hookText(item) || item.hookCuriosity
  item.talkingPoints ||= `${hook}\nStart with the problem: ${title}.\nWalk through one example, then show the result and its limits.\n${item.cta}`
  if (!item.targets?.some(t => t.platform === c.platform))
    item.targets = [...(item.targets ?? []), version(c.platform, c.caption || `${hook}\n\n${item.cta}`)]
  return item
}

export type Window = '24h' | '72h' | '168h'
type Kind = keyof typeof HOOKS
export const formatKinds = Object.keys(HOOKS) as Kind[]

export function rawMetrics(m: TargetMetrics) {
  // Buffer may return 0 for unsupported metrics. Do not infer a measured zero.
  const count = (key: string) => m.values.find(v => v.type === key && v.unit === 'count' && v.value > 0 && Number.isFinite(v.value))?.value
  const views = count('views')
  const impressions = count('impressions')
  const likes = count('likes') ?? count('reactions')
  const comments = count('comments')
  const shares = count('shares')
  const rate = engagementPct(likes, comments, shares, views)
  return { views, impressions, likes, comments, shares, rate }
}

export function compareHooks(items: ContentItem[], platform: Platform, window: Window, today?: string) {
  const metric = platform === 'x' ? 'impressions' : 'views'
  const seen = new Set<string>()
  const posts = items.flatMap(c => {
    const target = c.targets?.find(t => t.platform === platform && t.status === 'sent')
    const kind = target?.hookKind ?? c.hookKind
    const m = target?.checkpoints?.[window]
    if (c.demo || !target?.bufferPostId || !target.sentAt || !kind || !m || m.source !== 'buffer') return []
    const age = (Date.parse(m.measuredAt) - Date.parse(target.sentAt)) / 3600000
    const hours = parseInt(window, 10)
    if (!(age >= hours && age < hours + 24 && Date.parse(m.measuredAt) <= Date.parse(m.readAt))) return []
    const date = new Date(m.measuredAt).toISOString().slice(0, 10)
    if (today && (date < addDays(today, -7) || date >= today)) return []
    const value = rawMetrics(m)[metric]
    if (value == null || seen.has(target.bufferPostId)) return []
    seen.add(target.bufferPostId)
    return [{ c, kind, date, value, cite: `${c.id} (${target.bufferPostId}, ${m.measuredAt}, ${value} ${metric})` }]
  })
  const formats = formatKinds.map(kind => {
    const rows = posts.filter(p => p.kind === kind)
    const mean = rows.length ? rows.reduce((n, p) => n + p.value, 0) / rows.length : null
    return { kind, rows, mean, needed: Math.max(0, 3 - rows.length) }
  })
  const eligible = formats.filter(f => !f.needed).sort((a,b) => b.mean! - a.mean!)
  const winner = eligible.length >= 2 && eligible[0].mean! > eligible[1].mean! ? eligible[0] : undefined
  const verdict = winner ? `${HOOKS[winner.kind]} leads on mean ${metric} among qualifying formats`
    : eligible.length >= 2 ? `Tie on mean ${metric}` : 'No winner yet'
  const gaps = formats.filter(f => f.needed).map(f => `${HOOKS[f.kind]} needs ${f.needed} more`).join('; ')
  const summary = [
    `${PLATFORM[platform]} / Buffer metrics / ${window}: ${posts.length ? verdict : 'No measured posts.'}`,
    ...formats.filter(f => f.rows.length).map(f => `${HOOKS[f.kind]}: ${f.mean!.toFixed(1)} mean ${metric}. ${f.rows.map(r => r.cite).join('; ')}`),
    gaps && `Measured posts: ${gaps}.`,
  ].filter(Boolean).join('\n')
  return { platform, window, posts, formats, winner, metric, verdict, gaps, summary }
}

export function nextBrief(result: ReturnType<typeof compareHooks>, id: string, date: string) {
  const { winner, platform, summary } = result
  const example = winner?.rows[0].c
  return workingDraft({
    ...blankContent(id, date), platform, hookKind: winner?.kind,
    title: example ? `${example.title} - another example` : `Test an opening on ${PLATFORM[platform]}`,
    objective: winner ? `Test another ${winner.kind} opening. Compare at the same age.` : 'Collect comparable measurements. No winning format established.',
    claimSource: summary, audience: example?.audience || 'UNKNOWN',
  }, 'UNKNOWN')
}
