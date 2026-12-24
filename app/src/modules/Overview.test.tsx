// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { version } from '../lib/engine'
import { blankContent, emptyWorkspace } from '../lib/seed'
import { createSampleSeed } from '../lib/fixtures'
import { getState, initStore, initialView, resetAll, upsert } from '../lib/store'
import Overview from './Overview'

const today = '2026-01-03'
const local = { mode: 'local' as const, today, private: {} }
afterEach(() => { cleanup(); localStorage.clear(); initStore(local) })

it('starts empty for SSR, old sample storage, partial profiles and offline without a cache', () => {
  localStorage.setItem('growth-os:v1', JSON.stringify(createSampleSeed()))
  initStore(local)
  for (const s of [getState(), initialView(local), initialView({ mode: 'offline', today, error: 'offline' }),
    initialView({ ...local, private: { workspace: { content: createSampleSeed().content } } })]) {
    expect(s.profile.sample).toBe(false)
    expect(s.content).toEqual([])
    expect(s.keywords).toEqual([])
    expect(s.engagements).toEqual([])
  }
  render(<Overview/>)
  expect(screen.getByText('Record your first snapshot')).toBeTruthy()
  expect(screen.getByText('Queue is empty')).toBeTruthy()
  expect(document.querySelector('table,figure,progress')).toBeNull()
  expect(document.body.textContent).not.toMatch(/Nova|\d/)
})

it('isolates local client storage without copying the default workspace', () => {
  initStore(local)
  upsert('content', blankContent('original', today))
  initStore({ ...local, clientId: 'client_a' })
  expect(getState().content).toEqual([])
  upsert('content', blankContent('client', today))
  initStore(local)
  expect(getState().content.map(c => c.id)).toEqual(['original'])
  initStore({ ...local, clientId: 'client_a' })
  expect(getState().content.map(c => c.id)).toEqual(['client'])
})

it('shows only dated observations and confirmed Buffer jobs, never a queued label for approval alone', () => {
  const item = blankContent('review', today)
  const target = { ...version('threads', 'hello'), scheduledAt: '2027-01-01T01:45:00Z' }
  resetAll({ ...emptyWorkspace(), snapshots: [
    { id: 'a', platform: 'threads', date: today, count: 871, source: 'Studio', verified: true },
    { id: 'b', platform: 'threads', date: '2026-01-04', count: 900, source: '', verified: false },
  ], content: [{ ...item, approval: 'approved', title: 'One', targets: [
    { ...target, status: 'approved' }, { ...target, platform: 'x', status: 'scheduled' },
    { ...target, platform: 'tiktok', status: 'scheduled', bufferPostId: 'confirmed' },
  ] }] })
  render(<Overview/>)
  expect(screen.getByText('871')).toBeTruthy()
  expect(screen.getByText(/Snapshot \/ Studio \/ 2026-01-03 .*d old/)).toBeTruthy()
  expect(screen.queryByText('900')).toBeNull()
  expect(screen.getAllByText(/Buffer queued/)).toHaveLength(1)
  expect(screen.getByText(/Approved, not queued/)).toBeTruthy()
})

it('opens a new brief but requires the creator to choose a format before approval', () => {
  resetAll(emptyWorkspace())
  render(<Overview/>)
  fireEvent.click(screen.getByRole('button', { name: 'New brief' }))
  const editor = within(screen.getByRole('dialog'))
  fireEvent.change(editor.getByLabelText('Working title'), { target: { value: 'An experiment' } })
  fireEvent.click(editor.getByRole('button', { name: 'Build working draft' }))
  expect(editor.getByRole('button', { name: 'Approve (You)' })).toHaveProperty('disabled', true)
  fireEvent.change(editor.getByLabelText('Hook used in this video'), { target: { value: 'other' } })
  fireEvent.click(editor.getByRole('button', { name: 'Approve (You)' }))
  expect(getState().content[0]).toMatchObject({ approval: 'approved', hookKind: 'other', targets: [{ status: 'draft', scheduledAt: '' }] })
})
