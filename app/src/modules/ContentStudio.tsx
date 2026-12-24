'use client'

import { CheckCircle2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Card, CardTitle, ConfirmButton, CopyButton, Drawer, Empty, Field, Input, Mono, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { cx } from '../lib/cx'
import { addDays, parseDate, shortDate, today, weekRange } from '../lib/dates'
import { CONTENT_STATUS, HOOK_KIND_LABEL, MODES, PILLARS, PLATFORM } from '../lib/labels'
import { ownerName, useProfile } from '../lib/profile'
import { nextId, publishLogError } from '../lib/rules'
import { blankContent } from '../lib/seed'
import { patch, remove, upsert, useAppState, useToday } from '../lib/store'
import type { ContentItem, ContentStatus, HookKind, PostMetrics, Profile } from '../lib/types'
import { BufferQueue, CrossPost } from './CrossPost'

const statusTone: Record<ContentStatus, 'neutral' | 'accent' | 'ok' | 'warn' | 'danger'> = {
  idea: 'neutral',
  draft: 'neutral',
  needs_review: 'warn',
  approved: 'accent',
  scheduled: 'accent',
  published: 'ok',
  failed: 'danger',
  killed: 'danger',
}

function briefMarkdown(c: ContentItem, p: Profile) {
  return [
    `## ${c.id} · ${c.title || 'Untitled'}`,
    `${PLATFORM[c.platform]} · ${c.plannedDate} · ${PILLARS[c.pillar].label} · ${MODES[c.mode].label} · Owner: ${ownerName(p, c.owner)}`,
    `Status: ${CONTENT_STATUS[c.status]} · Approval: ${c.approval}`,
    '',
    `**Objective:** ${c.objective}`,
    `**Audience:** ${c.audience}`,
    `**Hooks**\n- Curiosity: ${c.hookCuriosity}\n- Opinion: ${c.hookOpinion}\n- Outcome/demo: ${c.hookOutcome}`,
    c.selectedHook && `**Selected hook format:** ${HOOK_KIND_LABEL[c.selectedHook]}`,
    `**Talking points / script**\n${c.talkingPoints}`,
    `**Visuals:** ${c.visuals}`,
    `**Caption:** ${c.caption}`,
    `**Hashtags:** ${c.hashtags}`,
    `**CTA:** ${c.cta}`,
    c.couponCode && `**End-card coupon code:** ${c.couponCode}`,
    `**X adaptation:** ${c.xAdaptation}`,
    `**Claims / sources:** ${c.claimSource}`,
    c.experimentId && `**Experiment:** ${c.experimentId}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export default function ContentStudio() {
  const s = useAppState()
  const p = useProfile()
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [openId, setOpenId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('open')
  })
  const open = s.content.find((c) => c.id === openId) ?? null

  const create = (date: string) => {
    const id = nextId('C', s.content)
    upsert('content', blankContent(id, date))
    setOpenId(id)
  }

  const spawnNextBrief = (source: ContentItem) => {
    const id = nextId('C', s.content)
    const hookKind = source.selectedHook
    const hookText = hookKind === 'outcome' ? source.hookOutcome : hookKind === 'opinion' ? source.hookOpinion : hookKind === 'curiosity' ? source.hookCuriosity : ''
    const hasBufferMetrics = (source.targets ?? []).some((t) => t.status === 'sent' && (t.metricCheckpoints?.['7d'] || t.metricCheckpoints?.['72h'] || t.metricCheckpoints?.['24h'] || t.metrics?.values.length))
    const hasManualMetrics = typeof source.metrics.views === 'number'
    const hasMeasurements = hasBufferMetrics || hasManualMetrics
    const citation = hasManualMetrics
      ? `${source.id} (${source.metrics.views} views, ${source.metrics.source || 'logged'}${source.metrics.measuredAt ? `, ${source.metrics.measuredAt}` : ''})`
      : hasBufferMetrics
        ? `${source.id} (Buffer checkpoint metrics)`
        : ''
    const nextDate = addDays(today(), 2)
    upsert('content', {
      ...blankContent(id, nextDate),
      title: `Follow-up to ${source.title || source.id}${hookKind ? ` (${HOOK_KIND_LABEL[hookKind]})` : ''}`,
      platform: source.platform,
      pillar: source.pillar,
      format: source.format,
      mode: source.mode,
      ...(hookKind ? { selectedHook: hookKind } : {}),
      sourceItemId: source.id,
      objective: hasMeasurements
        ? `Iterate on measured post ${citation}.${hookKind ? ` Tagged hook format: ${HOOK_KIND_LABEL[hookKind]}.` : ' Hook format was untagged.'}`
        : `Generated from no measurements (UNKNOWN): ${source.id} has no recorded 24h, 72h, or 7d metrics yet. Do not treat this brief as evidence-backed.`,
      audience: source.audience,
      hookCuriosity: hookKind === 'curiosity' && hookText ? `Part 2: ${hookText}` : source.hookCuriosity,
      hookOpinion: hookKind === 'opinion' && hookText ? `Follow-up take: ${hookText}` : source.hookOpinion,
      hookOutcome: hookKind === 'outcome' && hookText ? `Next result: ${hookText}` : source.hookOutcome,
      talkingPoints: hasMeasurements
        ? `Cited post: ${citation}.\n1. Call back to audience response\n2. Live demonstration / proof\n3. Single clear CTA`
        : `Generated from no measurements (${source.id} metrics: UNKNOWN).\n1. State hypothesis clearly\n2. Tag hook format at approval time\n3. Wait for 24h / 72h / 7d checkpoints before declaring a winner`,
      cta: source.cta,
      claimSource: hasMeasurements
        ? `Cited post: ${citation}. Verify any new metrics before filming.`
        : `Generated from no measurements (${source.id} metrics: UNKNOWN). No performance claim is implied.`,
      status: 'draft',
      approval: 'pending',
    })
    setOpenId(id)
  }

  const t = useToday()
  const start = s.settings.campaignStart
  const gridStart = weekRange(start).start
  const days = Array.from({ length: 35 }, (_, i) => addDays(gridStart, i))
  const campaignEnd = addDays(start, 29)
  const batch = s.content.filter((c) => c.platform === 'tiktok' && c.approval === 'approved' && c.status !== 'published')

  return (
    <>
      <PageHeader
        eyebrow="03 / Content Engine"
        title="One pipeline: Idea → Brief → Hooks → Script → Buffer → Learn"
        right={
          <>
            <div className="glass-pill flex rounded-full p-0.5 text-sm">
              {(['calendar', 'list'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  aria-pressed={view === v}
                  className={cx('rounded-full px-3.5 py-1.5 capitalize transition-colors', view === v ? 'bg-accent text-[#fffaf7]' : 'text-muted hover:text-fg')}
                >
                  {v}
                </button>
              ))}
            </div>
            <Button variant="primary" onClick={() => create(today())}>
              <Plus size={16} /> New brief
            </Button>
          </>
        }
      >
        {p.agents.creative.name} drafts, {p.creatorName} approves. Buffer handles scheduling and cross-posting once you approve each platform version; Growth OS closes the loop with 24h, 72h and 7d results and next-brief generation.
      </PageHeader>

      {view === 'calendar' ? (
        <Card className="p-3 sm:p-5">
          <p className="mb-2 text-xs text-muted md:hidden">Scroll sideways to see the full week.</p>
          <div className="overflow-x-auto" role="region" aria-label="Content calendar, scroll horizontally to see the full week" tabIndex={0}>
            <div className="min-w-[42rem]">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium tracking-[0.14em] text-muted uppercase">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <div key={d} className="pb-2">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {days.map((d) => {
                  const inCampaign = d >= start && d <= campaignEnd
                  const items = s.content.filter((c) => c.plannedDate === d)
                  return (
                    <div
                      key={d}
                      className={cx(
                        'group flex min-h-24 flex-col gap-1 rounded-2xl border p-2 text-left transition-colors',
                        inCampaign ? 'glass-inset' : 'bg-white/20 border-white/30',
                        d === t ? 'border-accent/70 ring-1 ring-accent/30' : '',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs tabular-nums text-muted">{parseDate(d).getDate()}</span>
                        <button
                          aria-label={`New brief on ${d}`}
                          onClick={() => create(d)}
                          className="-m-1 flex size-6 items-center justify-center rounded-full text-faint hover:bg-white/60 hover:text-accent"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      {items.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setOpenId(c.id)}
                          className={cx(
                            'truncate rounded-xl px-2 py-1 text-left text-xs leading-tight transition-colors',
                            c.status === 'published'
                              ? 'bg-[#e6f3ec] text-ok border border-ok/25'
                              : c.approval === 'approved'
                                ? 'bg-accent/12 text-accent border border-accent/25'
                                : 'bg-white/75 text-fg border border-white/80 hover:bg-white',
                          )}
                          title={`${c.id} · ${c.title}`}
                        >
                          <span className="font-mono opacity-75">{PLATFORM[c.platform]}</span> {c.title || 'Untitled'}
                        </button>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </Card>
      ) : (
        <Card>
          {s.content.length === 0 ? (
            <Empty title="No briefs yet">Start with a {p.projectName || 'project'} demo, an agent lesson and a founder story.</Empty>
          ) : (
            <ul className="divide-y divide-ink-600/25">
              {[...s.content]
                .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))
                .map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setOpenId(c.id)} className="flex w-full flex-wrap items-center gap-3 py-3 text-left hover:text-accent">
                      <Mono>{c.id}</Mono>
                      <span className="w-16 text-xs text-muted">{shortDate(c.plannedDate)}</span>
                      <span className="w-14 text-xs font-medium">{PLATFORM[c.platform]}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.title || 'Untitled'}</span>
                      {c.selectedHook && <Badge tone="neutral">{HOOK_KIND_LABEL[c.selectedHook]}</Badge>}
                      <span className="text-xs text-muted">{PILLARS[c.pillar].label}</span>
                      <Badge tone={statusTone[c.status]}>{CONTENT_STATUS[c.status]}</Badge>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Film in one batch</CardTitle>
          {batch.length === 0 ? (
            <p className="text-sm text-muted">Approved TikToks waiting to be recorded show up here.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {batch.map((c) => (
                <li key={c.id} className="glass-inset flex items-center gap-3 rounded-2xl px-3 py-2">
                  <Mono>{c.id}</Mono>
                  <button className="min-w-0 flex-1 truncate text-left font-medium hover:text-accent" onClick={() => setOpenId(c.id)}>{c.title}</button>
                  {c.couponCode && <Badge tone="accent">{c.couponCode}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <BufferQueue onOpen={setOpenId} />
      </div>

      {open && <Editor item={open} onClose={() => setOpenId(null)} onNextBrief={() => spawnNextBrief(open)} />}
    </>
  )
}

const BRIEF_KEYS: (keyof ContentItem)[] = [
  'title', 'platform', 'pillar', 'format', 'mode', 'objective', 'audience', 'hookCuriosity', 'hookOpinion', 'hookOutcome',
  'talkingPoints', 'visuals', 'caption', 'hashtags', 'cta', 'xAdaptation', 'claimSource',
]

function Editor({ item: c, onClose, onNextBrief }: { item: ContentItem; onClose: () => void; onNextBrief: () => void }) {
  const s = useAppState()
  const p = useProfile()
  const who = p.creatorName
  const [error, setError] = useState<string | null>(null)
  const [publishDate, setPublishDate] = useState(c.publishedAt || today())
  // The live URL stays a local draft until a log succeeds, so a blocked attempt saves nothing.
  const [urlDraft, setUrlDraft] = useState(c.url)
  const [blockedClicks, setBlockedClicks] = useState(0)
  const blockRef = useRef<HTMLParagraphElement>(null)
  const publishBlock = blockedClicks > 0 && c.status !== 'published' ? publishLogError({ approval: c.approval, url: urlDraft }, who) : null
  useEffect(() => {
    if (blockedClicks) blockRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [blockedClicks])
  const logPublished = () => {
    if (publishLogError({ approval: c.approval, url: urlDraft }, who)) return setBlockedClicks((n) => n + 1)
    set({ status: 'published', publishedAt: publishDate, url: urlDraft.trim() })
    setBlockedClicks(0)
  }

  const set = (changes: Partial<ContentItem>) => {
    const touchesBrief = Object.keys(changes).some((k) => BRIEF_KEYS.includes(k as keyof ContentItem))
    const reopen = touchesBrief && c.approval === 'approved' && c.status !== 'published'
    patch('content', c.id, reopen ? { ...changes, approval: 'pending', status: 'needs_review' } : changes)
    setError(null)
  }
  const setMetric = (k: keyof PostMetrics, v: string | boolean) =>
    set({ metrics: { ...c.metrics, [k]: typeof v === 'boolean' ? v : v === '' ? undefined : k === 'source' || k === 'measuredAt' ? v : Number(v) } })

  const projectPattern = p.projectName.trim() ? new RegExp(p.projectName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i') : null
  const mentionsProject = !!projectPattern?.test(BRIEF_KEYS.map((k) => String(c[k])).join(' '))
  const text = (k: keyof ContentItem, label: string, rows = 2, hint?: string) => (
    <Field label={label} hint={hint}>
      {(id) => <Textarea id={id} rows={rows} value={String(c[k] ?? '')} onChange={(e) => set({ [k]: e.target.value })} />}
    </Field>
  )

  const targets = c.targets ?? []
  const hasHooks = Boolean(c.hookCuriosity.trim() || c.hookOpinion.trim() || c.hookOutcome.trim())
  const hasScript = Boolean(c.talkingPoints.trim())
  const hasCaptions = Boolean(c.caption.trim() || targets.some((t) => t.caption.trim()))
  const hasBuffer = targets.some((t) => ['approved', 'scheduled', 'sent'].includes(t.status))
  const hasMetrics = Boolean(c.metrics.views != null || targets.some((t) => t.metrics?.values.length))

  const stages = [
    { label: '1. Brief', done: Boolean(c.title.trim() && c.objective.trim()) },
    { label: '2. Hooks', done: hasHooks },
    { label: '3. Script', done: hasScript },
    { label: '4. Captions', done: hasCaptions },
    { label: '5. Buffer Gate', done: c.approval === 'approved' && hasBuffer },
    { label: '6. 24h/72h/7d', done: c.status === 'published' && hasMetrics },
  ]

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Mono>{c.id}</Mono>
          <Badge tone={statusTone[c.status]}>{CONTENT_STATUS[c.status]}</Badge>
          <Badge tone={c.approval === 'approved' ? 'ok' : c.approval === 'changes_requested' ? 'warn' : 'neutral'}>
            {c.approval === 'approved' ? `Approved by ${who}` : c.approval === 'changes_requested' ? 'Changes requested' : 'Awaiting approval'}
          </Badge>
        </span>
      }
      footer={
        <>
          {c.status !== 'published' && c.approval !== 'approved' && (
            <>
              <Button onClick={() => set({ status: 'needs_review' })}>Send to {who} for review</Button>
              <Button variant="primary" onClick={() => set({ approval: 'approved', status: 'approved', selectedHook: c.selectedHook ?? 'other' })}>Approve ({who})</Button>
              <Button variant="ghost" onClick={() => set({ approval: 'changes_requested', status: 'draft' })}>Request changes</Button>
            </>
          )}
          {c.status === 'published' && (
            <Button variant="primary" onClick={onNextBrief}>
              <Sparkles size={14} /> Generate next brief
            </Button>
          )}
          <CopyButton text={briefMarkdown(c, s.profile)} label="Copy brief" size="md" />
          <ConfirmButton
            variant="danger"
            className="ml-auto"
            message={`Delete ${c.id}? This cannot be undone.`}
            onConfirm={() => { remove('content', c.id); onClose() }}
          >
            <Trash2 size={14} /> Delete
          </ConfirmButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* End-to-End 6-Stage Pipeline Bar */}
        <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label="Content pipeline progress">
          {stages.map((st) => (
            <li
              key={st.label}
              className={cx(
                'flex items-center justify-center gap-1 rounded-full border px-2 py-1 text-[10px] font-medium tracking-wide',
                st.done ? 'border-ok/35 bg-[#e6f3ec] text-ok' : 'border-ink-600/35 bg-white/45 text-muted',
              )}
            >
              {st.done && <CheckCircle2 size={11} strokeWidth={2} aria-hidden />}
              <span>{st.label}</span>
            </li>
          ))}
        </ol>

        {error && <Notice tone="danger">{error}</Notice>}
        {c.sourceItemId && (
          <Notice tone="accent">Generated from {c.sourceItemId} to iterate on measured results.</Notice>
        )}
        {c.approval === 'approved' && c.status !== 'published' && (
          <Notice tone="accent">Approved. Editing the brief sends it back to {who} for review. Approve platform versions below to hand off to Buffer.</Notice>
        )}

        <Field label="Working title">{(id) => <Input id={id} value={c.title} onChange={(e) => set({ title: e.target.value })} />}</Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Platform">{(id) => <Select id={id} options={PLATFORM} value={c.platform} onChange={(platform) => set({ platform })} />}</Field>
          <Field label="Planned date">{(id) => <Input id={id} type="date" value={c.plannedDate} onChange={(e) => set({ plannedDate: e.target.value })} />}</Field>
          <Field label="Owner">{(id) => <Select id={id} options={p.owners} value={c.owner} onChange={(owner) => set({ owner })} />}</Field>
          <Field label="Pillar">
            {(id) => <Select id={id} options={Object.fromEntries(Object.entries(PILLARS).map(([k, v]) => [k, v.label])) as Record<ContentItem['pillar'], string>} value={c.pillar} onChange={(pillar) => set({ pillar })} />}
          </Field>
          <Field label="Format">{(id) => <Input id={id} value={c.format} onChange={(e) => set({ format: e.target.value })} />}</Field>
          <Field label="Mode">
            {(id) => <Select id={id} options={Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.label])) as Record<ContentItem['mode'], string>} value={c.mode} onChange={(mode) => set({ mode })} />}
          </Field>
        </div>
        <p className="-mt-2 text-xs text-faint">{MODES[c.mode].structure}</p>

        {text('objective', 'Objective')}
        {text('audience', 'Intended audience', 1)}

        <fieldset className="glass-inset grid gap-3 rounded-2xl p-4">
          <legend className="px-2 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">Three truthful hooks</legend>
          {text('hookCuriosity', 'Curiosity', 1)}
          {text('hookOpinion', 'Considered opinion', 1)}
          {text('hookOutcome', 'Outcome / demo', 1)}
          <Field label="Hook format tag (tagged at approval)" hint="Explicitly tagged at approval time: curiosity, opinion, outcome, or other. Never regex-guessed later.">
            {(id) => (
              <Select
                id={id}
                options={HOOK_KIND_LABEL}
                value={c.selectedHook ?? 'other'}
                onChange={(selectedHook: HookKind) => set({ selectedHook })}
              />
            )}
          </Field>
        </fieldset>

        {text('talkingPoints', c.mode === 'spontaneous' ? 'Talking points (leave room to improvise)' : 'Script', 5)}
        {text('visuals', 'Visual and shot suggestions')}
        {text('caption', 'Caption')}
        <div className="grid gap-3 sm:grid-cols-3">
          {text('hashtags', 'Hashtags (a few, relevant)', 1)}
          {text('cta', 'One CTA', 1)}
          <Field label="End-card coupon code" hint="Optional REVAMP/promo code.">
            {(id) => <Input id={id} placeholder="e.g. REVAMP01" value={c.couponCode ?? ''} onChange={(e) => set({ couponCode: e.target.value.toUpperCase() })} />}
          </Field>
        </div>
        {text('xAdaptation', 'Native X adaptation (not a copied caption)', 3)}
        {text('claimSource', 'Claims and sources', 2, 'List every factual claim and where it was verified.')}
        {mentionsProject && !c.claimSource.trim() && (
          <Notice>Mentions {p.projectName}. Verify the event name, capabilities and dates. Do not imply a prize was won.</Notice>
        )}
        <Field label="Linked experiment">
          {(id) => (
            <Select
              id={id}
              options={{ '': 'None', ...Object.fromEntries(s.experiments.map((x) => [x.id, `${x.id} · ${x.hypothesis.slice(0, 50)}`])) }}
              value={c.experimentId}
              onChange={(experimentId) => set({ experimentId })}
            />
          )}
        </Field>

        <CrossPost key={c.id} item={c} />

        <fieldset className="glass-inset grid gap-3 rounded-2xl p-4">
          <legend className="px-2 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">Log as published (after you post it yourself)</legend>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Field label="Live post URL">{(id) => <Input id={id} type="url" placeholder="https://" value={urlDraft} readOnly={c.status === 'published'} onChange={(e) => setUrlDraft(e.target.value)} />}</Field>
            <Field label="Published on">{(id) => <Input id={id} type="date" value={publishDate} onChange={(e) => setPublishDate(e.target.value)} />}</Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status !== 'published' ? (
              <>
                <Button variant="primary" onClick={logPublished} aria-describedby={publishBlock ? `${c.id}-publish-block` : undefined}>Log as published</Button>
                {c.approval === 'approved' && <Button variant="ghost" onClick={() => set({ status: 'failed' })}>Mark failed</Button>}
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => set({ status: 'approved', publishedAt: '' })}>Undo published log</Button>
                <Button variant="secondary" onClick={onNextBrief}><Sparkles size={14} /> Generate next brief from this post</Button>
              </>
            )}
          </div>
          {publishBlock && (
            <p ref={blockRef} id={`${c.id}-publish-block`} role="alert" data-testid="publish-block" className="rounded-2xl bg-[#fae6e6] px-3 py-2 text-sm text-danger">
              {publishBlock}
            </p>
          )}
        </fieldset>

        {c.status === 'published' && (
          <fieldset className="glass-inset grid gap-3 rounded-2xl p-4">
            <legend className="px-2 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">Metrics at 24h / 72h / 7d (only what the platform shows you)</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['views', c.platform === 'x' ? 'Impressions' : 'Views'],
                  ['likes', 'Likes'],
                  ['comments', 'Comments'],
                  ['shares', 'Shares'],
                  ['saves', 'Saves'],
                  ['avgWatchSec', 'Avg watch (s)'],
                  ['completionPct', 'Completion %'],
                  ['profileVisits', 'Profile visits'],
                  ['follows', 'Attributed follows'],
                  ['ageHours', 'Post age (h)'],
                ] as [keyof PostMetrics, string][]
              ).map(([k, label]) => (
                <Field key={k} label={label}>
                  {(id) => <Input id={id} type="number" min={0} value={String(c.metrics[k] ?? '')} onChange={(e) => setMetric(k, e.target.value)} />}
                </Field>
              ))}
              <Field label="Measured on">{(id) => <Input id={id} type="date" value={c.metrics.measuredAt ?? ''} onChange={(e) => setMetric('measuredAt', e.target.value)} />}</Field>
            </div>
            <Field label="Data source">{(id) => <Input id={id} placeholder="e.g. Buffer daily sync, TikTok Studio" value={c.metrics.source ?? ''} onChange={(e) => setMetric('source', e.target.value)} />}</Field>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={!!c.metrics.sameCohort} onChange={(e) => setMetric('sameCohort', e.target.checked)} />
              Follows and profile visits describe the same cohort and period
            </label>
          </fieldset>
        )}
      </div>
    </Drawer>
  )
}
