'use client'

import { Building2, Lock, Plus, Sliders, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge, Button, Card, CardTitle, Checkbox, ConfirmButton, Empty, Field, Input, Mono, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { BRIEF_FIELDS, TENANT_INDUSTRY_LABEL, UNKNOWN, withProject } from '../lib/labels'
import { hasPrivateWorkspace } from '../lib/private'
import { enterSampleMode, exitSampleMode, exportJSON, importJSON, remove, resetAll, update, upsert, useAppState, useSyncStatus } from '../lib/store'
import type { BriefKey, IntegrationState, Profile, Settings as SettingsT, TenantConfig, TenantIndustry } from '../lib/types'
import ConnectorsCard from './Connectors'
import { ProfileFields } from './Setup'

const PERMISSIONS = [
  'Publish posts on their own',
  'Send public replies',
  'Send DMs or follow-ups (unless creator enables per-campaign auto-send)',
  'Delete, hide or block',
  'Send reminders',
  'Partner outreach or commitments',
]

const looksLikeSecret = (v: string) =>
  /\b(password|passcode|pwd|2fa|otp|auth(entication)? code|verification code)\b/i.test(v) || /(^|\s)\d{6}(\s|$)/.test(v)

const TENANT_TEMPLATES: Record<'med_spa' | 'realtor_team', Omit<TenantConfig, 'createdAt'>> = {
  med_spa: {
    id: 'glow-medspa',
    name: 'Glow Aesthetics Med Spa',
    industry: 'med_spa',
    dbName: 'growth_os_glow_medspa',
    active: true,
    profile: {
      creatorName: 'Dr. Elena',
      brandName: 'GLOW_MEDSPA',
      company: 'Glow Aesthetics',
      projectName: 'Skin Consult Funnel',
      handles: { tiktok: '@glowmedspa', threads: '@glowmedspa', instagram: '@glowmedspa' },
      agents: { analyst: { name: 'Analyst', role: 'Analytics & Insights' }, creative: { name: 'Creative', role: 'Scripts & Replies' } },
      sample: false,
    },
    approvalGate: { requireCreatorApproval: true, bufferOrganizationId: '', bufferChannels: {}, allowKeywordAutoSend: false },
    discoveryQueries: ['looking for a good med spa', 'hydrafacial worth it', 'botox first time nervous'],
  },
  realtor_team: {
    id: 'summit-realty',
    name: 'Summit Realty Group',
    industry: 'realtor_team',
    dbName: 'growth_os_summit_realty',
    active: true,
    profile: {
      creatorName: 'Marcus',
      brandName: 'SUMMIT_REALTY',
      company: 'Summit Realty Group',
      projectName: 'Buyer Relocation Guide',
      handles: { tiktok: '@summitrealty', threads: '@summitrealty', instagram: '@summitrealty' },
      agents: { analyst: { name: 'Analyst', role: 'Market Analytics' }, creative: { name: 'Creative', role: 'Listing Content & Replies' } },
      sample: false,
    },
    approvalGate: { requireCreatorApproval: true, bufferOrganizationId: '', bufferChannels: {}, allowKeywordAutoSend: false },
    discoveryQueries: ['first time home buyer overwhelmed', 'moving to town realtor recs', 'mortgage rates waiting'],
  },
}

export default function Settings() {
  const s = useAppState()
  const sync = useSyncStatus()
  const fileRef = useRef<HTMLInputElement>(null)
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const [pendingImport, setPendingImport] = useState<File | null>(null)
  const [queriesDraft, setQueriesDraft] = useState((s.settings.discoveryQueries ?? ['applied to 100 jobs', 'ai workflow automation', 'building in public']).join('\n'))
  const setBrief = (k: BriefKey, c: Partial<{ value: string; verified: boolean }>) =>
    update((st) => ({ ...st, brief: { ...st.brief, [k]: { ...st.brief[k], ...c } } }))
  const setSettings = (c: Partial<SettingsT>) => update((st) => ({ ...st, settings: { ...st.settings, ...c } }))
  const groups = [...new Set(BRIEF_FIELDS.map((f) => f.group))]
  const unknown = BRIEF_FIELDS.filter((f) => s.brief[f.key].value.trim() === UNKNOWN).length
  const live = sync.mode === 'endpoint' || sync.mode === 'offline'

  return (
    <>
      <PageHeader eyebrow="06 / Settings & Integrations" title="Accounts, Buffer gate, reply engine & client tenants">
        The approved brief is the source of truth for both agents. Blank is never permission to invent: unknown stays UNKNOWN.
      </PageHeader>

      <Notice tone="danger">Never enter passwords, two-factor codes or authentication codes anywhere in this dashboard. Secrets live only in host env files.</Notice>

      <HostAutomationsCard setSettings={setSettings} />

      <Card className="mt-4">
        <CardTitle right={s.profile.sample ? <Badge tone="warn">SAMPLE MODE ACTIVE</Badge> : <Badge>Real workspace</Badge>}>Workspace profile &amp; Sample Mode</CardTitle>
        <div className="glass-inset mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs">
          <div>
            <div className="font-medium text-fg">Sample preview mode</div>
            <div className="text-muted">Off by default. Sample mode never mixes with real data and marks the whole viewport chrome as SAMPLE.</div>
          </div>
          {s.profile.sample ? (
            <Button size="sm" variant="primary" onClick={() => exitSampleMode()}>Exit Sample Mode</Button>
          ) : (
            <Button size="sm" onClick={() => enterSampleMode()}>Preview Sample Mode</Button>
          )}
        </div>
        <ProfileFields value={s.profile} withHandles={false} onChange={(profile: Profile) => update((st) => ({ ...st, profile }))} />
      </Card>

      <ConnectorsCard />

      <Card className="mt-4">
        <CardTitle>Reply Engine &amp; Stagger Queue Defaults</CardTitle>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Threads discovery search terms" hint="One search term per line. Used for daily target discovery." className="sm:col-span-3">
            {(id) => (
              <Textarea
                id={id}
                rows={3}
                value={queriesDraft}
                onChange={(e) => setQueriesDraft(e.target.value)}
                onBlur={() => setSettings({ discoveryQueries: queriesDraft.split('\n').map((x) => x.trim()).filter(Boolean) })}
              />
            )}
          </Field>
          <Field label="Stagger batch size" hint="Max replies per paced window.">
            {(id) => <Input id={id} type="number" min={1} max={10} value={s.settings.staggerBatchSize ?? 3} onChange={(e) => setSettings({ staggerBatchSize: Math.max(1, Number(e.target.value)) })} />}
          </Field>
          <Field label="Stagger interval (minutes)" hint="Gap between batches so replies never burst.">
            {(id) => <Input id={id} type="number" min={5} max={240} value={s.settings.staggerIntervalMinutes ?? 45} onChange={(e) => setSettings({ staggerIntervalMinutes: Math.max(5, Number(e.target.value)) })} />}
          </Field>
        </div>
      </Card>

      <TenantsCard />

      <Card className="mt-4">
        <CardTitle right={<Badge tone={unknown ? 'warn' : 'ok'}>{unknown} UNKNOWN</Badge>}>Approved brief</CardTitle>
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <fieldset key={g} className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-3 text-xs font-medium tracking-[0.16em] text-accent uppercase">{withProject(g, s.profile.projectName)}</legend>
              {BRIEF_FIELDS.filter((f) => f.group === g).map((f) => {
                const v = s.brief[f.key]
                return (
                  <Field
                    key={f.key}
                    label={withProject(f.label, s.profile.projectName)}
                    className={f.multiline ? 'sm:col-span-2' : undefined}
                    hint={
                      <span className="flex flex-wrap items-center gap-3">
                        <Checkbox checked={v.verified} onChange={(verified) => setBrief(f.key, { verified })} label={`Verified by ${s.profile.creatorName}`} strike={false} />
                        {v.value !== UNKNOWN && (
                          <button className="text-faint hover:text-fg" onClick={() => setBrief(f.key, { value: UNKNOWN, verified: false })}>Mark UNKNOWN</button>
                        )}
                        {looksLikeSecret(v.value) && <span className="text-danger">This looks like a password or code. Remove it.</span>}
                      </span>
                    }
                  >
                    {(id) =>
                      f.multiline ? (
                        <Textarea id={id} rows={2} value={v.value} onChange={(e) => setBrief(f.key, { value: e.target.value })} className={v.value === UNKNOWN ? 'text-warn' : ''} />
                      ) : (
                        <Input id={id} value={v.value} onChange={(e) => setBrief(f.key, { value: e.target.value })} className={v.value === UNKNOWN ? 'text-warn' : ''} />
                      )
                    }
                  </Field>
                )
              })}
            </fieldset>
          ))}
        </div>
      </Card>

      <Card className="mt-4">
        <CardTitle>Campaign</CardTitle>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="30-day campaign start">{(id) => <Input id={id} type="date" value={s.settings.campaignStart} onChange={(e) => e.target.value && setSettings({ campaignStart: e.target.value })} />}</Field>
          <Field label="TikTok follower milestone">{(id) => <Input id={id} type="number" min={1} value={s.settings.tiktokGoal} onChange={(e) => setSettings({ tiktokGoal: Math.max(1, Number(e.target.value)) })} />}</Field>
          <Field label="Weekly TikTok target" hint="Test target. Lower it if capacity is tight.">
            {(id) => <Input id={id} type="number" min={0} value={s.settings.weeklyTikTokTarget} onChange={(e) => setSettings({ weeklyTikTokTarget: Math.max(0, Number(e.target.value)) })} />}
          </Field>
        </div>
      </Card>

      <div className="mt-4">
        <Card>
          <CardTitle icon={<Lock size={17} strokeWidth={1.6} />}>Permissions &amp; Server Guards</CardTitle>
          <ul className="flex flex-col divide-y divide-ink-600/25">
            <li className="flex items-center justify-between py-2.5 text-sm">
              <span>Publish through Buffer</span>
              <Badge tone="accent">Only what {s.profile.creatorName} approves, at the time set</Badge>
            </li>
            {PERMISSIONS.map((p) => (
              <li key={p} className="flex items-center justify-between py-2.5 text-sm">
                <span>{p}</span>
                <Badge>Off · locked</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-faint">Access alone is not permission. All draft-only and per-campaign auto-send guards are enforced server-side.</p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardTitle>Your data</CardTitle>
        <p className="mb-4 text-sm text-muted">
          {sync.mode === 'endpoint' ? 'Stored on the Growth OS endpoint. This browser keeps only an offline, read-only copy.' : 'Everything is stored in this browser only. Export a backup before clearing browser data.'} To make a backup this repo&apos;s default workspace, save it as <code>private/workspace.json</code> (gitignored).
          {hasPrivateWorkspace() && ' A private workspace file is loaded.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              const url = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }))
              const a = Object.assign(document.createElement('a'), { href: url, download: `growth-os-${new Date().toISOString().slice(0, 10)}.json` })
              a.click()
              URL.revokeObjectURL(url)
            }}
          >
            Export backup
          </Button>
          {!live && <Button onClick={() => fileRef.current?.click()}>Import backup</Button>}
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) setPendingImport(file)
              e.target.value = ''
            }}
          />
          {!live && (
            <ConfirmButton variant="danger" className="ml-auto" message="Erase everything and start over? This cannot be undone. Export a backup first." onConfirm={() => resetAll()}>
              Reset everything
            </ConfirmButton>
          )}
        </div>
        {pendingImport && !live && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span>Importing replaces everything currently in the dashboard. Continue?</span>
            <Button variant="danger" onClick={async () => { const err = importJSON(await pendingImport.text()); setImportMsg(err ?? 'Backup imported.'); setPendingImport(null) }}>Confirm import</Button>
            <Button onClick={() => setPendingImport(null)}>Cancel</Button>
          </div>
        )}
        {live && <p className="mt-3 text-xs text-faint">Import and reset are off on the live endpoint: they would overwrite the workspace your agents use. Export still works.</p>}
        {importMsg && <p className="mt-3 text-xs text-muted">{importMsg}</p>}
      </Card>
    </>
  )
}

function integrationBadge(state: IntegrationState) {
  if (state === 'on') return <Badge tone="ok">On</Badge>
  if (state === 'waiting_on_host') return <Badge tone="warn">Waiting on host setup</Badge>
  return <Badge tone="neutral">Off</Badge>
}

function HostAutomationsCard({ setSettings }: { setSettings: (c: Partial<SettingsT>) => void }) {
  const s = useAppState()
  const sync = useSyncStatus()
  const host = s.integrations
  const bufferCommunityState: IntegrationState = !s.settings.bufferCommunityEnabled
    ? 'off'
    : sync.mode === 'endpoint' && host?.bufferCommunity === 'on'
      ? 'on'
      : 'waiting_on_host'
  const threadsDiscoveryState: IntegrationState = !s.settings.threadsDiscoveryEnabled
    ? 'off'
    : sync.mode === 'endpoint' && host?.threadsDiscovery === 'on'
      ? 'on'
      : 'waiting_on_host'

  return (
    <Card className="mt-4">
      <CardTitle icon={<Sliders size={16} strokeWidth={1.5} />}>Host Integrations &amp; Opt-In Automations</CardTitle>
      <p className="mb-4 text-xs text-muted">
        Plain runtime state for every host-level integration. No silent dead features — each opt-in automation shows whether it is on, off, or waiting on host setup.
      </p>
      <ul className="flex flex-col divide-y divide-ink-600/25 text-sm">
        <li className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="font-medium text-fg">Buffer Publishing &amp; 24h / 72h / 7d Metrics Sync</div>
            <div className="text-xs text-muted">Requires host env <Mono>BUFFER_API_KEY</Mono> and scheduled worker.</div>
          </div>
          {host?.bufferPublishing === 'on' ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Waiting on host setup</Badge>}
        </li>
        <li className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="font-medium text-fg">Buffer Community Ingestion (opt-in)</div>
            <div className="text-xs text-muted">Routes Buffer Community replies into Growth OS as the single inbox of record.</div>
          </div>
          <div className="flex items-center gap-3">
            {integrationBadge(bufferCommunityState)}
            <Checkbox
              checked={!!s.settings.bufferCommunityEnabled}
              strike={false}
              label="Opt in"
              onChange={(bufferCommunityEnabled) => setSettings({ bufferCommunityEnabled })}
            />
          </div>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="font-medium text-fg">Threads Discovery Sweeps (opt-in)</div>
            <div className="text-xs text-muted">Daily search for fresh Threads targets using your queries below.</div>
          </div>
          <div className="flex items-center gap-3">
            {integrationBadge(threadsDiscoveryState)}
            <Checkbox
              checked={!!s.settings.threadsDiscoveryEnabled}
              strike={false}
              label="Opt in"
              onChange={(threadsDiscoveryEnabled) => setSettings({ threadsDiscoveryEnabled })}
            />
          </div>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="font-medium text-fg">Keyword Campaign DM Sender</div>
            <div className="text-xs text-muted">Auto-send switch requires a host-connected DM sender.</div>
          </div>
          {host?.keywordDmSender === 'connected' ? <Badge tone="ok">Connected</Badge> : <Badge tone="warn">No sender connected</Badge>}
        </li>
        <li className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <div className="font-medium text-fg">Stripe Checkout Webhook Verification</div>
            <div className="text-xs text-muted">Required before coupon redemptions attribute revenue evidence (<Mono>STRIPE_WEBHOOK_SECRET</Mono>).</div>
          </div>
          {host?.stripeWebhook === 'configured' ? <Badge tone="ok">On</Badge> : <Badge tone="warn">Waiting on host setup</Badge>}
        </li>
      </ul>
    </Card>
  )
}

function TenantsCard() {
  const s = useAppState()
  const tenants = s.tenants ?? []
  const [f, setF] = useState({ id: '', name: '', industry: 'med_spa' as TenantIndustry, creatorName: '', brandName: '', bufferOrg: '' })

  const addTemplate = (key: 'med_spa' | 'realtor_team') => {
    const tpl = TENANT_TEMPLATES[key]
    if (tenants.some((t) => t.id === tpl.id)) return
    upsert('tenants', { ...tpl, createdAt: new Date().toISOString().slice(0, 10) })
  }

  const addCustom = () => {
    const slug = f.id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-')
    if (!slug || !f.name.trim() || !f.creatorName.trim()) return
    upsert('tenants', {
      id: slug,
      name: f.name.trim(),
      industry: f.industry,
      dbName: `growth_os_${slug.replace(/-/g, '_')}`,
      active: true,
      profile: {
        creatorName: f.creatorName.trim(),
        brandName: (f.brandName.trim() || f.name.trim()).toUpperCase(),
        company: f.name.trim(),
        projectName: '',
        handles: {},
        agents: { analyst: { name: 'Analyst', role: 'Analytics' }, creative: { name: 'Creative', role: 'Content & Replies' } },
        sample: false,
      },
      approvalGate: { requireCreatorApproval: true, bufferOrganizationId: f.bufferOrg.trim(), bufferChannels: {}, allowKeywordAutoSend: false },
      discoveryQueries: [],
      createdAt: new Date().toISOString().slice(0, 10),
    })
    setF({ id: '', name: '', industry: 'med_spa', creatorName: '', brandName: '', bufferOrg: '' })
  }

  return (
    <Card className="mt-4">
      <CardTitle
        icon={<Building2 size={17} strokeWidth={1.6} />}
        right={
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => addTemplate('med_spa')}>+ Med Spa Template</Button>
            <Button size="sm" onClick={() => addTemplate('realtor_team')}>+ Realtor Team Template</Button>
          </div>
        }
      >
        Client Layer // Multi-Tenant Workspaces
      </CardTitle>
      <p className="mb-4 text-xs text-muted">
        Every client tenant runs on an isolated database (<Mono>growth_os_&lt;slug&gt;</Mono>) with its own accounts, resources, discovery queries, and mandatory creator approval gate. Adding a client is configuration, never a rewrite.
      </p>

      {tenants.length === 0 ? (
        <Empty title="Single-tenant mode active (primary workspace)">Add a client workspace above or pick a starter template (Med Spa or Realtor Team).</Empty>
      ) : (
        <div className="mb-4 flex flex-col gap-2">
          {tenants.map((t) => (
            <div key={t.id} className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-xs">
              <Mono>{t.id}</Mono>
              <span className="font-medium text-fg">{t.name}</span>
              <Badge tone="neutral">{TENANT_INDUSTRY_LABEL[t.industry]}</Badge>
              <span className="text-muted">DB: <Mono>{t.dbName}</Mono></span>
              <Badge tone="ok">Approval Gate ON</Badge>
              <ConfirmButton size="sm" variant="ghost" className="ml-auto" message={`Remove client tenant ${t.name}?`} onConfirm={() => remove('tenants', t.id)}>
                <Trash2 size={13} />
              </ConfirmButton>
            </div>
          ))}
        </div>
      )}

      <form
        className="glass-inset grid gap-3 rounded-2xl p-3.5 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault()
          addCustom()
        }}
      >
        <Field label="Tenant slug">{(id) => <Input id={id} placeholder="apex-dental" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} />}</Field>
        <Field label="Client business name">{(id) => <Input id={id} placeholder="Apex Dental Studio" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="Industry">{(id) => <Select id={id} options={TENANT_INDUSTRY_LABEL} value={f.industry} onChange={(industry) => setF({ ...f, industry })} />}</Field>
        <Field label="Approver name">{(id) => <Input id={id} placeholder="Dr. Patel" value={f.creatorName} onChange={(e) => setF({ ...f, creatorName: e.target.value })} />}</Field>
        <Field label="Brand display name">{(id) => <Input id={id} placeholder="APEX_DENTAL" value={f.brandName} onChange={(e) => setF({ ...f, brandName: e.target.value })} />}</Field>
        <Field label="Buffer Org ID (opt.)">{(id) => <Input id={id} placeholder="org_..." value={f.bufferOrg} onChange={(e) => setF({ ...f, bufferOrg: e.target.value })} />}</Field>
        <div className="sm:col-span-3 flex justify-end">
          <Button type="submit" size="sm" variant="primary" disabled={!f.id.trim() || !f.name.trim() || !f.creatorName.trim()}>
            <Plus size={13} /> Add client tenant
          </Button>
        </div>
      </form>
    </Card>
  )
}
