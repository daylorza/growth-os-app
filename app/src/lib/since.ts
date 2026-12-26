import { CHECKPOINT_LABEL, hookRows } from '@growth-os/contracts/dist/src/engine'
import { ENGAGEMENT_PLATFORM, PLATFORM, PLATFORMS } from './labels'
import type { TikTokSnapshot } from './tiktok'
import type { AppState, Platform } from './types'

export interface News {
  key: string
  title: string
  meaning: string
  href: string
}

const DAY = 86_400_000
const n = (v: number) => Math.round(v).toLocaleString('en-US')
const compare = (ratio: number) => (ratio >= 1.25 ? 'well above' : ratio <= 0.75 ? 'below' : 'in line with')

/** What came in since yesterday and what it means. Only observed numbers, each against its own platform's baseline. */
export function sinceYesterday(s: AppState, tk: TikTokSnapshot, now: number, platform: Platform | 'all'): News[] {
  const out: News[] = []
  const recent = (iso: string) => now - Date.parse(iso) < 1.5 * DAY && Date.parse(iso) <= now
  const shown = (p: string) => platform === 'all' || p === platform

  if (shown('tiktok')) {
    const daily = tk.daily.filter((d) => d.views != null)
    const last = daily.at(-1)
    const before = daily.slice(-8, -1)
    const age = last ? (now - Date.parse(`${last.date}T12:00:00`)) / DAY : 0
    // TikTok's exports lag a day or two. Older than that is not news: ask for a fresh one instead.
    if (last && age > 3) out.push({ key: 'tiktok-stale', title: `The daily TikTok export stops ${Math.floor(age)} days ago`, meaning: `Newest day: ${last.date}. Import a fresh TikTok Studio export to see what changed.`, href: '/audience' })
    else if (last && before.length === 7) {
      const avg = before.reduce((a, d) => a + d.views!, 0) / 7
      const day = new Date(`${last.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
      out.push({ key: 'tiktok-views', title: `${n(last.views!)} TikTok views on ${day}`, meaning: avg > 0 ? `That is ${compare(last.views! / avg)} the ${n(avg)} a day you averaged the week before.` : 'The week before had no views to compare with.', href: '/audience' })
    }
  }
  for (const p of PLATFORMS.filter(shown))
    for (const c of ['d7', 'h72', 'h24'] as const)
      for (const r of hookRows(s.content, p, c).filter((x) => recent(x.measuredAt) && x.reach != null))
        out.push({ key: `${r.contentItemId}-${p}-${c}`, title: `"${r.title}" reached ${n(r.reach!)} at ${CHECKPOINT_LABEL[c]}`, meaning: r.velocity == null ? `Not enough ${PLATFORM[p]} posts at this age to compare yet.` : `${r.velocity.toFixed(1)}x your ${PLATFORM[p]} median at the same age.`, href: `/studio?run=${encodeURIComponent(r.contentItemId)}` })
  for (const d of s.deliveries.filter((x) => recent(x.issuedAt) && shown(x.platform)))
    out.push({ key: d.id, title: `${d.keyword} DM to ${d.recipient}`, meaning: `${d.status === 'delivered' ? 'Delivered' : d.status === 'issued' ? 'Permitted, not confirmed yet' : 'Not delivered. Check it yourself'} on ${ENGAGEMENT_PLATFORM[d.platform]}.`, href: '/engagement#campaigns' })
  if (platform === 'all')
    for (const r of s.redemptions.filter((x) => recent(x.at))) {
      const video = s.content.find((c) => c.id === r.contentItemId)
      out.push({ key: r.id, title: `${r.code} redeemed${typeof r.amount === 'number' ? `, ${r.amount.toLocaleString('en-US')} ${r.currency}` : ''}`, meaning: `From "${video?.title || r.contentItemId}". ${r.leadId ? 'A lead is open to follow up.' : 'No lead yet.'}`, href: '/revenue' })
    }
  return out
}
