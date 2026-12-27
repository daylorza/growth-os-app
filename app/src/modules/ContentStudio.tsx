'use client'

import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Card, ConfirmButton, CopyButton, Drawer, Empty, Field, Input, Mono, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { shortDateTime, today } from '../lib/dates'
import { CONTENT_STATUS, MODES, PILLARS, PLATFORM, TARGET_STATUS, TARGET_TONE } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { publishLogError, scheduleError, targetApproveError } from '../lib/rules'
import { patch, remove, useAppState } from '../lib/store'
import type { ContentItem, ContentStatus, Platform, PostMetrics, Profile, PublishTarget } from '../lib/types'
import { ownerName } from '../lib/profile'
import { useSearchParams } from 'next/navigation'
import { CrossPost } from './CrossPost'
import { HOOK_FIELD, startItem } from '../lib/pipeline'
import { Pipeline } from './Pipeline'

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
    `**Talking points / script**\n${c.talkingPoints}`,
    `**Visuals:** ${c.visuals}`,
    `**Caption:** ${c.caption}`,
    `**Hashtags:** ${c.hashtags}`,
    `**CTA:** ${c.cta}`,
    `**X adaptation:** ${c.xAdaptation}`,
    `**Claims / sources:** ${c.claimSource}`,
    c.experimentId && `**Experiment:** ${c.experimentId}`,
  ]
    .filter(Boolean)
    .join('\n')
}

type Row = { c: ContentItem; platform: Platform; t: PublishTarget | null }

/** First what needs a decision, then what is on its way. One row per platform version. */
const isLive = ({ c, t }: Row) => (t ? t.status === 'sent' : c.status === 'published')
const RANK = (r: Row) => (r.t?.status === 'failed' ? 0 : needsYes(r) ? 1 : isLive(r) ? 4 : r.t?.status === 'approved' || r.t?.status === 'scheduled' ? 3 : 2)
const needsYes = ({ c, t }: Row) => (t ? t.status === 'draft' && !!t.caption.trim() : c.status === 'needs_review' && c.approval !== 'approved')
const queue = (content: ContentItem[]): Row[] =>
  content
    .filter((c) => c.status !== 'killed')
    .flatMap((c): Row[] => (c.targets?.length ? c.targets.filter((t) => t.status !== 'cancelled' || t.bufferPostId).map((t) => ({ c, platform: t.platform, t })) : [{ c, platform: c.platform, t: null }]))
    .sort((a, b) => RANK(a) - RANK(b) || (a.t?.scheduledAt || a.c.plannedDate).localeCompare(b.t?.scheduledAt || b.c.plannedDate))

export default function ContentStudio() {
  const s = useAppState()
  const p = useProfile()
  const [openId, setOpenId] = useState<string | null>(null)
  const open = s.content.find((c) => c.id === openId) ?? null
  const params = useSearchParams()
  const asked = params?.get('run') ?? null
  const wantsNew = params?.get('new') === '1'
  const [run, setRun] = useState<{ asked: string | null; id: string | null }>({ asked, id: asked })
  // A new link while this screen is open (search, the waiting list) moves the pipeline to that item.
  if (run.asked !== asked) setRun({ asked, id: asked })
  const running = s.content.find((c) => c.id === run.id) ?? null
  const top = useRef<HTMLDivElement>(null)
  const go = (id: string | null) => {
    setRun({ asked, id })
    if (id) top.current?.scrollIntoView?.({ block: 'start' })
  }
  const made = useRef(false)
  useEffect(() => {
    if (!wantsNew) {
      made.current = false
      return
    }
    if (made.current) return
    made.current = true
    window.history.replaceState(null, '', '/studio')
    setRun({ asked: null, id: startItem('tiktok') })
  }, [wantsNew])
  const [showLive, setShowLive] = useState(false)
  const all = useMemo(() => queue(s.content), [s.content])
  const live = useMemo(() => all.filter(isLive).length, [all])
  const rows = useMemo(() => (showLive ? all : all.filter((r) => !isLive(r))), [all, showLive])

  return (
    <>
      <PageHeader eyebrow="Content Engine" title="The queue" right={<Button variant="primary" onClick={() => go(startItem('tiktok'))}><Plus size={16} /> New post</Button>}>
        Buffer publishes a version only after {p.creatorName} approved it, at the approved time.
      </PageHeader>
      <div ref={top} className="scroll-mt-20">
        {running && <Pipeline key={running.id} item={running} onClose={() => go(null)} onDetails={() => setOpenId(running.id)} />}
      </div>
      <Card>
        {rows.length ? (
          <ul aria-label="Content queue" className="-my-3 divide-y divide-ink-700">
            {rows.map((r) => <QueueRow key={`${r.c.id}-${r.platform}`} {...r} who={p.creatorName} onOpen={() => go(r.c.id)} />)}
          </ul>
        ) : (
          <Empty title="Nothing in the queue">Start a post here, or say the idea on the Overview.</Empty>
        )}
        {live > 0 && <Button size="sm" variant="ghost" className="mt-4 min-h-9" aria-expanded={showLive} onClick={() => setShowLive(!showLive)}>{showLive ? 'Hide live posts' : `Show ${live} live`}</Button>}
      </Card>
      {open && <Editor item={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

function QueueRow({ c, platform, t, who, onOpen }: Row & { who: string; onOpen: () => void }) {
  const name = PLATFORM[platform]
  const ready = needsYes({ c, platform, t })
  // Approving a version approves the item it belongs to: one decision, one click.
  const blocked = t && ready ? targetApproveError({ ...c, approval: 'approved' }, t, who) : null
  const item: Partial<ContentItem> = c.approval === 'approved' && c.status !== 'needs_review' ? {} : { approval: 'approved', status: 'approved' }
  const approve = () => patch('content', c.id, t ? { ...item, targets: c.targets!.map((x) => (x.platform === platform ? { ...x, status: 'approved', error: '' } : x)) } : item)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <button type="button" onClick={onOpen} className="min-h-10 min-w-0 flex-1 basis-56 text-left hover:text-accent">
        <span className="line-clamp-2 text-sm font-medium">{c.title || 'Untitled'}</span>
        <span className="block text-xs text-muted">{name}{t?.scheduledAt ? ` · ${shortDateTime(t.scheduledAt)}` : ''}</span>
      </button>
      {t ? <Badge tone={TARGET_TONE[t.status]}>{TARGET_STATUS[t.status]}</Badge> : <Badge tone={statusTone[c.status]}>{CONTENT_STATUS[c.status]}</Badge>}
      {ready && (blocked ? <Button size="sm" className="min-h-9" title={blocked} onClick={onOpen}>Finish it</Button> : (
        <ConfirmButton size="sm" className="min-h-9" variant="primary" aria-label={`Approve ${c.title || 'Untitled'} for ${name}`} message={t ? `Publish on ${name}, ${shortDateTime(t.scheduledAt)}?` : 'Approve this post? Each platform version still needs its own yes.'} onConfirm={approve}>Approve</ConfirmButton>
      ))}
    </li>
  )
}

const BRIEF_KEYS: (keyof ContentItem)[] = [
  'title', 'platform', 'pillar', 'format', 'mode', 'objective', 'audience', 'hookCuriosity', 'hookOpinion', 'hookOutcome',
  'talkingPoints', 'visuals', 'caption', 'hashtags', 'cta', 'xAdaptation', 'claimSource',
]

function Editor({ item: c, onClose }: { item: ContentItem; onClose: () => void }) {
  const s = useAppState()
  const p = useProfile()
  const who = p.creatorName
  const [error, setError] = useState<string | null>(null)
  const basePublishDate = c.publishedAt || today()
  const [publishDraft, setPublishDraft] = useState({ base: basePublishDate, value: basePublishDate })
  const publishDate = publishDraft.base === basePublishDate ? publishDraft.value : basePublishDate
  const setPublishDate = (value: string) => setPublishDraft({ base: basePublishDate, value })
  // The live URL stays a local draft until a log succeeds, so a blocked attempt saves nothing.
  const [urlState, setUrlState] = useState({ base: c.url, value: c.url })
  const urlDraft = urlState.base === c.url ? urlState.value : c.url
  const setUrlDraft = (value: string) => setUrlState({ base: c.url, value })
  const [blockedClicks, setBlockedClicks] = useState(0)
  const blockRef = useRef<HTMLParagraphElement>(null)
  // Recomputed every render: stays visible until the missing condition is fixed, then clears itself.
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
  const setMetric = (k: keyof PostMetrics, v: string | boolean) => {
    if (typeof v !== 'boolean' && v !== '' && k !== 'source' && k !== 'measuredAt' && !Number.isFinite(Number(v))) return
    set({ metrics: { ...c.metrics, [k]: typeof v === 'boolean' ? v : v === '' ? undefined : k === 'source' || k === 'measuredAt' ? v : Number(v) } })
  }
  const lockedLeadField = c.leadHook && c.targets?.some((t) => t.status === 'sent') ? HOOK_FIELD[c.leadHook] : null

  const guarded = (err: string | null, changes: Partial<ContentItem>) => (err ? setError(err) : set(changes))
  const projectPattern = p.projectName.trim() ? new RegExp(p.projectName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i') : null
  const mentionsProject = !!projectPattern?.test(BRIEF_KEYS.map((k) => String(c[k])).join(' '))
  const text = (k: keyof ContentItem, label: string, rows = 2, hint?: string) => {
    const locked = k === lockedLeadField
    return (
      <Field label={label} hint={locked ? 'Locked: this post is live and its opening hook stays as the record.' : hint}>
        {(id) => <Textarea id={id} rows={rows} readOnly={locked} value={String(c[k] ?? '')} onChange={(e) => !locked && set({ [k]: e.target.value })} />}
      </Field>
    )
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-3">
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
              <Button variant="primary" onClick={() => set({ approval: 'approved', status: 'approved' })}>Approve ({who})</Button>
              <Button variant="ghost" onClick={() => set({ approval: 'changes_requested', status: 'draft' })}>Request changes</Button>
            </>
          )}
          {c.approval === 'approved' && c.status !== 'published' && (
            <Button onClick={() => guarded(scheduleError(c, who), { status: 'scheduled' })}>Mark scheduled by {who}</Button>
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
        {error && <Notice tone="danger">{error}</Notice>}
        {c.approval === 'approved' && c.status !== 'published' && (
          <Notice tone="accent">Approved. Editing the brief sends it back to {who} for review.</Notice>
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
        <fieldset className="grid gap-3 rounded-xl border border-ink-600 p-4">
          <legend className="px-1 text-xs text-muted">Three truthful hooks</legend>
          {text('hookCuriosity', 'Curiosity', 1)}
          {text('hookOpinion', 'Considered opinion', 1)}
          {text('hookOutcome', 'Outcome / demo', 1)}
        </fieldset>
        {text('talkingPoints', c.mode === 'spontaneous' ? 'Talking points (leave room to improvise)' : 'Script', 5)}
        {text('visuals', 'Visual and shot suggestions')}
        {text('caption', 'Caption')}
        <div className="grid gap-3 sm:grid-cols-2">
          {text('hashtags', 'Hashtags (a few, relevant)', 1)}
          {text('cta', 'One CTA', 1)}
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

        <fieldset className="grid gap-3 rounded-xl border border-ink-600 p-4">
          <legend className="px-1 text-xs text-muted">Log as published (after you post it yourself)</legend>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Field label="Live post URL">{(id) => <Input id={id} type="url" placeholder="https://" value={urlDraft} readOnly={c.status === 'published'} onChange={(e) => setUrlDraft(e.target.value)} />}</Field>
            <Field label="Published on">{(id) => <Input id={id} type="date" value={publishDate} onChange={(e) => setPublishDate(e.target.value)} />}</Field>
          </div>
          <div className="flex gap-2">
            {c.status !== 'published' ? (
              <>
                <Button variant="primary" onClick={logPublished} aria-describedby={publishBlock ? `${c.id}-publish-block` : undefined}>Log as published</Button>
                {c.approval === 'approved' && <Button variant="ghost" onClick={() => set({ status: 'failed' })}>Mark failed</Button>}
              </>
            ) : (
              <Button variant="ghost" onClick={() => set({ status: 'approved', publishedAt: '' })}>Undo published log</Button>
            )}
          </div>
          {publishBlock && (
            <p ref={blockRef} id={`${c.id}-publish-block`} role="alert" data-testid="publish-block" className="rounded-lg bg-fg/6 px-3 py-2 text-sm text-danger">
              {publishBlock}
            </p>
          )}
        </fieldset>

        {c.status === 'published' && (
          <fieldset className="grid gap-3 rounded-xl border border-ink-600 p-4">
            <legend className="px-1 text-xs text-muted">Metrics (only what the platform shows you)</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['views', c.platform === 'x' ? 'Impressions' : 'Views'],
                  ['avgWatchSec', 'Avg watch (s)'],
                  ['completionPct', 'Completion %'],
                  ['shares', 'Shares'],
                  ['saves', 'Saves'],
                  ['comments', 'Comments'],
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
            <Field label="Data source">{(id) => <Input id={id} placeholder="e.g. TikTok Studio, screenshot" value={c.metrics.source ?? ''} onChange={(e) => setMetric('source', e.target.value)} />}</Field>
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
