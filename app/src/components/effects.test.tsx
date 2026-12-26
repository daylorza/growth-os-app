// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { briefing } from '../lib/briefing'
import { wrap } from '../lib/cover'
import { createBlankSeed, SAMPLE_PROFILE } from '../lib/seed'
import { getState, resetAll } from '../lib/store'
import { setTheme } from '../lib/theme'
import { THEME_SCRIPT } from '../lib/themeScript'
import { Composer } from './Composer'
import { Wait } from './fx'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
const blank = () => createBlankSeed({ ...SAMPLE_PROFILE, sample: false, creatorName: 'Sam' })

beforeEach(() => {
  localStorage.clear()
  push.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('saves the theme, restores it before first paint, and goes back to the device', () => {
  setTheme('light')
  expect(document.documentElement.dataset.theme).toBe('light')
  document.documentElement.dataset.theme = ''
  // oxlint-disable-next-line no-eval -- this is the exact script the page runs
  ;(0, eval)(THEME_SCRIPT)
  expect(document.documentElement.dataset.theme).toBe('light')
  setTheme('system')
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.length).toBe(0)
})

it('turns a sentence into a brief for the chosen platform, and ignores an empty one', () => {
  resetAll({ ...blank(), content: [] })
  render(<Composer />)
  const send = screen.getByRole('button', { name: 'Start the brief' })
  fireEvent.click(send)
  expect(getState().content).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Threads' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'New post idea' }), { target: { value: 'My agent failed\nShow the log' } })
  fireEvent.click(screen.getByRole('button', { name: 'Start the brief' }))
  expect(getState().content[0]).toMatchObject({ title: 'My agent failed', talkingPoints: 'Show the log', platform: 'threads', approval: 'pending' })
  expect(push).toHaveBeenCalledWith(`/studio?run=${getState().content[0].id}`)
})

it('shows a wait only after two seconds', () => {
  vi.useFakeTimers()
  render(<Wait active>Working on it</Wait>)
  expect(screen.queryByText('Working on it')).toBeNull()
  act(() => { vi.advanceTimersByTime(2000) })
  expect(screen.getByText('Working on it')).toBeTruthy()
})

it('briefs from what is there and says so when there is nothing', () => {
  const s = blank()
  expect(briefing(s, [], Date.now(), '2026-01-01')).toEqual(['Nothing is waiting on you.', 'No priorities are set for today.', 'There are no new numbers since yesterday.'])
  s.tasks = [{ id: 'T-1', title: 'Film the demo', owner: 'creator', date: '2026-01-01', done: false, nextSmallestAction: '' }]
  expect(briefing(s, [], Date.now(), '2026-01-01')[1]).toBe('Your priorities today: Film the demo.')
})

it('wraps cover text without losing a word', () => {
  const lines = wrap('one two three four', 9, (x) => x.length)
  expect(lines).toEqual(['one two', 'three', 'four'])
})
