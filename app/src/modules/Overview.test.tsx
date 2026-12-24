// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { blankContent, createSampleSeed } from '../lib/seed'
import { getState, resetAll } from '../lib/store'
import Overview from './Overview'

afterEach(cleanup)

it('keeps yesterday and the approval list scoped to the selected platform', () => {
  const s = createSampleSeed()
  resetAll(s)
  render(<Overview />)
  expect(screen.getByText(/Yesterday.*views/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'X' }))
  expect(screen.getByText(/Yesterday.*UNKNOWN/)).toBeTruthy()
  expect(screen.getByText('0 to review')).toBeTruthy()
  expect(screen.getByText('Inbox / 0 pending')).toBeTruthy()
})

it('carries measured evidence, not the source approval, to the next brief', () => {
  resetAll(createSampleSeed())
  render(<Overview />)
  fireEvent.click(screen.getByRole('button', { name: 'Brief from C-010' }))
  const next = getState().content.at(-1)!
  expect(next.claimSource).toContain('C-010 / TikTok / 24h')
  expect(next.targets?.[0]).toMatchObject({ status: 'draft', scheduledAt: '', bufferPostId: '', liveUrl: '' })
  expect(next.approval).toBe('pending')
})

it('creates an editable platform draft in place without granting approval', () => {
  resetAll(createSampleSeed())
  render(<Overview />)
  fireEvent.click(screen.getByRole('button', { name: 'New brief' }))
  const editor = within(screen.getByRole('dialog'))
  fireEvent.change(editor.getByLabelText('Working title'), { target: { value: 'One small experiment' } })
  fireEvent.click(editor.getByRole('button', { name: 'Build working draft' }))
  expect(getState().content.at(-1)).toMatchObject({
    approval: 'pending', status: 'draft', hookKind: 'curiosity', targets: [{ platform: 'tiktok', status: 'draft', caption: expect.stringContaining('One small experiment') }],
  })
})

it('does not attribute the same cross-post to the wrong platform or infer missing data', () => {
  const s = createSampleSeed()
  const item = { ...blankContent('C-1', '2026-01-01'), title: 'Measured', hookKind: 'outcome' as const, hookOutcome: 'See the result' }
  resetAll({ ...s, content: [{ ...item, targets: [{ platform: 'threads', status: 'sent', bufferPostId: 'post', error: '', caption: 'See the result', liveUrl: '', scheduledAt: '2026-01-01T00:00:00Z',
    metrics: { source: 'buffer', measuredAt: '2026-01-02T00:00:00Z', readAt: '2026-01-02T01:00:00Z', values: [{ type: 'views', unit: 'count', name: 'Views', value: 111 }] } }] }] })
  render(<Overview />)
  fireEvent.click(screen.getByRole('button', { name: 'Threads' }))
  const table = within(screen.getByRole('table', { name: /Top hooks/ }))
  expect(table.getByText('See the result')).toBeTruthy()
  expect(table.getAllByText('UNKNOWN').length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'X' }))
  expect(screen.queryByText('See the result')).toBeNull()
})
