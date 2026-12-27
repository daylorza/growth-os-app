// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { TooltipItem } from 'chart.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { followerLines } from '../lib/audience'
import { chartConfig } from '../lib/followerChart'
import { createSampleSeed } from '../lib/seed'
import { resetAll } from '../lib/store'
import type { FollowerSnapshot } from '../lib/types'
import AudienceGrowth from './AudienceGrowth'

const snap = (platform: FollowerSnapshot['platform'], date: string, count?: number, over: Partial<FollowerSnapshot> = {}): FollowerSnapshot => ({ id: `${platform}-${date}-${count}`, platform, date, count, source: 'manual', verified: true, ...over })
let snaps: FollowerSnapshot[] = []

vi.mock('../lib/tiktokData', () => ({ useTikTok: () => ({}), dataAge: () => null, useFollowerSnapshots: () => snaps }))
vi.mock('./TikTokStudio', () => ({ default: () => null }))
vi.mock('next/dynamic', () => ({ default: () => ({ label }: { label: string }) => <div role="img" aria-label={label} /> }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 7, 12))
  resetAll(createSampleSeed())
})
afterEach(() => { cleanup(); vi.useRealTimers() })
const trend = (name: string) => within(screen.getByRole('region', { name: `${name} followers over time` }))

it('charts each platform on its own, narrows to the range, and says so when there is too little to draw', async () => {
  snaps = [snap('tiktok', '2026-10-15', 10), snap('tiktok', '2026-11-02', 20), snap('tiktok', '2026-11-06', 25), snap('threads', '2026-11-05', 7), snap('threads', '2026-11-05', 8), snap('x', '2026-10-01', 50), snap('x', '2026-10-02', 51)]
  render(<AudienceGrowth />)
  expect(trend('TikTok').getByRole('img').getAttribute('aria-label')).toMatch(/3 days with a snapshot, Oct 15, 2026 to Nov 6, 2026/)
  // Two readings on one day are not a trend.
  expect(trend('Threads').queryByRole('img')).toBeNull()
  expect(trend('Threads').getByText('One day with a snapshot.')).toBeTruthy()
  expect(trend('Threads').getByText(/Latest: 7 \/ 8,/)).toBeTruthy()
  expect(trend('X').getByText('2 days with a snapshot. Stale, the line ends Oct 2, 2026.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '7d' }))
  await waitFor(() => expect(trend('TikTok').getByRole('img').getAttribute('aria-label')).toMatch(/2 days with a snapshot, Nov 2/))
  expect(trend('X').getByText('No dated snapshots in the last 7 days.')).toBeTruthy()
  expect(trend('X').getByText(/Latest: 51, Oct 2, 2026 · manual/)).toBeTruthy()
})

it('draws only days with a snapshot: gaps, unknown counts and month-only dates are never filled in', () => {
  const { lines, days, undated } = followerLines([snap('tiktok', '2026-11-01', 1, { dateLabel: 'November 2026' }), snap('tiktok', '2026-11-02', 20), snap('tiktok', '2026-11-03', 21), snap('tiktok', '2026-11-04'), snap('tiktok', '2026-11-05', 23), snap('x', '2026-11-04', 99)], 'tiktok')
  expect(lines).toHaveLength(1)
  expect(lines[0].points.map((p) => p && [p.date, p.count])).toEqual([['2026-11-02', 20], ['2026-11-03', 21], null, ['2026-11-05', 23]])
  expect([days, undated.map((s) => s.count)]).toEqual([3, [1]])
})

it('keeps two readings on two lines, and joins nothing through a day two sources disagree on', () => {
  const both = ['2026-11-02', '2026-11-03'].flatMap((d, i) => [snap('threads', d, 20 + i, { reading: 'profile' }), snap('threads', d, 30 + i, { reading: 'insights' })])
  expect(followerLines(both, 'threads').lines.map((l) => [l.reading, l.points.map((p) => p?.count)])).toEqual([['profile', [20, 21]], ['insights', [30, 31]]])
  const disputed = [snap('x', '2026-11-02', 5), snap('x', '2026-11-03', 6), snap('x', '2026-11-03', 9), snap('x', '2026-11-04', 7)]
  expect(followerLines(disputed, 'x').lines[0].points.map((p) => p?.count ?? null)).toEqual([5, null, 6, null, 9, null, 7])
})

it('tells date, platform, followers and source on hover', () => {
  const { lines } = followerLines([snap('threads', '2026-11-02', 1200, { source: 'Threads Insights', approx: true, reading: 'profile' }), snap('threads', '2026-11-04', 1201, { reading: 'profile' })], 'threads')
  const c = chartConfig(lines, 'Threads', { from: 0, to: 1 }, () => '#000')
  const [data] = c.data.datasets
  expect(data.data.map((d) => d.y)).toEqual([1200, null, 1201])
  expect(data.spanGaps).toBe(false)
  const item = { raw: data.data[0], dataset: data } as unknown as TooltipItem<'line'>
  const { title, label } = c.options!.plugins!.tooltip!.callbacks!
  expect(title!.call({} as never, [item])).toBe('Nov 2, 2026')
  expect(label!.call({} as never, item)).toEqual(['Threads: about 1,200 followers (profile)', 'Source: Threads Insights'])
})

it('refuses an empty date in the manual snapshot form and ignores invalid dates in chart lines', () => {
  snaps = []
  render(<AudienceGrowth />)
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('Followers'), { target: { value: '42' } })
  fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'manual' } })
  expect((screen.getByRole('button', { name: 'Record' }) as HTMLButtonElement).disabled).toBe(true)
  expect(followerLines([snap('tiktok', '', 42), snap('tiktok', '2026-11-02', 10)], 'tiktok').days).toBe(1)
})
