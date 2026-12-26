'use client'

import { CHECKPOINT_HOURS, CHECKPOINT_LABEL, hookText, hookWinner, nextBrief } from '@growth-os/contracts/dist/src/engine'
import { DistortionWave } from 'distortion-waves'
import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PlatformPills } from './Overview'
import { CoverMaker } from '../components/CoverMaker'
import { StatusOrb } from '../components/fx'
import { Badge, Button, ConfirmButton, Empty, Field, Input, Notice, Textarea } from '../components/ui'
import { cx } from '../lib/cx'
import { fromLocalInput, shortDateTime, toLocalInput } from '../lib/dates'
import { PLATFORM, PLATFORMS, TARGET_STATUS, TARGET_TONE, UNKNOWN } from '../lib/labels'
import { done, firstOpen, HOOK_FIELD, proposeTime, startItem, STEPS, type Step } from '../lib/pipeline'
import { mediaUrlError, targetApproveError } from '../lib/rules'
import { patch, useAppState, useSyncStatus } from '../lib/store'
import type { Checkpoint, ContentItem, HookKind, Platform, PublishTarget } from '../lib/types'
import { useNow } from '../lib/useNow'

const HOOK_HELP: Record<HookKind, string> = { curiosity: 'Open a question', opinion: 'Take a side', outcome: 'Show the result first' }
const blank = (platform: Platform): PublishTarget => ({ platform, caption: '', scheduledAt: '', status: 'draft', bufferPostId: '', liveUrl: '', error: '' })

/** One content item from idea to the next idea, on one screen. */
export function Pipeline({ item: c, onClose, onOpen, onDetails }: { item: ContentItem; onClose: () => void; onOpen: (id: string) => void; onDetails: () => void }) {
  const [step, setStep] = useState<Step>(() => firstOpen(c))
  const state = done(c)
  const i = STEPS.indexOf(step)
  const steps = useRef<HTMLElement>(null)
  // On a phone the steps scroll sideways: keep the current one in view without moving the page.
  useEffect(() => {
    const nav = steps.current
    const at = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && at) nav.scrollLeft = at.offsetLeft - (nav.clientWidth - at.offsetWidth) / 2
  }, [step])
  const set = (changes: Partial<ContentItem>) => patch('content', c.id, changes)

  return (
    <section aria-label={`Pipeline for ${c.title || c.id}`} className="glass edge mb-6 rounded-3xl">
      <header className="flex items-start gap-4 px-5 pt-5 sm:px-9 sm:pt-7">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{c.id}{c.learnedFrom ? `, learned from ${c.learnedFrom}` : ''}</p>
          <h2 className="mt-1 truncate text-xl sm:text-2xl">{c.title || 'New idea'}</h2>
        </div>
        <Button size="sm" variant="ghost" className="min-h-11" onClick={onDetails}>All fields</Button>
        <button type="button" onClick={onClose} aria-label="Close pipeline" className="orb size-11 shrink-0"><X size={16} /></button>
      </header>
      <nav ref={steps} aria-label="Pipeline steps" className="relative overflow-x-auto px-3 pt-4 pb-1 sm:px-7">
        <ol className="flex min-w-max justify-between gap-1">
          {STEPS.map((x, n) => (
            <li key={x} className="flex-1">
              <button type="button" onClick={() => setStep(x)} aria-current={x === step ? 'step' : undefined} className={cx('flex min-h-11 w-full items-center gap-2.5 rounded-full py-1.5 pr-4 pl-1.5 text-sm font-medium transition-colors', x === step ? 'bg-fg/9' : 'text-muted hover:bg-fg/5 hover:text-fg')}>
                <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-full text-xs tabular-nums', state[x] ? 'bg-ok/15 text-ok' : 'bg-fg/7')}>{state[x] ? <Check size={14} aria-label="Done" /> : n + 1}</span>
                {x}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="px-5 py-5 sm:px-9">
        {step === 'Brief' && <BriefStep c={c} set={set} />}
        {step === 'Hook' && <HookStep c={c} set={set} />}
        {step === 'Script' && <ScriptStep c={c} set={set} />}
        {step === 'Captions' && <CaptionStep c={c} set={set} />}
        {step === 'Approve' && <ApproveStep c={c} set={set} goTo={setStep} />}
        {step === 'Live' && <LiveStep c={c} set={set} />}
        {step === 'Learn' && <LearnStep c={c} onOpen={onOpen} />}
      </div>
      <footer className="flex items-center justify-between gap-3 border-t border-ink-700 px-5 py-4 sm:px-9">
        <Button disabled={i === 0} onClick={() => setStep(STEPS[i - 1])}>Back</Button>
        <span className="text-xs text-muted" aria-live="polite">Step {i + 1} of {STEPS.length}</span>
        <Button variant="primary" disabled={i === STEPS.length - 1} onClick={() => setStep(STEPS[i + 1])}>{i < STEPS.length - 1 ? `Next: ${STEPS[i + 1]}` : 'Done'}</Button>
      </footer>
    </section>
  )
}

type StepProps = { c: ContentItem; set: (x: Partial<ContentItem>) => void }

/** Shown on every writing step when the creative agent has a draft for this item. */
function UseDraft({ children, onUse }: { children: string; onUse: () => void }) {
  const name = useAppState().profile.agents.creative.name
  return (
    <div className="well flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
      <span className="min-w-0 flex-1"><span className="block text-xs text-muted">{name} wrote</span><span className="line-clamp-3 whitespace-pre-wrap">{children}</span></span>
      <Button size="sm" onClick={onUse}>Use this</Button>
    </div>
  )
}
const newest = <T extends { contentItemId: string; createdAt: string; status: string }>(xs: T[], id: string) => xs.filter((x) => x.contentItemId === id && x.status !== 'killed').sort((a, b) => b.createdAt.localeCompare(a.createdAt))

function BriefStep({ c, set }: StepProps) {
  const draft = newest(useAppState().drafts.briefs, c.id)[0]
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {draft && <div className="sm:col-span-2"><UseDraft onUse={() => set({ objective: draft.objective || c.objective, audience: draft.audience || c.audience, talkingPoints: draft.talkingPoints || c.talkingPoints, cta: draft.cta || c.cta, claimSource: draft.claimSource || c.claimSource })}>{draft.objective || draft.talkingPoints}</UseDraft></div>}
      <Field label="Idea" className="sm:col-span-2">{(id) => <Input id={id} value={c.title} placeholder="One sentence. What is this post about?" onChange={(e) => set({ title: e.target.value })} />}</Field>
      <Field label="What it should do">{(id) => <Textarea id={id} value={c.objective} placeholder="e.g. Get builders to follow for the next demo" onChange={(e) => set({ objective: e.target.value })} />}</Field>
      <Field label="Who it is for">{(id) => <Textarea id={id} value={c.audience} onChange={(e) => set({ audience: e.target.value })} />}</Field>
      <Field label="Planned day">{(id) => <Input id={id} type="date" value={c.plannedDate} onChange={(e) => e.target.value && set({ plannedDate: e.target.value })} />}</Field>
      <Field label="Claims and where they come from" hint="Anything you cannot source stays out.">{(id) => <Input id={id} value={c.claimSource} onChange={(e) => set({ claimSource: e.target.value })} />}</Field>
    </div>
  )
}

function HookStep({ c, set }: StepProps) {
  const s = useAppState()
  const drafts = newest(s.drafts.hooks, c.id)
  const w = hookWinner(s.content, c.targets?.[0]?.platform ?? c.platform, 'h72')
  return (
    <fieldset className="grid gap-4">
      <legend className="mb-4 text-sm leading-relaxed">Write up to three, then pick the one the post opens with. {PLATFORM[w.platform]}: {w.answer}</legend>
      {(Object.keys(HOOK_FIELD) as HookKind[]).map((kind) => {
        const draft = drafts.find((d) => d.kind === kind && d.text !== c[HOOK_FIELD[kind]])
        const chosen = c.leadHook === kind
        return (
          <div key={kind} className={cx('grid gap-3 rounded-2xl p-4', 'well', chosen && 'ring-2 ring-inset ring-accent/70')}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm capitalize">{kind}</span>
              <span className="text-xs text-muted">{HOOK_HELP[kind]}</span>
              {w.winner === kind && <Badge tone="accent">Leading at 72h</Badge>}
              <label className="ml-auto flex min-h-7 cursor-pointer items-center gap-2 text-xs">
                <input type="radio" name={`lead-${c.id}`} className="size-4" checked={chosen} disabled={!c[HOOK_FIELD[kind]].trim()} onChange={() => set({ leadHook: kind })} /> Open with this
              </label>
            </div>
            <Input aria-label={`${kind} hook`} value={c[HOOK_FIELD[kind]]} onChange={(e) => set({ [HOOK_FIELD[kind]]: e.target.value, ...(!c.leadHook && e.target.value.trim() ? { leadHook: kind } : {}) })} />
            {draft && <UseDraft onUse={() => set({ [HOOK_FIELD[kind]]: draft.text, ...(c.leadHook ? {} : { leadHook: kind }) })}>{draft.text}</UseDraft>}
          </div>
        )
      })}
      {c.leadHook && c[HOOK_FIELD[c.leadHook]].trim() && <CoverMaker key={c.leadHook} id={c.id} hook={c[HOOK_FIELD[c.leadHook]]} by={s.profile.brandName || s.profile.creatorName} />}
    </fieldset>
  )
}

function ScriptStep({ c, set }: StepProps) {
  const draft = newest(useAppState().drafts.scripts, c.id)[0]
  return (
    <div className="grid gap-4">
      {c.leadHook && <p className="text-lg leading-snug font-medium">“{hookText(c, c.leadHook)}”</p>}
      {draft && draft.body !== c.talkingPoints && <UseDraft onUse={() => set({ talkingPoints: draft.body })}>{draft.body}</UseDraft>}
      <Field label="Script or talking points">{(id) => <Textarea id={id} rows={9} value={c.talkingPoints} onChange={(e) => set({ talkingPoints: e.target.value })} />}</Field>
      <Field label="Call to action">{(id) => <Input id={id} value={c.cta} onChange={(e) => set({ cta: e.target.value })} />}</Field>
    </div>
  )
}

function CaptionStep({ c, set }: StepProps) {
  const drafts = newest(useAppState().drafts.captions, c.id)
  const targets = c.targets ?? []
  const locked = targets.some((t) => t.status === 'approved' || t.status === 'scheduled')
  const [media, setMedia] = useState(c.mediaUrl ?? '')
  const error = mediaUrlError(media)
  const change = (p: Platform, x: Partial<PublishTarget>) => set({ targets: targets.map((t) => (t.platform === p ? { ...t, ...x } : t)) })
  const starting = (p: Platform) => {
    const d = drafts.find((x) => x.platform === p)
    return d ? [d.text, d.hashtags].filter((x) => x.trim()).join('\n\n') : p === 'x' ? c.xAdaptation || c.caption : p === 'tiktok' ? [c.caption, c.hashtags].filter((x) => x.trim()).join('\n\n') : c.caption
  }
  const toggle = (p: Platform) => set({ targets: targets.some((t) => t.platform === p) ? targets.filter((t) => t.platform !== p) : [...targets, { ...blank(p), caption: starting(p), scheduledAt: targets.find((t) => t.status === 'draft' && t.scheduledAt)?.scheduledAt || proposeTime(c.plannedDate) }] })

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Publish on">
        {PLATFORMS.map((p) => {
          const t = targets.find((x) => x.platform === p)
          const fixed = !!t && (t.status !== 'draft' || !!t.bufferPostId)
          return <button key={p} type="button" aria-pressed={!!t} disabled={fixed} onClick={() => toggle(p)} className={cx('flex min-h-10 items-center gap-2 rounded-full px-4 text-sm disabled:cursor-not-allowed', 'font-medium', t ? 'bg-accent/14 text-accent' : 'bg-fg/7 hover:bg-fg/12')}>{t && <Check size={14} aria-hidden />}{PLATFORM[p]}</button>
        })}
      </div>
      <Field label="Video or image link" hint={error ?? (locked ? 'Locked while a version is approved or in Buffer.' : 'A public https file link. Buffer fetches it when it publishes. TikTok needs one.')}>
        {(id) => <Input id={id} type="url" value={media} placeholder="https://" readOnly={locked} aria-invalid={!!error} onChange={(e) => setMedia(e.target.value)} onBlur={() => !error && media.trim() !== (c.mediaUrl ?? '') && set({ mediaUrl: media.trim() })} />}
      </Field>
      {!targets.length && <Empty title="Pick where this goes out">Each platform gets its own caption and its own time.</Empty>}
      <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(17rem,1fr))]">
        {targets.map((t) => {
          const editable = t.status === 'draft'
          const draft = drafts.find((d) => d.platform === t.platform)
          return (
            <div key={t.platform} className="well grid content-start gap-3 rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2"><span className="text-sm">{PLATFORM[t.platform]}</span>{!editable && <Badge tone={TARGET_TONE[t.status]}>{TARGET_STATUS[t.status]}</Badge>}</div>
              <Field label={`${PLATFORM[t.platform]} caption`}>{(id) => <Textarea id={id} rows={5} value={t.caption} readOnly={!editable} onChange={(e) => change(t.platform, { caption: e.target.value })} />}</Field>
              {editable && draft && !t.caption.includes(draft.text) && <UseDraft onUse={() => change(t.platform, { caption: starting(t.platform) })}>{draft.text}</UseDraft>}
              <Field label={`${PLATFORM[t.platform]} time`} hint="Your time zone">{(id) => <Input id={id} type="datetime-local" value={toLocalInput(t.scheduledAt)} readOnly={!editable} onChange={(e) => change(t.platform, { scheduledAt: fromLocalInput(e.target.value) })} />}</Field>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ApproveStep({ c, set, goTo }: StepProps & { goTo: (s: Step) => void }) {
  const s = useAppState()
  const who = s.profile.creatorName
  const live = useSyncStatus().mode === 'endpoint'
  const targets = c.targets ?? []
  const change = (p: Platform, x: Partial<PublishTarget>, item: Partial<ContentItem> = {}) => set({ ...item, targets: targets.map((t) => (t.platform === p ? { ...t, ...x } : t)) })
  if (!targets.length) return <Empty title="No platform versions yet"><Button className="mt-2" onClick={() => goTo('Captions')}>Write the captions</Button></Empty>
  return (
    <div className="grid gap-5">
      <p className="text-sm">Each platform is its own yes. Buffer publishes what you approve here, at that time, and nothing else.</p>
      <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(17rem,1fr))]">
        {targets.map((t) => {
          const name = PLATFORM[t.platform]
          // Approving a version approves the item it belongs to: one decision, one click.
          const blocked = t.status === 'draft' ? targetApproveError({ ...c, approval: 'approved' }, t, who) : null
          return (
            <DistortionWave key={t.platform} role="group" aria-label={`${name} version`} palette="green" revealed={t.status !== 'draft'} className="well overflow-hidden rounded-3xl"
              revealedContent={
                <div className="flex h-full flex-col gap-4 bg-stage p-5">
                  {t.status !== 'draft' && <>
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{name}</span><Badge tone={TARGET_TONE[t.status]}>{TARGET_STATUS[t.status]}</Badge></div>
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
                      {GO.includes(t.status) && <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-ok text-ink-950"><Check size={24} strokeWidth={2.5} aria-hidden /></span>}
                      <p className="text-xl font-medium tracking-tight">{RECEIPT[t.status]}</p>
                      <p className="text-sm text-muted tabular-nums">{t.scheduledAt ? shortDateTime(t.scheduledAt) : 'No time yet'}</p>
                      <p className="mt-2 line-clamp-3 max-w-sm text-xs leading-relaxed whitespace-pre-wrap text-muted">{t.caption}</p>
                    </div>
                    {t.error && <Notice tone="danger">{t.error}</Notice>}
                    {t.status === 'approved' && <p className="flex items-center gap-2 text-xs text-muted">{live ? <><StatusOrb state="connecting" /> Buffer picks this up within 5 minutes.</> : 'Saved in this browser. Buffer needs the Growth OS server.'}</p>}
                    {t.status === 'approved' && <Button onClick={() => change(t.platform, { status: 'draft' })}>Take it back</Button>}
                    {t.status === 'scheduled' && <ConfirmButton variant="danger" message={`Cancel ${name}? It will not be published.`} onConfirm={() => change(t.platform, { status: 'cancelled' })}>Cancel in Buffer</ConfirmButton>}
                    {t.status === 'failed' && <Button onClick={() => change(t.platform, t.bufferPostId ? { status: 'cancelled', retry: true, error: '' } : { status: 'draft', error: '' })}>Try again</Button>}
                    {t.status === 'cancelled' && !t.bufferPostId && <Button onClick={() => change(t.platform, { status: 'draft', error: '' })}>Back to draft</Button>}
                  </>}
                </div>
              }
            >
              <div className="flex h-full flex-col gap-4 bg-stage p-5">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{name}</span><Badge tone={TARGET_TONE.draft}>{TARGET_STATUS.draft}</Badge></div>
                {c.leadHook && <p className="text-xs text-muted">Opens with: {hookText(c, c.leadHook)}</p>}
                <p className="min-h-20 text-sm leading-relaxed whitespace-pre-wrap">{t.caption || 'No caption yet.'}</p>
                <p className="mt-auto text-sm tabular-nums">{t.scheduledAt ? shortDateTime(t.scheduledAt) : 'No time yet'}</p>
                {t.status === 'draft' && (blocked || t.error) && <Notice tone="danger">{t.error || blocked}</Notice>}
                {t.status === 'draft' && (blocked ? <Button onClick={() => goTo('Captions')}>Fix it</Button> : (
                  <ConfirmButton variant="primary" message={`Publish on ${name}, ${shortDateTime(t.scheduledAt)}?`} onConfirm={() => change(t.platform, { status: 'approved', error: '' }, c.approval === 'approved' && c.status !== 'needs_review' ? {} : { approval: 'approved', status: 'approved' })}>Approve {name}</ConfirmButton>
                ))}
              </div>
            </DistortionWave>
          )
        })}
      </div>
      {c.approval !== 'approved' && c.status !== 'published' && (
        <div className="flex flex-wrap items-center gap-3 border-t border-ink-700 pt-4 text-sm">
          <span className="text-muted">Not right yet?</span>
          <Button size="sm" onClick={() => set({ approval: 'changes_requested', status: 'draft' })} disabled={c.approval === 'changes_requested'}>{c.approval === 'changes_requested' ? 'Changes requested' : 'Request changes'}</Button>
        </div>
      )}
    </div>
  )
}

const GO: PublishTarget['status'][] = ['approved', 'scheduled', 'sent']
const RECEIPT: Record<PublishTarget['status'], string> = { draft: '', approved: 'Approved', scheduled: 'Scheduled in Buffer', sent: 'Live', failed: 'It did not go out', cancelled: 'Cancelled' }

function LiveStep({ c, set }: StepProps) {
  const now = useNow()
  const live = c.targets ?? []
  if (!live.length) return c.status === 'published' ? <p className="text-sm">Logged by hand: {c.url ? <a className="underline underline-offset-4" href={c.url} target="_blank" rel="noreferrer">open the post</a> : UNKNOWN}.</p> : <Empty title="Nothing is scheduled yet" />
  const value = (t: PublishTarget, k: Checkpoint) => {
    const m = t.checkpoints?.[k]
    if (m) return m.values.map((v) => `${v.name} ${v.value.toLocaleString('en-US')}${v.unit === 'percentage' ? '%' : ''}`)
    const due = Date.parse(t.scheduledAt) + CHECKPOINT_HOURS[k] * 3_600_000
    if (t.status !== 'sent' || now == null) return ['After it is live']
    return now < due ? [`Due ${shortDateTime(new Date(due).toISOString())}`] : now < due + 36 * 3_600_000 ? ['Waiting for Buffer'] : [UNKNOWN]
  }
  return (
    <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(17rem,1fr))]">
      {live.map((t) => (
        <article key={t.platform} aria-label={`${PLATFORM[t.platform]} results`} className="well rounded-2xl p-5 text-sm">
          <div className="flex items-center justify-between gap-2"><span>{PLATFORM[t.platform]}</span><Badge tone={TARGET_TONE[t.status]}>{TARGET_STATUS[t.status]}</Badge></div>
          <p className="mt-2 text-xs text-muted">{t.scheduledAt ? shortDateTime(t.scheduledAt) : 'No time yet'}</p>
          {t.liveUrl && <a href={t.liveUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block underline underline-offset-4">Open the live post</a>}
          {t.error && <div className="mt-2"><Notice tone="danger">{t.error}</Notice></div>}
          <dl className="mt-4 divide-y divide-ink-700 border-t border-ink-700">
            {(Object.keys(CHECKPOINT_LABEL) as Checkpoint[]).map((k) => (
              <div key={k} className="flex gap-4 py-2.5"><dt className="w-14 shrink-0 text-xs text-muted">{CHECKPOINT_LABEL[k]}</dt><dd className="text-xs leading-relaxed tabular-nums">{value(t, k).join(', ')}</dd></div>
            ))}
          </dl>
        </article>
      ))}
      {!c.leadHook && <div className="col-span-full"><Notice>No opening hook is set, so these numbers count for no hook format. <button type="button" className="underline" onClick={() => set({ leadHook: (Object.keys(HOOK_FIELD) as HookKind[]).find((k) => c[HOOK_FIELD[k]].trim()) })}>Use the first one written</button>.</Notice></div>}
    </div>
  )
}

function LearnStep({ c, onOpen }: { c: ContentItem; onOpen: (id: string) => void }) {
  const s = useAppState()
  const [platform, setPlatform] = useState<Platform>(c.targets?.[0]?.platform ?? c.platform)
  return (
    <div className="grid gap-5">
      <PlatformPills all={false} value={platform} onChange={(p) => p !== 'all' && setPlatform(p)} />
      <NextBriefCard platform={platform} onOpen={onOpen} />
      <p className="text-xs text-muted">{s.profile.agents.analyst.name} is asked to measure at 24h, 72h and 7 days. Platforms are never added together.</p>
    </div>
  )
}

/** The next brief, from the best measured post on one platform. */
export function NextBriefCard({ platform, onOpen }: { platform: Platform; onOpen: (id: string) => void }) {
  const s = useAppState()
  const idea = nextBrief(s.content, platform)
  if (!idea) return <Empty title={`Next ${PLATFORM[platform]} brief: ${UNKNOWN}`}>Two live posts need numbers at the same age before one can be called better.</Empty>
  return (
    <div className="glass edge rounded-3xl p-5">
      <p className="text-xs text-muted">Next {PLATFORM[platform]} brief, from {idea.learnedFrom}</p>
      <p className="mt-2 text-lg leading-snug font-medium">{idea.title}</p>
      <p className="mt-3 text-sm leading-relaxed whitespace-pre-line">{idea.talkingPoints.split('\n').slice(0, 2).join('\n')}</p>
      <Button variant="primary" className="mt-4" onClick={() => onOpen(startItem(platform, idea))}>Start this brief</Button>
    </div>
  )
}

