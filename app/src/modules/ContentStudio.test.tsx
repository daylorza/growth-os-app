// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { publishBlock } from '../lib/rules'
import { createSampleSeed, SAMPLE_PROFILE } from '../lib/seed'
import { getState, resetAll } from '../lib/store'

const PUBLISH_BLOCK = publishBlock(SAMPLE_PROFILE.creatorName)
const APPROVE = `Approve (${SAMPLE_PROFILE.creatorName})`
import ContentStudio from './ContentStudio'

const c001 = () => getState().content.find((c) => c.id === 'C-001')!

function openC001() {
  render(<ContentStudio />)
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${c001().title}`) }))
  fireEvent.click(screen.getByRole('button', { name: 'All fields' }))
  return screen.getByRole('dialog')
}

const logButton = (d: HTMLElement) => within(d).getByRole('button', { name: 'Log as published' })
const urlInput = (d: HTMLElement) => within(d).getByLabelText('Live post URL')
const alertText = (d: HTMLElement) => within(d).queryByRole('alert')?.textContent ?? null

describe('Content Studio: blocked "Log as published" shows a visible message', () => {
  beforeEach(() => resetAll(createSampleSeed()))
  afterEach(() => cleanup())

  it('names both missing items, keeps status, and saves nothing', async () => {
    const d = openC001()
    expect(alertText(d)).toBeNull()
    fireEvent.click(logButton(d))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.both)
    expect(c001()).toMatchObject({ status: 'draft', approval: 'pending', url: '', publishedAt: '' })
    // Persistent: no timeout clears it.
    await new Promise((r) => setTimeout(r, 2000))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.both)
  }, 5000)

  it('approved but no URL names only the URL', () => {
    const d = openC001()
    fireEvent.click(within(d).getByRole('button', { name: APPROVE }))
    fireEvent.click(logButton(d))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.url)
    fireEvent.change(urlInput(d), { target: { value: 'tiktok.com/no-scheme' } })
    fireEvent.click(logButton(d))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.url)
    expect(c001()).toMatchObject({ status: 'approved', url: '' })
  })

  it('URL present but not approved names only approval, and the URL is not saved', () => {
    const d = openC001()
    fireEvent.change(urlInput(d), { target: { value: 'https://www.tiktok.com/@creator/video/1' } })
    fireEvent.click(logButton(d))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.approval)
    expect(c001()).toMatchObject({ status: 'draft', approval: 'pending', url: '' })
  })

  it('clears once fixed, then logs as published as before', () => {
    const d = openC001()
    fireEvent.click(logButton(d))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.both)
    fireEvent.click(within(d).getByRole('button', { name: APPROVE }))
    expect(alertText(d)).toBe(PUBLISH_BLOCK.url)
    const url = 'https://www.tiktok.com/@creator/video/1'
    fireEvent.change(urlInput(d), { target: { value: url } })
    expect(alertText(d)).toBeNull()
    fireEvent.click(logButton(d))
    expect(c001()).toMatchObject({ status: 'published', approval: 'approved', url })
    expect(within(d).queryByRole('button', { name: 'Log as published' })).toBeNull()
  })
})

it('lists the title, platform and status of everything in the queue', () => {
  const s = createSampleSeed()
  resetAll({ ...s, content: [{ ...s.content[0], platform: 'threads' as const, title: 'Threads brief', status: 'needs_review' }] })
  render(<ContentStudio />)
  expect(screen.getByRole('list', { name: 'Content queue' }).textContent).toBe('Threads briefThreadsNeeds reviewApprove')
  cleanup()
})

it('locks the live lead hook in the All fields editor drawer', () => {
  const s = createSampleSeed()
  resetAll({
    ...s,
    content: [{
      ...s.content[0],
      id: 'C-LIVE',
      title: 'Live post',
      approval: 'approved',
      status: 'published',
      leadHook: 'curiosity',
      hookCuriosity: 'Original opening hook',
      targets: [{ platform: 'threads', caption: 'hi', scheduledAt: '2026-11-01T12:00:00.000Z', status: 'sent', bufferPostId: 'bp-1', liveUrl: 'https://example.com/1', error: '' }],
    }],
  })
  render(<ContentStudio />)
  fireEvent.click(screen.getByRole('button', { name: /Show 1 live/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Live post/ }))
  fireEvent.click(screen.getByRole('button', { name: 'All fields' }))
  const dialog = screen.getByRole('dialog')
  const curiosity = within(dialog).getByLabelText('Curiosity') as HTMLTextAreaElement
  expect(curiosity.readOnly).toBe(true)
  cleanup()
})
