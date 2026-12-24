'use client'

import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, ConfirmButton, Field, Input, Notice, Select, Textarea } from '../components/ui'
import { HOOKS, hookText, rawMetrics, version } from '../lib/engine'
import { daysBetween, fromLocalInput, shortDateTime, toLocalInput } from '../lib/dates'
import { PLATFORM, PLATFORMS, TARGET_STATUS, TARGET_TONE } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { mediaUrlError, MIN_LEAD_MINUTES, targetApproveError } from '../lib/rules'
import { patch, useSyncStatus, useToday } from '../lib/store'
import { fmt } from '../lib/metrics'
import type { ContentItem, Platform, PublishTarget, TargetMetrics } from '../lib/types'

/** A starting caption for each platform from the brief: TikTok gets the hashtags, X its own adaptation. */
const startingCaption = (c: ContentItem, p: Platform) => {
  const caption = c.caption || [hookText(c) || c.title, c.cta].filter(Boolean).join('\n\n')
  return p === 'x' ? c.xAdaptation || caption : p === 'tiktok' ? [caption, c.hashtags].filter((s) => s.trim()).join('\n\n') : caption
}

/** Platform versions in flight: the media link is locked while any is approved or scheduled. */
const inFlight = (targets: PublishTarget[]) => targets.some((t) => t.status === 'approved' || t.status === 'scheduled')

/** Per-platform captions, times and approvals for one content item. Buffer publishes each approved version at its time. */
export function CrossPost({ item: c }: { item: ContentItem }) {
  const p = useProfile()
  const who = p.creatorName
  const mode = useSyncStatus().mode
  const targets = c.targets ?? []
  const [media, setMedia] = useState(c.mediaUrl ?? '')
  const mediaError = mediaUrlError(media)
  const locked = inFlight(targets)

  const save = (next: PublishTarget[]) => patch('content', c.id, { targets: next })
  const change = (platform: Platform, changes: Partial<PublishTarget>) => save(targets.map((t) => (t.platform === platform ? { ...t, ...changes } : t)))
  const add = (platform: Platform) => save([...targets, version(platform, startingCaption(c, platform))])
  const drop = (platform: Platform) => save(targets.filter((t) => t.platform !== platform))
  const saveMedia = () => {
    if (!mediaError && media.trim() !== (c.mediaUrl ?? '')) patch('content', c.id, { mediaUrl: media.trim() })
  }

  return (
    <fieldset className="grid gap-4 rounded-xl border border-ink-600 p-4">
      <legend className="px-1 text-xs text-muted">Publish through Buffer</legend>
      {mode !== 'endpoint' && (
        <Notice tone="accent">Buffer publishing runs on your Growth OS server. In this browser-only workspace, versions are saved here but nothing reaches Buffer.</Notice>
      )}
      <Field label="Media link" hint={mediaError ?? 'A public https file link (video or image). Buffer fetches it when it publishes, so it must not expire.'}>
        {(id) => (
          <Input
            id={id}
            type="url"
            placeholder="https://"
            value={media}
            readOnly={locked}
            aria-invalid={!!mediaError}
            title={locked ? 'Unapprove or cancel the approved and scheduled versions to change the media.' : undefined}
            onChange={(e) => setMedia(e.target.value)}
            onBlur={saveMedia}
          />
        )}
      </Field>
      {PLATFORMS.map((platform) => {
        const t = targets.find((x) => x.platform === platform)
        return t ? (
          <TargetRow key={platform} item={c} t={t} who={who} onChange={(changes) => change(platform, changes)} onRemove={() => drop(platform)} />
        ) : (
          <Button key={platform} variant="ghost" className="justify-start" onClick={() => add(platform)}>
            <Plus size={14} /> Add a {PLATFORM[platform]} version
          </Button>
        )
      })}
    </fieldset>
  )
}

function TargetRow({ item, t, who, onChange, onRemove }: { item: ContentItem; t: PublishTarget; who: string; onChange: (c: Partial<PublishTarget>) => void; onRemove: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const name = PLATFORM[t.platform]
  const editable = t.status === 'draft'
  const removable = (t.status === 'draft' || t.status === 'cancelled' || t.status === 'failed') && !t.bufferPostId
  const blocked = editable ? targetApproveError(item, t, who) : null
  const approveLabel = `Approve for Buffer (${who})`
  const sync = useSyncStatus()

  return (
    <div className="grid gap-3 rounded-lg border border-ink-700 p-3" data-testid={`target-${t.platform}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{name}</span>
        {t.retry && t.status === 'cancelled' ? <Badge tone="accent">Retrying</Badge> : <Badge tone={TARGET_TONE[t.status]}>{t.status === 'scheduled' && !t.bufferPostId ? 'UNKNOWN' : TARGET_STATUS[t.status]}</Badge>}
        {t.scheduledAt && t.status !== 'draft' && <span className="text-xs text-muted">{shortDateTime(t.scheduledAt)}</span>}
        {removable && (
          <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Remove the ${name} version`} onClick={onRemove}>
            <X size={14} />
          </Button>
        )}
      </div>
      <Field label={`${name} hook format`}>{id => <Select id={id} disabled={!editable} options={{ '': 'Use brief format', ...HOOKS }}
        value={t.hookKind ?? item.hookKind ?? ''} onChange={kind => onChange({ hookKind: kind || item.hookKind })}/>}</Field>
      <Field label={`${name} caption`}>{(id) => <Textarea id={id} rows={3} value={t.caption} readOnly={!editable} onChange={(e) => onChange({ caption: e.target.value })} />}</Field>
      <Field label={`${name} publish time`} hint={editable ? `Your time zone. At least ${MIN_LEAD_MINUTES} minutes ahead.` : undefined}>
        {(id) => <Input id={id} type="datetime-local" value={toLocalInput(t.scheduledAt)} readOnly={!editable} onChange={(e) => onChange({ scheduledAt: fromLocalInput(e.target.value) })} />}
      </Field>
      {/* A blocked approval stays visible until it is fixed, then clears itself. */}
      {((error && blocked) || t.error) && <Notice tone="danger">{(error && blocked) || t.error}</Notice>}
      {t.status === 'sent' && t.liveUrl && (
        <a className="text-sm text-accent underline" href={t.liveUrl} target="_blank" rel="noreferrer">
          Open the live {name} post
        </a>
      )}
      {t.status === 'sent' && t.metrics && <BufferMetrics m={t.metrics} />}
      {t.status === 'sent' && <details>
        <summary className="cursor-pointer text-sm">04 / Results at 24h, 72h and 7 days</summary>
        {(['24h', '72h', '168h'] as const).map(key => {
          const m = t.checkpoints?.[key]
          return <div className="my-3 text-sm" key={key}>{key === '168h' ? '7 days' : key}{m ? <BufferMetrics m={m} /> : ' / UNKNOWN'}</div>
        })}
      </details>}
      <div className="flex flex-wrap gap-2">
        {editable &&
          (blocked ? (
            <Button size="sm" variant="primary" onClick={() => setError(blocked)}>
              {approveLabel}
            </Button>
          ) : (
            <ConfirmButton key={`${t.hookKind ?? item.hookKind}:${t.caption}:${t.scheduledAt}:${item.mediaUrl}`} disabled={sync.pending || sync.mode === 'offline'} size="sm" variant="primary" message={`Publish this ${name} version through Buffer on ${shortDateTime(t.scheduledAt)}?`} onConfirm={() => { setError(null); onChange({ status: 'approved', hookKind: t.hookKind ?? item.hookKind, error: '' }) }}>
              {approveLabel}
            </ConfirmButton>
          ))}
        {t.status === 'approved' && (
          <Button size="sm" onClick={() => onChange({ status: 'draft' })}>
            Unapprove
          </Button>
        )}
        {(t.status === 'approved' || t.status === 'scheduled' || (t.status === 'failed' && t.bufferPostId)) && (
          <ConfirmButton size="sm" variant="danger" message={`Cancel the ${name} version? It will not be published.`} onConfirm={() => onChange({ status: 'cancelled' })}>
            Cancel
          </ConfirmButton>
        )}
        {t.status === 'failed' && (
          <Button size="sm" onClick={() => onChange(t.bufferPostId ? { status: 'cancelled', retry: true, error: '' } : { status: 'draft', error: '' })}>
            Retry
          </Button>
        )}
        {t.status === 'cancelled' && !t.bufferPostId && (
          <Button size="sm" onClick={() => onChange({ status: 'draft', error: '' })}>
            Back to draft
          </Button>
        )}
      </div>
      {t.status === 'approved' && sync.mode === 'endpoint' && <p className="text-xs text-faint">Awaiting confirmation from Buffer.</p>}
      {t.status === 'failed' && t.bufferPostId && <p className="text-xs text-faint">Retry removes the failed post from Buffer and returns this version to draft, so you can pick a new time and approve it again.</p>}
      {t.status === 'cancelled' && t.bufferPostId && (
        <p className="text-xs text-faint">{t.retry ? 'Awaiting cancellation by Buffer, then this version returns to draft.' : 'Cancellation requested. Awaiting confirmation from Buffer.'}</p>
      )}
    </div>
  )
}

/** Only the metrics Buffer reported, with when it measured them. Anything else is not shown, never shown as 0. */
function BufferMetrics({ m }: { m: TargetMetrics }) {
  const on = useToday()
  if (!m.values.length || !Number.isFinite(Date.parse(m.measuredAt))) return <p className="text-xs text-faint">Buffer has no metrics for this post yet (checked {shortDateTime(m.readAt)}).</p>
  return (
    <div className="grid gap-1">
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {m.values.filter(v => v.unit === 'count' && v.value > 0).map((v) => (
          <div key={v.type} className="flex gap-1">
            <dt className="text-muted">{v.name}</dt>
            <dd>{fmt(v.value, 0)}</dd>
          </div>
        ))}
        <div className="flex gap-1"><dt>Engagement Rate</dt><dd>{rawMetrics(m).rate == null ? 'UNKNOWN' : `${fmt(rawMetrics(m).rate)}%`}</dd></div>
      </dl>
      <p className="text-xs text-faint">From Buffer, measured {m.measuredAt} / {daysBetween(m.measuredAt.slice(0,10), on)}d old.</p>
    </div>
  )
}
