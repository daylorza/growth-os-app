'use client'

import { Field, Input } from '../components/ui'
import { CONNECTORS } from '../lib/connectors'
import type { Profile } from '../lib/types'

export function ProfileFields({ value: p, onChange, withHandles = true }: { value: Profile; onChange: (p: Profile) => void; withHandles?: boolean }) {
  const set = (c: Partial<Profile>) => onChange({ ...p, ...c })
  const agent = (role: 'analyst' | 'creative', c: Partial<Profile['agents']['analyst']>) => set({ agents: { ...p.agents, [role]: { ...p.agents[role], ...c } } })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Your name (shown as the approver)">{(id) => <Input id={id} value={p.creatorName} onChange={(e) => set({ creatorName: e.target.value })} />}</Field>
      <Field label="Workspace / brand name" hint="Shown in the header.">{(id) => <Input id={id} value={p.brandName} onChange={(e) => set({ brandName: e.target.value })} />}</Field>
      <Field label="Company (optional)">{(id) => <Input id={id} value={p.company} onChange={(e) => set({ company: e.target.value })} />}</Field>
      <Field label="Anchor project (optional)" hint="The build you'll feature most, e.g. an app or demo.">{(id) => <Input id={id} value={p.projectName} onChange={(e) => set({ projectName: e.target.value })} />}</Field>
      <Field label="Analyst agent name">{(id) => <Input id={id} value={p.agents.analyst.name} onChange={(e) => agent('analyst', { name: e.target.value })} />}</Field>
      <Field label="Creative agent name">{(id) => <Input id={id} value={p.agents.creative.name} onChange={(e) => agent('creative', { name: e.target.value })} />}</Field>
      {withHandles &&
        CONNECTORS.map((c) => (
          <Field key={c.id} label={`${c.name} handle`}>
            {(id) => <Input id={id} placeholder={c.handlePlaceholder} value={p.handles[c.id] ?? ''} onChange={(e) => set({ handles: { ...p.handles, [c.id]: e.target.value } })} />}
          </Field>
        ))}
    </div>
  )
}
