'use client'

import { useState } from 'react'
import { Badge, Button, Card, CardTitle, Empty, Field, Input, Notice, Select } from '../components/ui'
import { nowStamp, shortDateTime, today } from '../lib/dates'
import { UNKNOWN } from '../lib/labels'
import { nextId } from '../lib/rules'
import { act, patch, update, upsert, useAppState, useSyncStatus } from '../lib/store'

const CODE = /^[A-Z0-9_-]{3,40}$/

/** One code per video, so every redemption says which video earned it and opens a lead. */
export function Coupons() {
  const s = useAppState()
  const live = useSyncStatus().mode === 'endpoint'
  const blank = { code: '', contentItemId: '', offer: '', percentOff: '' }
  const [f, setF] = useState(blank)
  const [r, setR] = useState({ code: '', customer: '', amount: '', currency: 'USD' })
  const [error, setError] = useState<string | null>(null)
  const code = f.code.trim().toUpperCase()
  const taken = s.coupons.some((c) => c.code === code)
  const title = (id: string) => s.content.find((c) => c.id === id)?.title || id

  const redeem = async () => {
    const coupon = s.coupons.find((c) => c.code === r.code)
    if (!coupon) return
    const amount = r.amount === '' ? UNKNOWN : Number(r.amount)
    if (amount !== UNKNOWN && (!Number.isFinite(amount) || amount < 0)) return setError('Amount must be a non-negative number.')
    if (live) {
      const err = await act('/api/redemptions', { code: coupon.code, customer: r.customer.trim(), amount, currency: r.currency, source: 'Logged by hand' })
      setError(err)
      if (err) return
    } else {
      const leadId = nextId('L', s.leads)
      update((st) => ({
        ...st,
        redemptions: [...st.redemptions, { id: nextId('RD', st.redemptions), couponId: coupon.id, code: coupon.code, contentItemId: coupon.contentItemId, customer: r.customer.trim(), amount: amount as number | 'UNKNOWN', currency: r.currency, at: nowStamp(), source: 'Logged by hand', leadId }],
        leads: [...st.leads, { id: leadId, handle: r.customer.trim(), platform: 'other', type: 'client_inquiry', status: 'new', summary: `Redeemed ${coupon.code}${coupon.offer ? ` (${coupon.offer})` : ''}, ${amount === UNKNOWN ? `amount ${UNKNOWN}` : `${amount} ${r.currency}`}.`, nextStep: 'Follow up on the redemption', source: `Coupon ${coupon.code} · ${coupon.contentItemId}`, revenueEvidence: '', createdAt: today() }],
      }))
      setError(null)
    }
    setR({ ...r, code: '', customer: '', amount: '' })
  }

  return (
    <Card className="mb-5">
      <CardTitle right={<span className="text-xs text-muted">{s.redemptions.length} redeemed</span>}>Coupons by video</CardTitle>
      {s.coupons.length ? (
        <div className="relative overflow-x-auto" role="region" aria-label="Coupons, scroll horizontally for more columns" tabIndex={0}>
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead><tr className="border-b border-fg/30 text-xs">{['Code', 'Video', 'Offer', 'Redeemed', 'Revenue', ''].map((h) => <th key={h || 'action'} scope="col" className="py-2 pr-4 font-normal">{h || <span className="sr-only">Action</span>}</th>)}</tr></thead>
            <tbody>
              {s.coupons.map((c) => {
                const used = s.redemptions.filter((x) => x.couponId === c.id)
                // Currencies are never added together, and an unknown amount is said, not skipped.
                const totals = new Map<string, number>()
                for (const x of used) if (typeof x.amount === 'number') totals.set(x.currency, (totals.get(x.currency) ?? 0) + x.amount)
                const unknown = used.filter((x) => x.amount === UNKNOWN).length
                const revenue = [...[...totals].map(([cur, v]) => `${v.toLocaleString('en-US')} ${cur}`), ...(unknown ? [`${unknown} ${UNKNOWN}`] : [])].join(' + ')
                return (
                  <tr key={c.id} className="border-b border-fg/12 last:border-0">
                    <td className="py-3 pr-4 tracking-wide">{c.code}</td>
                    <td className="max-w-56 truncate py-3 pr-4">{title(c.contentItemId)}</td>
                    <td className="py-3 pr-4 text-xs">{[c.offer, typeof c.percentOff === 'number' && `${c.percentOff}% off`].filter(Boolean).join(', ') || 'None'}</td>
                    <td className="py-3 pr-4 tabular-nums">{used.length}</td>
                    <td className="py-3 pr-4 text-xs tabular-nums">{revenue || 'None'}</td>
                    <td className="py-3 text-right"><Button size="sm" variant="ghost" onClick={() => patch('coupons', c.id, { active: !c.active })}>{c.active ? 'Retire' : 'Bring back'}</Button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No codes yet">Give each video its own code. Create the same code in Stripe, then redemptions land here on their own.</Empty>
      )}

      <form
        className="mt-5 grid items-end gap-3 border-t border-fg/15 pt-5 sm:grid-cols-2 xl:grid-cols-[10rem_1fr_12rem_7rem_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!CODE.test(code) || taken || !f.contentItemId) return
          upsert('coupons', { id: nextId('CO', s.coupons), code, contentItemId: f.contentItemId, offer: f.offer.trim(), percentOff: f.percentOff === '' ? UNKNOWN : Number(f.percentOff), active: true })
          setF(blank)
        }}
      >
        <Field label="New code">{(id) => <Input id={id} value={f.code} aria-invalid={taken} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />}</Field>
        <Field label="Video">{(id) => <Select id={id} options={{ '': 'Choose the video', ...Object.fromEntries(s.content.filter((c) => c.status !== 'killed').map((c) => [c.id, `${c.id} · ${c.title || 'Untitled'}`])) } as Record<string, string>} value={f.contentItemId} onChange={(contentItemId) => setF({ ...f, contentItemId })} />}</Field>
        <Field label="Offer">{(id) => <Input id={id} value={f.offer} onChange={(e) => setF({ ...f, offer: e.target.value })} />}</Field>
        <Field label="% off">{(id) => <Input id={id} type="number" min={0} max={100} value={f.percentOff} onChange={(e) => setF({ ...f, percentOff: e.target.value })} />}</Field>
        <Button type="submit" variant="primary" disabled={!CODE.test(code) || taken || !f.contentItemId}>Add code</Button>
      </form>
      {taken && <p className="mt-2 text-xs">{code} already belongs to a video.</p>}

      {s.redemptions.length > 0 && (
        <ul className="mt-5 divide-y divide-fg/15 border-t border-fg/15 text-sm">
          {[...s.redemptions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20).map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <span className="tracking-wide">{x.code}</span>
              <span className="min-w-0 flex-1 truncate">{x.customer || 'No contact recorded'}</span>
              <span className="text-xs tabular-nums">{x.amount === UNKNOWN ? UNKNOWN : `${x.amount.toLocaleString('en-US')} ${x.currency}`}</span>
              <span className="text-xs text-muted tabular-nums">{shortDateTime(x.at)}</span>
              {x.leadId && <Badge tone="accent">{x.leadId}</Badge>}
            </li>
          ))}
        </ul>
      )}

      {s.coupons.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="w-fit cursor-pointer">Log a redemption by hand</summary>
          <form className="mt-3 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[12rem_1fr_8rem_6rem_auto]" onSubmit={(e) => { e.preventDefault(); void redeem() }}>
            <Field label="Code">{(id) => <Select id={id} options={{ '': 'Choose', ...Object.fromEntries(s.coupons.map((c) => [c.code, c.code])) } as Record<string, string>} value={r.code} onChange={(v) => setR({ ...r, code: v })} />}</Field>
            <Field label="Who (handle or email)">{(id) => <Input id={id} value={r.customer} onChange={(e) => setR({ ...r, customer: e.target.value })} />}</Field>
            <Field label="Amount">{(id) => <Input id={id} type="number" min={0} step="0.01" value={r.amount} placeholder={UNKNOWN} onChange={(e) => setR({ ...r, amount: e.target.value })} />}</Field>
            <Field label="Currency">{(id) => <Input id={id} value={r.currency} maxLength={3} onChange={(e) => setR({ ...r, currency: e.target.value.toUpperCase() })} />}</Field>
            <Button type="submit" disabled={!r.code}>Log it</Button>
          </form>
        </details>
      )}
      {error && <div role="alert" className="mt-3"><Notice tone="danger">{error}</Notice></div>}
    </Card>
  )
}
