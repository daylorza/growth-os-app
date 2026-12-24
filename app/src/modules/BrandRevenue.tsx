'use client'

import Link from 'next/link'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, ConfirmButton, Drawer, Empty, Field, Input, Mono, Notice, PageHeader, Select, Stat, Textarea } from '../components/ui'
import { today } from '../lib/dates'
import { ENGAGEMENT_PLATFORM, LEAD_STATUS, LEAD_TYPE, UNKNOWN } from '../lib/labels'
import { nextId } from '../lib/rules'
import { getState, patch, refresh, remove, upsert, useAppState, useSnapshotDate, useSyncStatus } from '../lib/store'
import { send } from '../lib/remote'
import type { Lead, LeadStatus } from '../lib/types'

const COLUMNS: LeadStatus[] = ['new', 'day_reviewing', 'discovery_call', 'won', 'parked', 'lost']

export default function BrandRevenue() {
  const s = useAppState()
  const [openId, setOpenId] = useState<string | null>(null)
  const open = s.leads.find((l) => l.id === openId)
  const qualified = s.leads.filter((l) => l.type === 'client_inquiry' && l.status !== 'lost').length
  const calls = s.leads.filter((l) => l.status === 'discovery_call' || l.status === 'won').length
  const asOf = useSnapshotDate()

  const create = () => {
    const id = nextId('L', s.leads)
    upsert('leads', { id, handle: '', platform: 'tiktok', type: 'client_inquiry', status: 'new', summary: '', nextStep: '', source: 'Manual', revenueEvidence: '', createdAt: today() })
    setOpenId(id)
  }

  return (
    <>
      <PageHeader eyebrow="Brand & Revenue" title={`${s.profile.company || 'Brand'} leads and partnerships`} right={<Button variant="primary" onClick={create}><Plus size={16} /> New lead</Button>}>
        Relationships first. {s.profile.creatorName} handles every reply to a lead. No prices, contracts or delivery promises without {s.profile.creatorName}.
      </PageHeader>

      <CouponLedger onOpen={setOpenId}/>
      {s.leads.length > 0 && <>
      {asOf && <div className="grid gap-4 sm:grid-cols-2">
        <Stat label="Open or won inquiries" value={qualified} note={`Lead snapshot / ${asOf}`} />
        <Stat label="Discovery or won" value={calls} note={`Lead snapshot / ${asOf}`} />
      </div>}

      <div className="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {COLUMNS.filter(col => s.leads.some(l => l.status === col)).map((col) => {
          const items = s.leads.filter((l) => l.status === col)
          return (
            <div key={col} className="rounded-2xl border border-ink-600 bg-ink-900 p-3">
              <div className="mb-3 flex items-center justify-between text-xs text-muted">
                <span>{LEAD_STATUS[col]}</span>
              </div>
              <div className="flex flex-col gap-2">
                {items.map((l) => (
                  <button key={l.id} onClick={() => setOpenId(l.id)} className="rounded-xl border border-ink-600 bg-ink-800 p-3 text-left text-sm hover:border-accent/40">
                    <div className="flex items-center gap-2"><Mono>{l.id}</Mono><Badge tone="accent">{LEAD_TYPE[l.type]}</Badge></div>
                    <div className="mt-1.5 truncate">{l.handle ? `@${l.handle.replace(/^@/, '')}` : l.couponCode || 'Unnamed'}</div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted">{l.summary || '—'}</div>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
      </>}
      {s.leads.length === 0 && (
        <div className="mt-4"><Empty title="No leads yet">Flag client inquiries and collaborations from the Engagement Hub, or add one here.</Empty></div>
      )}

      <Card className="mt-4">
        <CardTitle right={<Link href="/settings" className="text-xs text-accent">Edit in brief</Link>}>Approved offers and resources</CardTitle>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          {([['offers', 'Offers'], ['landingPage', 'Landing page'], ['contactRoute', 'Contact route']] as const).map(([k, label]) => (
            <div key={k}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className={s.brief[k].value === UNKNOWN ? 'text-warn' : ''}>{s.brief[k].value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-faint">Disclose sponsorships and affiliations as platform rules require. Never imply a partnership that does not exist.</p>
      </Card>

      {open && <LeadDrawer lead={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

function CouponLedger({ onOpen }: { onOpen: (id: string) => void }) {
  const s = useAppState()
  const [video, select] = useState('')
  const [code, edit] = useState('')
  const [receipt, setReceipt] = useState('')
  const [checking, check] = useState(false)
  const [message, report] = useState('')
  const sync = useSyncStatus()
  const item = s.content.find(c => c.id === video)
  const taken = s.content.some(c => c.id !== video && c.couponCode === code)
  const known = s.leads.some(l => l.checkoutId === receipt)
  const leads = s.leads.filter(l => l.checkoutId && l.contentItemId === video)
  return <Card className="mb-5">
    <CardTitle>Video coupons / audit checkout</CardTitle>
    <p className="mb-4 text-sm">Match a video to a Stripe promotion. A paid checkout verifies redemption, not revenue amount.</p>
    <div className="grid items-end gap-3 md:grid-cols-[1fr_12rem_auto]">
      <Field label="Source video">{id => <Select id={id} value={video} options={{ '': 'Choose a video', ...Object.fromEntries(s.content.map(c => [c.id, `${c.id} / ${c.title}`])) }}
        onChange={value => { select(value); edit(s.content.find(c => c.id === value)?.couponCode ?? ''); setReceipt('') }}/>}</Field>
      <Field label="Promotion code">{id => <Input id={id} readOnly={!!leads.length} maxLength={40} value={code} onChange={e => edit(e.target.value.trim().toUpperCase())}/>}</Field>
      <Button disabled={!item || taken || !!leads.length || !/^[A-Z0-9_-]+$/.test(code)} onClick={() => patch('content', video, { couponCode: code })}>Assign code</Button>
    </div>
    {taken && <Notice>This code already belongs to another video.</Notice>}
    {item?.couponCode && <details className="mt-4 text-sm">
      <summary>Verify checkout for {item.couponCode}</summary>
      {sync.mode !== 'endpoint' ? <p>Stripe verification requires a connected host.</p> :
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={async e => {
        e.preventDefault()
        if (known || !/^cs_live_[a-zA-Z0-9]{1,200}$/.test(receipt)) return
        check(true)
        report('')
        try {
          await send({ method: 'POST', path: '/api/leads', body: { checkoutId: receipt, contentItemId: video, couponCode: item.couponCode } })
          await refresh()
          const lead = getState().leads.find(l => l.checkoutId === receipt)
          setReceipt('')
          if (lead) onOpen(lead.id)
          else report('Checkout verified. Refresh to see the saved lead.')
        } catch (err) { report((err as Error).message) }
        finally { check(false) }
      }}>
        <Field label="Paid Checkout session ID">{id => <Input id={id} required pattern="cs_live_[a-zA-Z0-9]+" value={receipt} onChange={e => setReceipt(e.target.value.trim())}/>}</Field>
        <Button type="submit" disabled={!receipt || known || checking || sync.pending}>{known ? 'Already recorded' : 'Verify with Stripe'}</Button>
        {message && <Notice>{message}</Notice>}
      </form>}
    </details>}
    {s.content.filter(c => c.couponCode).map(c => <div key={c.id} className="mt-3 flex flex-wrap gap-3 border-t border-ink-600 pt-3 text-sm">
      <button onClick={() => { select(c.id); edit(c.couponCode!); setReceipt('') }}>{c.couponCode} / {c.title}</button>
      {s.leads.filter(l => l.contentItemId === c.id && l.checkoutId).map(l => <button key={l.id} onClick={() => onOpen(l.id)}>Stripe Checkout / recorded {l.createdAt}</button>)}
    </div>)}
  </Card>
}

function LeadDrawer({ lead: l, onClose }: { lead: Lead; onClose: () => void }) {
  const set = (c: Partial<Lead>) => patch('leads', l.id, c)
  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="flex items-center gap-2"><Mono>{l.id}</Mono> Lead</span>}
      footer={
        !l.checkoutId && <ConfirmButton variant="danger" className="ml-auto" message={`Delete ${l.id}?`} onConfirm={() => { remove('leads', l.id); onClose() }}>
          <Trash2 size={14} /> Delete
        </ConfirmButton>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {l.checkoutId && <div className="sm:col-span-2 break-all text-sm">{l.contentItemId} / {l.couponCode} / {l.checkoutId} / {l.createdAt}</div>}
        <Field label="Public handle">{(id) => <Input id={id} value={l.handle} onChange={(e) => set({ handle: e.target.value })} />}</Field>
        <Field label="Platform">{(id) => <Select id={id} options={{ ...ENGAGEMENT_PLATFORM, other: 'Other' }} value={l.platform} onChange={(platform) => set({ platform })} />}</Field>
        <Field label="Type">{(id) => <Select id={id} options={LEAD_TYPE} value={l.type} onChange={(type) => set({ type })} />}</Field>
        <Field label="Stage">{(id) => <Select id={id} options={LEAD_STATUS} value={l.status} onChange={(status) => set({ status })} />}</Field>
        <Field label="What they need" className="sm:col-span-2">{(id) => <Textarea id={id} value={l.summary} onChange={(e) => set({ summary: e.target.value })} />}</Field>
        <Field label="Next step (owner)" className="sm:col-span-2">{(id) => <Input id={id} value={l.nextStep} onChange={(e) => set({ nextStep: e.target.value })} />}</Field>
        {!l.checkoutId && <Field label="Source">{(id) => <Input id={id} value={l.source} onChange={(e) => set({ source: e.target.value })} />}</Field>}
        <div className="sm:col-span-2">
          <Notice tone="neutral">Keep minimal information. No private client details, contracts or contact data beyond a public handle.</Notice>
        </div>
      </div>
    </Drawer>
  )
}
