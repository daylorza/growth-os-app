'use client'

import Link from 'next/link'
import { Plus, Receipt, Tag, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, ConfirmButton, CopyButton, Drawer, Empty, Field, Input, Mono, Notice, PageHeader, Select, Stat, Textarea } from '../components/ui'
import { nowStamp, shortDateTime, today } from '../lib/dates'
import { ENGAGEMENT_PLATFORM, LEAD_STATUS, LEAD_TYPE, UNKNOWN } from '../lib/labels'
import { nextId } from '../lib/rules'
import { patch, remove, upsert, useAppState } from '../lib/store'
import type { Coupon, Lead, LeadStatus } from '../lib/types'

const COLUMNS: LeadStatus[] = ['new', 'day_reviewing', 'discovery_call', 'won', 'parked', 'lost']

export default function BrandRevenue() {
  const s = useAppState()
  const [openId, setOpenId] = useState<string | null>(null)
  const open = s.leads.find((l) => l.id === openId)
  const qualified = s.leads.filter((l) => l.type === 'client_inquiry' && l.status !== 'lost').length
  const calls = s.leads.filter((l) => l.status === 'discovery_call' || l.status === 'won').length
  const evidenced = s.leads.filter((l) => l.attributedRevenue && l.revenueEvidence.trim())
  const revenue = evidenced.reduce((n, l) => n + (l.attributedRevenue ?? 0), 0)
  const coupons = s.coupons ?? []
  const redemptions = s.couponRedemptions ?? []

  const create = () => {
    const id = nextId('L', s.leads)
    upsert('leads', { id, handle: '', platform: 'tiktok', type: 'client_inquiry', status: 'new', summary: '', nextStep: '', source: 'Manual', revenueEvidence: '', createdAt: today() })
    setOpenId(id)
  }

  return (
    <>
      <PageHeader
        eyebrow="Growth Loop // Coupons & Leads"
        title={`${s.profile.company || 'Brand'} coupons, Stripe redemptions & leads`}
        right={<Button variant="primary" onClick={create}><Plus size={16} /> New lead</Button>}
      >
        Per-video coupon codes (e.g. REVAMP series 50% off AI Audit) automatically turn Stripe redemptions into follow-up leads. {s.profile.creatorName} approves every client conversation.
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Qualified inquiries" value={qualified} />
        <Stat label="Discovery calls" value={calls} />
        <Stat label="Coupon redemptions" value={redemptions.length} note={`${coupons.filter((c) => c.active).length} active video codes`} />
        <Stat label="Attributed revenue" value={evidenced.length ? `$${revenue.toLocaleString('en-US')}` : <span className="text-2xl text-muted">None yet</span>} note="Counted only with Stripe / invoice evidence" />
      </div>

      <CouponsSection coupons={coupons} redemptions={redemptions} onOpenLead={setOpenId} />

      <div className="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {COLUMNS.map((col) => {
          const items = s.leads.filter((l) => l.status === col)
          return (
            <div key={col} className="glass-panel rounded-3xl p-3">
              <div className="mb-3 flex items-center justify-between px-1 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">
                <span>{LEAD_STATUS[col]}</span>
                <span className="tabular-nums">{items.length}</span>
              </div>
              <div className="flex flex-col gap-2">
                {items.map((l) => (
                  <button key={l.id} onClick={() => setOpenId(l.id)} className="glass-inset rounded-2xl p-3 text-left text-sm transition-colors hover:bg-white/80">
                    <div className="flex items-center gap-2"><Mono>{l.id}</Mono><Badge tone="accent">{LEAD_TYPE[l.type]}</Badge></div>
                    <div className="mt-1.5 truncate font-medium">{l.handle ? `@${l.handle.replace(/^@/, '')}` : 'Unnamed'}</div>
                    <div className="mt-1 line-clamp-2 text-xs text-muted">{l.summary || '—'}</div>
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
      {s.leads.length === 0 && (
        <div className="mt-4"><Empty title="No leads yet">Redeem a per-video coupon, flag a client inquiry from Inbox, or add one here.</Empty></div>
      )}

      <Card className="mt-4">
        <CardTitle right={<Link href="/settings" className="text-xs text-accent underline">Edit in brief</Link>}>Approved offers and resources</CardTitle>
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

function CouponsSection({
  coupons,
  redemptions,
  onOpenLead,
}: {
  coupons: Coupon[]
  redemptions: ReturnType<typeof useAppState>['couponRedemptions']
  onOpenLead: (id: string) => void
}) {
  const s = useAppState()
  const [f, setF] = useState({ code: '', series: 'REVAMP', contentItemId: '', offerName: 'AI Audit', discountPct: 50, stripePromoCodeId: '' })
  const [rForm, setRForm] = useState({ code: coupons[0]?.code ?? '', customerHandle: '', amountPaid: '', stripeSessionId: '' })
  const [msg, setMsg] = useState<string | null>(null)

  const addCoupon = () => {
    const code = f.code.trim().toUpperCase()
    if (!code || !f.offerName.trim()) return
    upsert('coupons', {
      id: nextId('CP', coupons),
      code,
      series: f.series.trim(),
      contentItemId: f.contentItemId,
      offerName: f.offerName.trim(),
      discountPct: Math.min(100, Math.max(1, Number(f.discountPct) || 50)),
      stripeCouponId: '',
      stripePromoCodeId: f.stripePromoCodeId.trim(),
      active: true,
      redemptionCount: 0,
      createdAt: today(),
    })
    if (f.contentItemId) patch('content', f.contentItemId, { couponCode: code })
    setF({ ...f, code: '', stripePromoCodeId: '' })
  }

  const logRedemption = () => {
    const code = rForm.code.trim().toUpperCase()
    const coupon = coupons.find((c) => c.code.toUpperCase() === code)
    if (!coupon || !rForm.customerHandle.trim()) {
      setMsg('Pick an existing coupon code and enter the customer handle or name.')
      return
    }
    const leadId = nextId('L', s.leads)
    const session = rForm.stripeSessionId.trim()
    const paid = rForm.amountPaid !== '' ? Number(rForm.amountPaid) : undefined
    upsert('leads', {
      id: leadId,
      handle: rForm.customerHandle.trim(),
      platform: 'other',
      type: 'client_inquiry',
      status: 'new',
      summary: `Redeemed ${coupon.code} (${coupon.discountPct}% off ${coupon.offerName})${coupon.contentItemId ? ` from video ${coupon.contentItemId}` : ''}.`,
      nextStep: 'Follow up on audit checkout and onboarding',
      source: `Coupon ${coupon.code}${coupon.contentItemId ? ` · ${coupon.contentItemId}` : ''}`,
      ...(paid !== undefined && session ? { attributedRevenue: paid } : {}),
      revenueEvidence: session ? `Stripe session ${session}` : '',
      createdAt: today(),
    })
    upsert('couponRedemptions', {
      id: nextId('CR', redemptions),
      couponId: coupon.id,
      code: coupon.code,
      contentItemId: coupon.contentItemId,
      customerHandle: rForm.customerHandle.trim(),
      stripeSessionId: session,
      ...(paid !== undefined ? { amountPaid: paid } : {}),
      currency: 'usd',
      redeemedAt: nowStamp(),
      leadId,
      source: session ? 'stripe_webhook' : 'manual',
    })
    patch('coupons', coupon.id, { redemptionCount: (coupon.redemptionCount ?? 0) + 1 })
    setRForm({ ...rForm, customerHandle: '', amountPaid: '', stripeSessionId: '' })
    setMsg(`Logged ${coupon.code} redemption and automatically created follow-up lead ${leadId}.`)
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
      <Card>
        <CardTitle icon={<Tag size={17} strokeWidth={1.6} />} right={<Badge tone="accent">Stripe Checkout Ready</Badge>}>
          Per-Video Coupon Codes
        </CardTitle>
        <p className="mb-4 text-xs text-muted">
          Drop one unique code per video (revealed at the end of the clip). Stripe checkout webhooks hit <Mono>POST /api/webhooks/stripe-checkout</Mono> and create a lead automatically.
        </p>

        <form
          className="glass-inset mb-4 grid gap-3 rounded-2xl p-3.5 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault()
            addCoupon()
          }}
        >
          <Field label="Coupon code">{(id) => <Input id={id} placeholder="REVAMP02" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />}</Field>
          <Field label="Series">{(id) => <Input id={id} placeholder="REVAMP" value={f.series} onChange={(e) => setF({ ...f, series: e.target.value })} />}</Field>
          <Field label="Video / brief">
            {(id) => (
              <Select
                id={id}
                options={{ '': 'Unlinked', ...Object.fromEntries(s.content.map((c) => [c.id, `${c.id} · ${c.title.slice(0, 32) || 'Untitled'}`])) }}
                value={f.contentItemId}
                onChange={(contentItemId) => setF({ ...f, contentItemId })}
              />
            )}
          </Field>
          <Field label="Offer">{(id) => <Input id={id} value={f.offerName} onChange={(e) => setF({ ...f, offerName: e.target.value })} />}</Field>
          <Field label="Discount %">{(id) => <Input id={id} type="number" min={1} max={100} value={f.discountPct} onChange={(e) => setF({ ...f, discountPct: Number(e.target.value) })} />}</Field>
          <Field label="Stripe Promo ID (opt.)">{(id) => <Input id={id} placeholder="promo_..." value={f.stripePromoCodeId} onChange={(e) => setF({ ...f, stripePromoCodeId: e.target.value })} />}</Field>
          <div className="sm:col-span-3 flex justify-end">
            <Button type="submit" size="sm" variant="primary" disabled={!f.code.trim() || !f.offerName.trim()}>
              <Plus size={13} /> Add video coupon
            </Button>
          </div>
        </form>

        {coupons.length === 0 ? (
          <Empty title="No coupon codes yet">Create a code per video so every Stripe redemption attributes back to the exact clip.</Empty>
        ) : (
          <div className="flex flex-col gap-2">
            {coupons.map((c) => {
              const video = s.content.find((x) => x.id === c.contentItemId)
              return (
                <div key={c.id} className="glass-inset flex flex-wrap items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs">
                  <span className="font-mono text-sm font-semibold text-accent">{c.code}</span>
                  <Badge tone={c.active ? 'ok' : 'neutral'}>{c.discountPct}% off · {c.offerName}</Badge>
                  {video && <span className="truncate text-muted">{video.id} · {video.title}</span>}
                  <span className="ml-auto font-medium tabular-nums">{c.redemptionCount} redeemed</span>
                  <CopyButton text={c.code} label="Copy code" />
                  <ConfirmButton size="sm" variant="ghost" message={`Delete coupon ${c.code}?`} onConfirm={() => remove('coupons', c.id)}>
                    <Trash2 size={13} />
                  </ConfirmButton>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardTitle icon={<Receipt size={17} strokeWidth={1.6} />}>Redemptions → Follow-Up Leads</CardTitle>
        {msg && <div className="mb-3"><Notice tone="ok">{msg}</Notice></div>}
        <form
          className="glass-inset mb-4 grid gap-3 rounded-2xl p-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            logRedemption()
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Coupon code">
              {(id) => (
                <Select
                  id={id}
                  options={{ '': 'Choose code', ...Object.fromEntries(coupons.map((c) => [c.code, `${c.code} (${c.discountPct}% off)`])) }}
                  value={rForm.code}
                  onChange={(code) => setRForm({ ...rForm, code })}
                />
              )}
            </Field>
            <Field label="Customer handle / name">{(id) => <Input id={id} placeholder="@client_handle" value={rForm.customerHandle} onChange={(e) => setRForm({ ...rForm, customerHandle: e.target.value })} />}</Field>
            <Field label="Amount paid ($)">{(id) => <Input id={id} type="number" min={0} placeholder="250" value={rForm.amountPaid} onChange={(e) => setRForm({ ...rForm, amountPaid: e.target.value })} />}</Field>
            <Field label="Stripe session ID (evidence)">{(id) => <Input id={id} placeholder="cs_live_..." value={rForm.stripeSessionId} onChange={(e) => setRForm({ ...rForm, stripeSessionId: e.target.value })} />}</Field>
          </div>
          <Button type="submit" size="sm" variant="primary" disabled={!rForm.code || !rForm.customerHandle.trim()}>
            Log redemption &amp; create lead
          </Button>
        </form>

        {redemptions.length === 0 ? (
          <Empty title="No redemptions logged yet">Redemptions from Stripe checkout or manual logging appear here with their linked lead.</Empty>
        ) : (
          <ul className="flex flex-col gap-2 text-xs">
            {redemptions.map((r) => (
              <li key={r.id} className="glass-inset flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2">
                <Badge tone="accent">{r.code}</Badge>
                <span className="font-medium">{r.customerHandle}</span>
                {r.amountPaid != null && <span className="tabular-nums text-ok">${r.amountPaid}</span>}
                <span className="text-muted">{shortDateTime(r.redeemedAt)}</span>
                <button type="button" onClick={() => onOpenLead(r.leadId)} className="ml-auto text-accent underline">
                  Lead {r.leadId}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function LeadDrawer({ lead: l, onClose }: { lead: Lead; onClose: () => void }) {
  const set = (c: Partial<Lead>) => patch('leads', l.id, c)
  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="flex items-center gap-2"><Mono>{l.id}</Mono> Lead</span>}
      footer={
        <ConfirmButton variant="danger" className="ml-auto" message={`Delete ${l.id}?`} onConfirm={() => { remove('leads', l.id); onClose() }}>
          <Trash2 size={14} /> Delete
        </ConfirmButton>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Public handle">{(id) => <Input id={id} value={l.handle} onChange={(e) => set({ handle: e.target.value })} />}</Field>
        <Field label="Platform">{(id) => <Select id={id} options={{ ...ENGAGEMENT_PLATFORM, other: 'Other' }} value={l.platform} onChange={(platform) => set({ platform })} />}</Field>
        <Field label="Type">{(id) => <Select id={id} options={LEAD_TYPE} value={l.type} onChange={(type) => set({ type })} />}</Field>
        <Field label="Stage">{(id) => <Select id={id} options={LEAD_STATUS} value={l.status} onChange={(status) => set({ status })} />}</Field>
        <Field label="What they need" className="sm:col-span-2">{(id) => <Textarea id={id} value={l.summary} onChange={(e) => set({ summary: e.target.value })} />}</Field>
        <Field label="Next step (owner)" className="sm:col-span-2">{(id) => <Input id={id} value={l.nextStep} onChange={(e) => set({ nextStep: e.target.value })} />}</Field>
        <Field label="Source">{(id) => <Input id={id} value={l.source} onChange={(e) => set({ source: e.target.value })} />}</Field>
        <Field label="Attributed revenue ($)">
          {(id) => <Input id={id} type="number" min={0} value={l.attributedRevenue ?? ''} onChange={(e) => set({ attributedRevenue: e.target.value === '' ? undefined : Number(e.target.value) })} />}
        </Field>
        <Field label="Revenue evidence" hint="Required for revenue to count. e.g. Stripe session ID, invoice ID, signed SOW." className="sm:col-span-2">
          {(id) => <Input id={id} value={l.revenueEvidence} onChange={(e) => set({ revenueEvidence: e.target.value })} />}
        </Field>
        {l.attributedRevenue != null && !l.revenueEvidence.trim() && (
          <div className="sm:col-span-2"><Notice>Revenue without evidence is not counted.</Notice></div>
        )}
        <div className="sm:col-span-2">
          <Notice tone="neutral">Keep minimal information. No private client details, contracts or contact data beyond a public handle.</Notice>
        </div>
      </div>
    </Drawer>
  )
}
