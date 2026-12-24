import type { Engagement, KeywordRule, Resource } from '@growth-os/contracts'

export function validPolicy(rule: KeywordRule, resource?: Resource | null) {
  const links = rule.replyTemplate?.match(/https?:\/\/\S+/gi) ?? []
  return rule.active && !rule.demo && /^[a-z0-9_-]+$/i.test(rule.keyword) && /^dm$/i.test(rule.deliveryMethod)
    && !!rule.postUrls?.length && rule.postUrls.every(url => /^https:\/\/[^/?#\s@]+\/[^/?#\s]+\/[^?#\s*]+$/.test(url))
    && !!rule.replyTemplate.replace(resource?.url || '', '').trim()
    && !!resource && !resource.demo && links.length === 1 && links[0] === resource.url
}

export const aliases = (author: string) => [
  ...Array.from(author.matchAll(/@([\w.]+)/g), m => m[1]),
  author.replace(/@[\w.]+/g, ''),
].map(s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)

export function sameContact(a: string, b: string) {
  const names = aliases(a)
  return aliases(b).some(n => names.includes(n))
}

export function scopedDraft(e: Partial<Engagement>, rules: KeywordRule[], resources: Resource[], history: Engagement[]) {
  if (!e.author || !/^@?[\w.]{1,64}$/.test(e.author) || /^@?unknown$/i.test(e.author) || !e.sourcePost || e.demo ||
      (e.category && e.category !== 'question' && e.category !== 'appreciation')) return
  const matches = rules.filter(r => r.autoSend && r.postUrls?.includes(e.sourcePost!) && validPolicy(r, resources.find(x => x.id === r.resourceId))
    && e.comment?.toUpperCase().split(/[^\p{L}\p{N}_-]+/u).includes(r.keyword.toUpperCase()))
  if (matches.length !== 1) return
  const rule = matches[0]
  if (history.some(h => h.id !== e.id && h.platform === e.platform && sameContact(h.author, e.author!) &&
    (h.campaignId === rule.id || ['sent_by_agent', 'posted_by_day', 'dismissed'].includes(h.status) || /already (replied|messaged|dm)/i.test(h.note)))) return
  return { campaignId: rule.id, keyword: rule.keyword, channel: 'dm' as const, draftReply: rule.replyTemplate.replaceAll('{name}', e.author.replace(/^@/, '')) }
}
