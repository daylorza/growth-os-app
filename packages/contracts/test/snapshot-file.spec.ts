import { describe, expect, it } from 'vitest'
import { isSnapshotName, parseSnapshotFile } from '../src'

const TIKTOK = `# TikTok snapshot, Jan 10, 2026

Source: TikTok Studio, @nova.sample, pulled Jan 10, 2026 about 9:00 AM. Read-only.

- Followers: 512 (dashboard showed 480, Dec 1)
- Following: 31
- Total likes: 1,204

## Last 28 days, Dec 13 to Jan 9
- Video views: 9.9K (+15%)
- Profile views: 88 (-10%)
- Likes: 140 (-5.0%)
- Comments: 0
- Net followers: +12 (-30.0%)
- Traffic: For You 70.0%, profile 20.0%

## Last 7 days, Jan 3-9
- Video views: 3.1K
- Shares: UNKNOWN
- Net followers: -2

## Top posts, new views last 28 days
1. A post: 3,000 new, 100 new likes
- Likes: 999
`

describe('snapshot files', () => {
  it('keeps every figure as displayed, with its dates, and never takes a number from a note', () => {
    const { records, problems } = parseSnapshotFile('tiktok-snapshot-2026-01-10.md', TIKTOK)
    expect(problems).toEqual([])
    expect(records).toEqual([
      {
        id: 'S-FILE-tiktok-2026-01-10', platform: 'tiktok', date: '2026-01-10', source: 'TikTok Studio', count: 512,
        totals: { following: '31', likes: '1,204' },
        periods: [
          { label: 'Last 28 days', from: '2025-12-13', to: '2026-01-09', values: { views: '9.9K', profileViews: '88', likes: '140', comments: '0', netFollowers: '+12' } },
          { label: 'Last 7 days', from: '2026-01-03', to: '2026-01-09', values: { views: '3.1K', netFollowers: '-2' } },
        ],
      },
    ])
  })

  it('keeps two readings of one day apart, on two lines, in the label or on one line', () => {
    for (const lines of ['- Followers: 200 (profile read)\n- Followers: 205 (accounts read)', '- Followers (profile read): 200\n- Followers, accounts read: 205', '**Followers:** 200 profile read / 205 (accounts read)']) {
      const { records, problems } = parseSnapshotFile('threads-snapshot-2026-01-10.md', `Source: Threads\n${lines}`)
      expect(problems, lines).toEqual([])
      expect(records.map((r) => [r.id, r.count, r.reading]), lines).toEqual([['S-FILE-threads-2026-01-10', 200, 'profile read'], ['S-FILE-threads-2026-01-10-2', 205, 'accounts read']])
    }
  })

  it("reads X's own words, a vague month and a rounded count honestly", () => {
    const { records, problems } = parseSnapshotFile('x-snapshot-2026-01.md', 'Source: X profile\n- Followers: about 1.2K\n- Posts: 90\n## Last 7 days, 2026-01-03 to 2026-01-09\n- Impressions: 4,100\n- Replies: 3\n- Reposts: 2\n- Profile visits: 11')
    expect(problems).toEqual([])
    expect(records[0]).toMatchObject({ date: '2026-01-01', dateLabel: 'January 2026', count: 1200, approx: true, totals: { posts: '90' }, periods: [{ values: { views: '4,100', comments: '3', shares: '2', profileViews: '11' } }] })
  })

  it('a missing value is absent, never 0, and an unreadable one is reported', () => {
    const none = parseSnapshotFile('x-snapshot-2026-01-10.md', 'Source: X\n- Followers: UNKNOWN\n- Following: n/a')
    expect(none.problems).toEqual([])
    expect(none.records).toEqual([{ id: 'S-FILE-x-2026-01-10', platform: 'x', date: '2026-01-10', source: 'X', totals: {}, periods: [] }])
    const bad = parseSnapshotFile('x-snapshot-2026-01-10.md', '- Followers: 500 to 510\n- Views: 12\n## Last 7 days\n- Likes: 4\n## Last 28 days, Jan 2 to Jan 30, 2026\n- Likes: 5')
    expect(bad.records[0]).not.toHaveProperty('count')
    expect(bad.records[0].periods).toEqual([])
    expect(bad.problems).toHaveLength(5)
    expect(parseSnapshotFile('x-snapshot-2026-01-10.md', 'Source: X').problems[0]).toContain('Followers')
  })

  it('needs the platform and a real date in the name', () => {
    for (const n of ['instagram-snapshot-2026-01-10.md', 'x-snapshot-2026-02-30.md', 'x-snapshot-10-01-2026.md']) expect(parseSnapshotFile(n, 'Source: X\nFollowers: 1').records, n).toEqual([])
    expect(isSnapshotName('x-snapshot-10-01-2026.md')).toBe(true)
    expect(isSnapshotName('x-snapshot-2026-01-10.sync-conflict-20260110-1.md')).toBe(false)
    expect(isSnapshotName('stats-lanes.md')).toBe(false)
  })
})
