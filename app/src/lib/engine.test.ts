import { expect, it } from 'vitest'
import { compareHooks, nextBrief, rawMetrics } from './engine'
import { blankContent } from './seed'
import type { ContentItem, Platform, TargetMetrics } from './types'

const date = '2026-10-04'
const sentAt = '2026-10-01T11:00:00Z'
const measuredAt = '2026-10-02T11:30:00Z'
function post(id: string, hookKind: ContentItem['hookKind'], views: number, platform: Platform = 'threads'): ContentItem {
  const metrics: TargetMetrics = { source: 'buffer', readAt: measuredAt, measuredAt, values: [{ type: 'views', name: 'Views', unit: 'count', value: views }] }
  return { ...blankContent(id, date), hookKind, targets: [{ ...versionFields, sentAt, platform, status: 'sent', bufferPostId: id, checkpoints: { '24h': metrics } }] }
}
const versionFields = { caption: 'A question?', scheduledAt: sentAt, liveUrl: '', error: '' }
const cohort = [post('a', 'other', 90), post('b', 'other', 100), post('c', 'other', 110), post('d', 'opinion', 250), post('e', 'opinion', 150)]

it('requires three distinct measured posts per competing format on the same platform and checkpoint', () => {
  const short = compareHooks([...cohort, cohort[4], post('x', 'opinion', 300, 'tiktok'), post('y', undefined, 500)], 'threads', '24h')
  expect(short.winner).toBeUndefined()
  expect(short.gaps).toContain('Opinion needs 1 more')
  expect(short.gaps).toContain('Outcome needs 3 more')
  const items = [...cohort, post('f', 'opinion', 200), post('g', 'curiosity', 800)]
  const result = compareHooks(items, 'threads', '24h', date)
  expect(result.winner).toMatchObject({ kind: 'opinion', mean: 200 })
  expect(compareHooks(items, 'threads', '72h').posts).toHaveLength(0)
  expect(compareHooks(items, 'threads', '24h', '2026-11-01').winner).toBeUndefined()
  const brief = nextBrief(result, 'new', date)
  for (const row of result.posts) expect(brief.claimSource).toContain(row.cite)
  expect(brief.targets?.[0]).toMatchObject({ status: 'draft', scheduledAt: '' })
  expect(brief.approval).toBe('pending')
})

it('reports ties without a winner and states when a brief has no measurements', () => {
  const tied = [...cohort.slice(0, 3), ...['d','e','f'].map(id => post(id, 'curiosity', 100))]
  expect(compareHooks(tied, 'threads', '24h').winner).toBeUndefined()
  expect(nextBrief(compareHooks([], 'threads', '24h'), 'new', date).claimSource).toContain('No measured posts')
})

it('uses X impressions only, excluding early, late and demo measurements', () => {
  const items = ['24', '23', '48', 'demo', 'views'].map(id => post(id, 'opinion', 100, 'x'))
  for (const item of items.slice(0, 4)) {
    const m = item.targets![0].checkpoints!['24h']!
    m.values[0].type = 'impressions'
    item.demo = item.id === 'demo'
    m.readAt = m.measuredAt = new Date(Date.parse(sentAt) + (item.demo ? 24 : Number(item.id)) * 3600000).toISOString()
  }
  expect(compareHooks(items, 'x', '24h').posts.map(p => p.c.id)).toEqual(['24'])
})

it('does not substitute impressions or a provider rate for missing inputs', () => {
  const m = post('id', 'opinion', 100).targets![0].checkpoints!['24h']!
  m.values.push({ type: 'engagementRate', name: 'Rate', value: 95, unit: 'percentage' })
  expect(rawMetrics(m).rate).toBeNull()
  for (const type of ['likes','comments','shares']) m.values.push({ type, name: type, value: 2, unit: 'count' })
  expect(rawMetrics(m).rate).toBe(6)
  m.values[0].type = 'impressions'
  expect(rawMetrics(m).rate).toBeNull()
})
