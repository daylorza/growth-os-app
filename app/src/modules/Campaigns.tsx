'use client'

import { autoSendError, campaignDm, STAGGER } from '@growth-os/contracts/dist/src/engine'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, Empty, Field, Input, Notice } from '../components/ui'
import { shortDateTime } from '../lib/dates'
import { ENGAGEMENT_PLATFORM } from '../lib/labels'
import { act, update, useAppState, useSyncStatus } from '../lib/store'
import type { KeywordRule, Resource } from '../lib/types'

/** The auto-send switch. The creator reads the exact DM before it goes on; the server checks it is the same text. */
export function AutoSend({ rule, resource }: { rule: KeywordRule; resource: Resource | null }) {
  const who = useAppState().profile.creatorName
  const agent = useAppState().profile.agents.creative.name
  const live = useSyncStatus().mode === 'endpoint'
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blocked = autoSendError(rule, resource)
  const dm = campaignDm(rule, resource)
  const flip = async (on: boolean) => {
    setBusy(true)
    setError(await act(`/api/keywords/${encodeURIComponent(rule.id)}/auto-delivery`, on ? { on, text: dm } : { on }))
    setBusy(false)
    setReading(false)
  }
  return (
    <section aria-label={`Auto-send for ${rule.keyword}`} className="border-t border-fg/15 pt-4 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">Auto-send</span>
        <Badge tone={rule.autoSend ? 'accent' : 'neutral'}>{rule.autoSend ? `On since ${shortDateTime(rule.autoSendAt ?? '')}` : 'Off'}</Badge>
        <span className="ml-auto">
          {rule.autoSend ? (
            <Button size="sm" variant="danger" disabled={busy} onClick={() => flip(false)}>Switch off</Button>
          ) : (
            <Button size="sm" disabled={!!blocked || !live || busy} aria-expanded={reading} onClick={() => setReading(true)}>Read the DM and switch on</Button>
          )}
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        {blocked && !rule.autoSend ? blocked : !live ? 'Auto-send runs on your Growth OS server, not in this browser-only workspace.' : `${agent} may send this one DM, once per person, only to people who comment ${rule.keyword} on this campaign's posts. Any change here switches it off.`}
      </p>
      {reading && !rule.autoSend && (
        <div className="edge edge-bright mt-3 rounded-2xl bg-fg/5 p-4">
          <p className="text-xs text-muted">Every match gets exactly this. {'{name}'} becomes their handle.</p>
          <p className="my-3 text-sm leading-relaxed whitespace-pre-wrap">{dm}</p>
          <p className="mb-4 text-xs text-muted">On {rule.postUrls?.length} post{rule.postUrls?.length === 1 ? '' : 's'}: {rule.postUrls?.join(', ')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => flip(true)}>I read it. Switch on ({who})</Button>
            <Button size="sm" onClick={() => setReading(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <div role="alert" className="mt-3"><Notice tone="danger">{error}</Notice></div>}
    </section>
  )
}

const RESULT = { issued: 'Permitted, not confirmed', delivered: 'Delivered', not_delivered: 'Not delivered' } as const

/** Every automatic DM: who, when, which post, and the exact words. */
export function DeliveryLog() {
  const log = [...useAppState().deliveries].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
  return (
    <Card className="mt-5">
      <CardTitle right={<span className="text-xs text-muted">{log.length} total</span>}>Automatic DM log</CardTitle>
      {log.length ? (
        <ul className="divide-y divide-fg/15 text-sm">
          {log.slice(0, 50).map((d) => (
            <li key={d.id} className="py-3">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="min-w-32">{d.recipient}</span>
                  <span className="text-xs">{d.keyword}, {ENGAGEMENT_PLATFORM[d.platform]}</span>
                  <span className="text-xs text-muted tabular-nums">{shortDateTime(d.issuedAt)}</span>
                  <span className="ml-auto"><Badge tone={d.status === 'delivered' ? 'ok' : 'warn'}>{RESULT[d.status]}</Badge></span>
                </summary>
                <p className="mt-3 text-sm whitespace-pre-wrap">{d.text}</p>
                <p className="mt-2 text-xs break-all text-muted">Post: {d.postUrl}{d.note ? `. ${d.note}` : ''}</p>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No automatic DMs yet" />
      )}
    </Card>
  )
}

/** What discovery looks for, and how fast replies go out. */
export function ReplySettings() {
  const { settings, profile } = useAppState()
  const [term, setTerm] = useState('')
  const terms = settings.searchTerms ?? []
  const set = (x: Partial<typeof settings>) => update((s) => ({ ...s, settings: { ...s.settings, ...x } }))
  const number = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)))
  return (
    <Card className="mt-5">
      <CardTitle>Reply targets</CardTitle>
      <p className="mb-4 max-w-2xl text-sm leading-relaxed">Each day {profile.agents.creative.name} searches Threads for these, skips everyone you were ever in touch with, and drafts replies for you to approve.</p>
      <ul className="mb-4 flex flex-wrap gap-2">
        {terms.map((t) => (
          <li key={t}><button type="button" aria-label={`Remove search term ${t}`} title="Remove" onClick={() => set({ searchTerms: terms.filter((x) => x !== t) })} className="min-h-8 rounded-full px-3.5 text-xs ring-1 ring-inset ring-fg/45 hover:bg-fg/8">{t} <span aria-hidden>×</span></button></li>
        ))}
        {!terms.length && <li className="text-sm text-muted">No search terms yet, so nothing is searched.</li>}
      </ul>
      <form
        className="mb-5 flex max-w-lg gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const t = term.trim()
          if (t && !terms.includes(t)) set({ searchTerms: [...terms, t] })
          setTerm('')
        }}
      >
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. applied to 100 jobs" aria-label="New search term" maxLength={100} />
        <Button type="submit" disabled={!term.trim() || terms.length >= 20}>Add</Button>
      </form>
      <div className="grid max-w-lg gap-4 sm:grid-cols-2">
        <Field label="Minutes between replies">{(id) => <Input id={id} type="number" min={5} max={1440} defaultValue={settings.replyGapMinutes ?? STAGGER.gapMinutes} onBlur={(e) => { const v = number(e.target.value, 5, 1440); e.target.value = String(v); set({ replyGapMinutes: v }) }} />}</Field>
        <Field label="Most replies in 24 hours">{(id) => <Input id={id} type="number" min={1} max={50} defaultValue={settings.replyDailyCap ?? STAGGER.dailyCap} onBlur={(e) => { const v = number(e.target.value, 1, 50); e.target.value = String(v); set({ replyDailyCap: v }) }} />}</Field>
      </div>
    </Card>
  )
}
