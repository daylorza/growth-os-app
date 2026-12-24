'use client'

import Link from 'next/link'
import { Clock, Plus, Search, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, CardTitle, Checkbox, ConfirmButton, CopyButton, Empty, Field, Input, Mono, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { cx } from '../lib/cx'
import { nowStamp, shortDateTime, today } from '../lib/dates'
import { CATEGORY, DISCOVERY_STATUS_LABEL, ENGAGEMENT_PLATFORM, INBOX_SOURCE, NEEDS_ACTION, REPLY_CHANNEL, REPLY_STATUS } from '../lib/labels'
import { alreadyHandled, campaignFor, channelFor, earlierContact, fillTemplate, isPostLink, isRepeatReply, keywordActivationError, matchKeywords, nextId, replyApproveError, replyRiskWarnings, sameRecipient } from '../lib/rules'
import { patch, remove, upsert, useAppState } from '../lib/store'
import type { CommentCategory, DiscoveryTarget, Engagement, EngagementPlatform, InboxSource, KeywordRule, LeadType, ReplyChannel, ReplyStatus, Resource } from '../lib/types'

const TABS: Record<string, { label: string; statuses: ReplyStatus[] }> = {
  todo: { label: 'Needs action', statuses: NEEDS_ACTION },
  approved: { label: 'Approved to post', statuses: ['approved'] },
  done: { label: 'Done', statuses: ['posted_by_day', 'sent_by_agent', 'dismissed'] },
}

export default function EngagementHub() {
  const s = useAppState()
  const [tab, setTab] = useState<keyof typeof TABS>('todo')
  const list = s.engagements
    .filter((e) => TABS[tab].statuses.includes(e.status))
    .sort((a, b) => Number(b.status === 'escalated') - Number(a.status === 'escalated') || b.createdAt.localeCompare(a.createdAt))

  return (
    <>
      <PageHeader eyebrow="Growth Loop // Single Inbox & Reply Engine" title="Unified inbox, Threads discovery & keyword campaigns">
        One inbox of record across TikTok, Threads, Instagram and Buffer Community — with repeat-contact dedupe, voice-grounded Threads reply drafts, staggered batching, and guarded keyword DMs.
      </PageHeader>

      <ReplyEngineSection />

      <div className="mt-4">
        <CommentForm />
      </div>

      <Card className="mt-4">
        <CardTitle right={<Badge tone="neutral">Single Inbox of Record</Badge>}>Unified Engagement Queue</CardTitle>
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter engagement queue">
          {Object.entries(TABS).map(([k, t]) => {
            const n = s.engagements.filter((e) => t.statuses.includes(e.status)).length
            return (
              <button
                key={k}
                onClick={() => setTab(k)}
                aria-pressed={tab === k}
                className={cx(
                  'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                  tab === k ? 'bg-accent text-[#fffaf7]' : 'glass-pill text-muted hover:text-fg',
                )}
              >
                {t.label} <span className="ml-1 opacity-80 tabular-nums">{n}</span>
              </button>
            )
          })}
        </div>
        {list.length === 0 ? (
          <Empty title={tab === 'todo' ? 'Inbox clear' : 'Nothing here yet'}>
            {tab === 'todo' && 'Paste the next comment or Buffer Community item above.'}
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {list.map((e) => (
              <EngagementCard key={e.id} e={e} />
            ))}
          </div>
        )}
      </Card>

      <Resources resources={s.resources} keywords={s.keywords} />
      <KeywordRules rules={s.keywords} resources={s.resources} />
      <CampaignAuditLog />
    </>
  )
}

/** Reply Engine: daily fresh Threads discovery, cross-spelling dedupe, grounded drafts, and stagger queue. */
function ReplyEngineSection() {
  const s = useAppState()
  const queries = s.settings.discoveryQueries?.length ? s.settings.discoveryQueries : ['applied to 100 jobs', 'ai workflow automation', 'building in public']
  const targets = s.discoveryTargets ?? []
  const [form, setForm] = useState({ query: queries[0] ?? 'applied to 100 jobs', author: '', postUrl: '', postText: '' })
  const [batchSize, setBatchSize] = useState(s.settings.staggerBatchSize ?? 3)
  const [intervalMin, setIntervalMin] = useState(s.settings.staggerIntervalMinutes ?? 45)
  const [staggerMsg, setStaggerMsg] = useState<string | null>(null)

  const addTarget = () => {
    if (!form.author.trim() || !form.postText.trim()) return
    const tempEng: Engagement = {
      id: 'TEMP',
      platform: 'threads',
      sourcePost: form.postUrl.trim(),
      author: form.author.trim(),
      comment: form.postText.trim(),
      keyword: '',
      category: 'question',
      draftReply: '',
      status: 'new',
      leadId: '',
      note: '',
      createdAt: '',
      updatedAt: '',
    }
    const priorEng = sameRecipient(tempEng, s.engagements).map((e) => e.id)
    const priorDisc = targets
      .filter((d) => d.author.replace(/^@/, '').toLowerCase() === form.author.trim().replace(/^@/, '').toLowerCase())
      .map((d) => d.id)
    const priorContactIds = [...priorEng, ...priorDisc]
    upsert('discoveryTargets', {
      id: nextId('D', targets),
      platform: 'threads',
      query: form.query.trim() || queries[0],
      author: form.author.trim(),
      postUrl: form.postUrl.trim() || 'https://example.com/threads/post',
      postText: form.postText.trim(),
      discoveredAt: nowStamp(),
      status: 'new',
      draftText: '',
      groundedRefs: [],
      groundedNotes: '',
      priorContactIds,
      staggerSlotAt: '',
      staggerBatch: 0,
      engagementId: '',
      note: priorContactIds.length ? `Dedupe warning: prior contact found (${priorContactIds.join(', ')}).` : '',
    })
    setForm({ ...form, author: '', postUrl: '', postText: '' })
  }

  const groundTarget = (d: DiscoveryTarget) => {
    const handle = d.author.replace(/^@/, '').trim()
    const isJob = /\b(job|jobs|resume|applied|interview)\b/i.test(`${d.postText} ${d.query}`)
    // Hard rule: person-first, zero links, zero pitches in replies to other people's posts.
    const opener = isJob
      ? `${handle}, the high-volume application loop is exhausting right now. Sending one short tailored example of how you think about their actual problem usually cuts through faster than tweaking another resume.`
      : `${handle}, appreciate you sharing this honestly. Most people only post the polished result and skip the messy middle.`
    const followUp = d.priorContactIds.length
      ? ' Good seeing you on here again — how has this week been going?'
      : ' What part has felt slowest lately?'
    const draftText = `${opener}${followUp}`
    patch('discoveryTargets', d.id, {
      draftText,
      status: 'drafted',
      groundedRefs: [],
      groundedNotes: `Grounded for ${s.profile.creatorName}'s voice · Person-first · no links, no pitch${d.priorContactIds.length ? ` · Prior contact: ${d.priorContactIds.join(', ')}` : ''}`,
    })
  }

  const runStagger = () => {
    const approved = targets.filter((d) => d.status === 'approved' && d.draftText.trim() && d.priorContactIds.length === 0)
    if (!approved.length) {
      setStaggerMsg('Approve at least one non-duplicate grounded draft before staggering.')
      return
    }
    const startMs = Date.now() + 15 * 60_000
    approved.forEach((d, idx) => {
      const batch = Math.floor(idx / Math.max(1, batchSize)) + 1
      const offsetMin = (batch - 1) * Math.max(5, intervalMin) + (idx % Math.max(1, batchSize)) * 4
      patch('discoveryTargets', d.id, {
        status: 'queued',
        staggerBatch: batch,
        staggerSlotAt: new Date(startMs + offsetMin * 60_000).toISOString(),
      })
    })
    setStaggerMsg(`Staggered ${approved.length} approved replies across ${Math.ceil(approved.length / Math.max(1, batchSize))} batch(es), ${intervalMin}m apart.`)
  }

  return (
    <Card>
      <CardTitle
        icon={<Search size={17} strokeWidth={1.6} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{targets.filter((d) => d.status === 'queued').length} stagger queued</Badge>
            <Button size="sm" variant="primary" onClick={runStagger}>
              <Clock size={13} /> Run stagger queue
            </Button>
          </div>
        }
      >
        Reply Engine // Threads Discovery &amp; Stagger Queue
      </CardTitle>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="font-medium text-fg">Active search terms:</span>
        {queries.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setForm({ ...form, query: q })}
            className={cx('rounded-full px-2.5 py-0.5 text-[11px] transition-colors', form.query === q ? 'bg-accent text-[#fffaf7]' : 'glass-pill text-fg hover:bg-white/75')}
          >
            &ldquo;{q}&rdquo;
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2">
          <label className="inline-flex items-center gap-1">
            Batch
            <input type="number" min={1} max={10} value={batchSize} onChange={(e) => setBatchSize(Math.max(1, Number(e.target.value)))} className="w-12 rounded-full border border-ink-600/45 bg-white/70 px-2 py-0.5 text-center text-xs" />
          </label>
          <label className="inline-flex items-center gap-1">
            Gap (m)
            <input type="number" min={5} max={240} value={intervalMin} onChange={(e) => setIntervalMin(Math.max(5, Number(e.target.value)))} className="w-14 rounded-full border border-ink-600/45 bg-white/70 px-2 py-0.5 text-center text-xs" />
          </label>
        </span>
      </div>

      {staggerMsg && <div className="mb-3"><Notice tone="ok">{staggerMsg}</Notice></div>}

      <form
        className="glass-inset mb-4 grid gap-3 rounded-2xl p-3.5 sm:grid-cols-[12rem_12rem_1fr]"
        onSubmit={(ev) => {
          ev.preventDefault()
          addTarget()
        }}
      >
        <Field label="Discovery query">{(id) => <Input id={id} value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} />}</Field>
        <Field label="Threads handle">{(id) => <Input id={id} placeholder="@handle" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />}</Field>
        <Field label="Post link">{(id) => <Input id={id} placeholder="https://..." value={form.postUrl} onChange={(e) => setForm({ ...form, postUrl: e.target.value })} />}</Field>
        <Field label="Their post" className="sm:col-span-3">
          {(id) => <Input id={id} placeholder="Paste the fresh Threads post to ground a reply against..." value={form.postText} onChange={(e) => setForm({ ...form, postText: e.target.value })} />}
        </Field>
        <div className="sm:col-span-3 flex justify-end">
          <Button type="submit" size="sm" variant="primary" disabled={!form.author.trim() || !form.postText.trim()}>
            <Plus size={13} /> Add discovery target
          </Button>
        </div>
      </form>

      {targets.length === 0 ? (
        <Empty title="No Threads discovery targets yet">Add a fresh target above or trigger the daily discovery sweep.</Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {targets.map((d) => {
            const dup = d.priorContactIds.length > 0
            const hasLink = /\b(?:https?:\/\/|www\.)\S+/i.test(d.draftText)
            return (
              <article key={d.id} className={cx('glass-inset rounded-2xl p-4', (dup || hasLink) && 'border-danger/45')}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Mono>{d.id}</Mono>
                  <Badge tone="neutral">{ENGAGEMENT_PLATFORM[d.platform]}</Badge>
                  <span className="font-medium text-fg">@{d.author.replace(/^@/, '')}</span>
                  <Badge tone="accent">&ldquo;{d.query}&rdquo;</Badge>
                  {d.staggerBatch > 0 && d.staggerSlotAt && (
                    <Badge tone="ok">Batch {d.staggerBatch} · {shortDateTime(d.staggerSlotAt)}</Badge>
                  )}
                  <span className="ml-auto">
                    <Badge tone={d.status === 'queued' || d.status === 'approved' ? 'ok' : d.status === 'drafted' ? 'accent' : 'neutral'}>
                      {DISCOVERY_STATUS_LABEL[d.status]}
                    </Badge>
                  </span>
                </div>
                <p className="mt-2 text-sm text-fg">&ldquo;{d.postText}&rdquo;</p>
                {dup && (
                  <div className="mt-2">
                    <Notice tone="danger">Already replied or in queue ({d.priorContactIds.join(', ')}). Blocked from stagger queue to avoid double-messaging.</Notice>
                  </div>
                )}
                {hasLink && (
                  <div className="mt-2">
                    <Notice tone="danger">No links in other people&apos;s replies. Remove the URL — links belong in your own first comment or bio.</Notice>
                  </div>
                )}
                {d.groundedNotes && <p className="mt-2 text-[11px] text-accent">{d.groundedNotes}</p>}
                <div className="mt-2">
                  <Field label="Person-first reply draft (no links, no pitch)">
                    {(id) => (
                      <Textarea
                        id={id}
                        rows={2}
                        value={d.draftText}
                        readOnly={d.status === 'queued' || d.status === 'completed'}
                        onChange={(e) => patch('discoveryTargets', d.id, { draftText: e.target.value, status: d.status === 'new' ? 'drafted' : d.status })}
                      />
                    )}
                  </Field>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {d.status !== 'queued' && d.status !== 'completed' && (
                    <Button size="sm" variant="secondary" onClick={() => groundTarget(d)}>
                      <Sparkles size={13} /> Draft person-first reply
                    </Button>
                  )}
                  {d.status === 'drafted' && !dup && !hasLink && d.draftText.trim() && (
                    <Button size="sm" variant="primary" onClick={() => patch('discoveryTargets', d.id, { status: 'approved' })}>
                      Approve ({s.profile.creatorName})
                    </Button>
                  )}
                  {d.draftText.trim() && <CopyButton text={d.draftText} label="Copy draft" />}
                  <ConfirmButton size="sm" variant="ghost" className="ml-auto" message={`Remove ${d.id}?`} onConfirm={() => remove('discoveryTargets', d.id)}>
                    <Trash2 size={13} />
                  </ConfirmButton>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function CommentForm() {
  const s = useAppState()
  const empty = { platform: 'tiktok' as EngagementPlatform, inboxSource: 'manual' as InboxSource, sourcePost: '', author: '', comment: '' }
  const [f, setF] = useState(empty)
  const matches = f.comment ? matchKeywords(f.comment, s.keywords, f.sourcePost) : []
  return (
    <Card>
      <CardTitle>Add a comment or mention</CardTitle>
      <form
        className="grid gap-3"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (!f.comment.trim()) return
          const rule = matches[0]
          const res = rule?.resourceId ? s.resources.find((r) => r.id === rule.resourceId) : undefined
          const draft = rule ? fillTemplate(rule.replyTemplate.replaceAll('{resource_url}', res?.url ?? ''), f.author) : ''
          upsert('engagements', {
            id: nextId('E', s.engagements),
            platform: f.platform,
            inboxSource: rule ? 'keyword_campaign' : f.inboxSource,
            sourcePost: f.sourcePost,
            author: f.author,
            comment: f.comment,
            keyword: matches.map((m) => m.keyword).join(', '),
            category: 'question',
            draftReply: draft,
            status: draft ? 'drafted' : 'new',
            leadId: '',
            note: '',
            createdAt: nowStamp(),
            updatedAt: nowStamp(),
          })
          setF(empty)
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[8rem_10rem_1fr_1fr]">
          <Field label="Platform">{(id) => <Select id={id} options={ENGAGEMENT_PLATFORM} value={f.platform} onChange={(platform) => setF({ ...f, platform })} />}</Field>
          <Field label="Inbox source">{(id) => <Select id={id} options={INBOX_SOURCE} value={f.inboxSource} onChange={(inboxSource) => setF({ ...f, inboxSource })} />}</Field>
          <Field label="Source post (ID or URL)">{(id) => <Input id={id} value={f.sourcePost} onChange={(e) => setF({ ...f, sourcePost: e.target.value })} />}</Field>
          <Field label="Handle" hint="Public handle only. No personal details.">
            {(id) => <Input id={id} value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} />}
          </Field>
        </div>
        <Field label="Comment">{(id) => <Textarea id={id} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} />}</Field>
        <div className="flex flex-wrap items-center gap-2">
          {matches.map((m) => (
            <Badge key={m.id} tone={m.active ? 'accent' : 'neutral'}>
              {m.keyword}
              {!m.active && ' · inactive'}
              {m.autoSend && ' · auto-send ON'}
            </Badge>
          ))}
          <Button type="submit" variant="primary" className="ml-auto" disabled={!f.comment.trim()}>
            <Plus size={16} /> Add to queue
          </Button>
        </div>
      </form>
    </Card>
  )
}

function EngagementCard({ e }: { e: Engagement }) {
  const s = useAppState()
  const [error, setError] = useState<string | null>(null)
  const set = (changes: Partial<Engagement>) => {
    patch('engagements', e.id, { ...changes, updatedAt: nowStamp() })
    setError(null)
  }
  const campaign = campaignFor(e, s.keywords)
  const resource = campaign && s.resources.find((r) => r.id === campaign.resourceId)
  const warnings = replyRiskWarnings(e.draftReply, s.profile.creatorName).filter((w) => !(campaign && w.startsWith('Mentions a DM')))
  const repeat = !campaign && isRepeatReply(e.draftReply, s.engagements, e.id)
  const already = sameRecipient(e, s.engagements)
  const contacted = already.filter(earlierContact)
  const locked = e.status === 'posted_by_day' || e.status === 'sent_by_agent' || e.status === 'dismissed'
  const answered = !locked && alreadyHandled(e)
  const link = /^https?:\/\/\S+$/.test(e.sourcePost.trim()) ? e.sourcePost.trim() : null
  const creative = s.profile.agents.creative.name
  const creativeLane = (['tiktok', 'threads', 'instagram'] as const).includes(e.platform as 'tiktok')
  const sendRequested = !!e.draftReply.trim() && s.handoffs.some((h) => h.to === 'creative' && h.refs?.some((r) => r.collection === 'engagement_queue' && r.id === e.id) && h.message.includes(e.draftReply))
  const channel = channelFor(e, s.keywords)
  const noTarget = channel === 'comment' && !(link && isPostLink(link))
  const sendBlocked = sendRequested ? `Already asked ${creative}` : answered || contacted.length ? 'Already answered or dismissed for this person. Check the conversation and reply yourself.' : noTarget ? 'Add the link to the post or comment first (not the profile).' : null
  const askToSend = () => {
    const who = e.author && `@${e.author.replace(/^@/, '')}`
    const where = [ENGAGEMENT_PLATFORM[e.platform], e.account, who].filter(Boolean).join(' · ')
    const how = channel === 'dm' ? `Channel: direct message. Send it in your conversation with ${who || 'them'}. Do not post it as a comment.` : `Channel: comment reply. Post it as a public reply under their comment on ${link}. Do not DM them.`
    const earlier = already.length ? ` Earlier items for this person: ${already.map((o) => `${o.id} (${REPLY_STATUS[o.status]}${o.note ? `: ${o.note}` : ''})`).join('; ')}. If any of them already covered this, do not send.` : ''
    upsert('handoffs', {
      id: nextId('H', s.handoffs),
      from: 'creator',
      to: 'creative',
      itemId: `AUDIT-${today()}`,
      type: 'question',
      message: `Send the approved reply on ${e.id} (${where}${link ? `, ${link}` : ''}). ${how}\n\nFirst open your conversation with them and the comment's replies: if ${s.profile.creatorName} already messaged them this link or answered there, do not send; set ${e.id} to status dismissed and add "Not sent: already DM'd by the creator, <date>" (or "already replied") to its note instead.${earlier} Otherwise send exactly this text, once:\n\n${e.draftReply}\n\nThen mark it done: PATCH /api/engagement-queue/${e.id} with status sent_by_agent (reply text unchanged) and add "Sent by the creative agent, <time>" to its note.`,
      refs: [{ collection: 'engagement_queue', id: e.id }],
      createdAt: nowStamp(),
      acknowledged: false,
    })
  }

  const flagLead = (type: LeadType) => {
    const id = nextId('L', s.leads)
    upsert('leads', {
      id,
      handle: e.author,
      platform: e.platform,
      type,
      status: 'new',
      summary: e.comment.slice(0, 200),
      nextStep: `${s.profile.creatorName} to review`,
      source: `${e.id} · ${e.sourcePost}`,
      revenueEvidence: '',
      createdAt: today(),
    })
    set({ leadId: id })
  }

  return (
    <article className={cx('glass-inset rounded-2xl p-4', e.status === 'escalated' ? 'border-danger/50' : '')}>
      <header className="flex flex-wrap items-center gap-2 text-xs">
        <Mono>{e.id}</Mono>
        <Badge tone="neutral">{ENGAGEMENT_PLATFORM[e.platform]}{e.account ? ` · ${e.account}` : ''}</Badge>
        <Badge tone={channel === 'dm' ? 'accent' : 'neutral'}>{REPLY_CHANNEL[channel]}</Badge>
        {e.inboxSource && e.inboxSource !== 'manual' && <Badge tone="neutral">{INBOX_SOURCE[e.inboxSource]}</Badge>}
        {e.author && <span className="font-medium text-fg">@{e.author.replace(/^@/, '')}</span>}
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            Open on {ENGAGEMENT_PLATFORM[e.platform]} ↗
          </a>
        ) : (
          e.sourcePost && <span className="truncate text-faint">on {e.sourcePost}</span>
        )}
        {e.keyword && <Badge tone="accent">{e.keyword}</Badge>}
        <span className="ml-auto"><Badge tone={e.status === 'escalated' ? 'danger' : e.status === 'approved' || e.status === 'sent_by_agent' ? 'ok' : 'neutral'}>{e.status === 'sent_by_agent' ? `Sent by ${creative}` : REPLY_STATUS[e.status]}</Badge></span>
      </header>
      <p className="mt-3 text-sm text-fg">&ldquo;{e.comment}&rdquo;</p>
      {e.note && <p className="mt-1 text-xs text-muted">Note: {e.note}</p>}

      <div className="mt-3 grid gap-3 sm:grid-cols-[14rem_1fr]">
        <Field label="Category">
          {(id) => (
            <Select
              id={id}
              disabled={locked}
              options={CATEGORY}
              value={e.category}
              onChange={(category: CommentCategory) => set(category === 'sensitive' ? { category, status: 'escalated' } : { category })}
            />
          )}
        </Field>
        <Field label="Draft reply in your voice">
          {(id) => (
            <Textarea
              id={id}
              disabled={locked || e.status === 'approved'}
              value={e.draftReply}
              onChange={(ev) => set({ draftReply: ev.target.value, status: e.status === 'new' && ev.target.value ? 'drafted' : e.status })}
            />
          )}
        </Field>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[14rem_1fr]">
        <Field label="Send as">
          {(id) => <Select id={id} disabled={locked || e.status === 'approved'} options={REPLY_CHANNEL} value={channel} onChange={(c: ReplyChannel) => set({ channel: c })} />}
        </Field>
        <Field label="Link to the post or comment">
          {(id) => <Input id={id} disabled={locked} value={e.sourcePost} placeholder="https://www.tiktok.com/@you/video/…" onChange={(ev) => set({ sourcePost: ev.target.value })} />}
        </Field>
      </div>
      {creativeLane && e.status === 'approved' && noTarget && !sendRequested && <Notice>Comment reply without a link to the post or comment. Add it before sending via {creative}.</Notice>}
      {campaign && (
        <p className="mt-2 text-xs text-muted">
          Campaign DM: <Mono>{campaign.keyword}</Mono>{resource ? ` → ${resource.name}` : ''}{campaign.autoSend ? ' · Auto-send guard ON' : ' · Manual approval'}
        </p>
      )}
      {answered && <Notice tone="danger">Already answered: {e.note}. Don&apos;t send this again.</Notice>}
      {already.length > 0 && (
        <Notice tone={contacted.length ? 'danger' : 'neutral'}>
          {contacted.length ? 'Earlier contact with' : 'Already in the queue for'} @{e.author.replace(/^@/, '')}: {already.map((o) => `${o.id} (${REPLY_STATUS[o.status]}${alreadyHandled(o) ? ', answered' : ''})`).join(', ')}. Don&apos;t DM them twice.
        </Notice>
      )}
      {(warnings.length > 0 || repeat || error) && (
        <div className="mt-2 flex flex-col gap-1">
          {error && <Notice tone="danger">{error}</Notice>}
          {warnings.map((w) => <Notice key={w}>{w}</Notice>)}
          {repeat && <Notice>Same reply used elsewhere. Make it specific to this comment.</Notice>}
        </div>
      )}
      {e.category === 'sensitive' && (
        <Notice tone="danger">Sensitive: threats, harassment, legal or financial claims, personal info, disputes, security or client complaints go to {s.profile.creatorName}. Do not argue, delete or block.</Notice>
      )}

      {!locked && (
        <footer className="mt-3 flex flex-wrap items-center gap-2">
          {e.status !== 'approved' ? (
            <Button size="sm" variant="primary" onClick={() => {
              const err = replyApproveError(e, s.profile.creatorName)
              if (err) setError(err)
              else set({ status: 'approved' })
            }}>
              Approve reply ({s.profile.creatorName})
            </Button>
          ) : (
            <>
              <CopyButton text={e.draftReply} label="Copy reply" />
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" className="glass-pill rounded-full px-3 py-1 text-xs font-medium hover:bg-white/80">
                  Open to reply ↗
                </a>
              )}
              {creativeLane && (
                <ConfirmButton size="sm" disabled={!!sendBlocked} message={`Ask ${creative} to send this exact reply as a ${REPLY_CHANNEL[channel].toLowerCase()} on ${ENGAGEMENT_PLATFORM[e.platform]}?`} onConfirm={askToSend} title={sendBlocked ?? `${creative} sends it on its next run`}>
                  {sendRequested ? `Asked ${creative} to send` : `Send via ${creative}`}
                </ConfirmButton>
              )}
              <Button size="sm" variant="primary" onClick={() => set({ status: 'posted_by_day' })}>I posted it</Button>
              <Button size="sm" variant="ghost" onClick={() => set({ status: 'drafted' })}>Edit again</Button>
            </>
          )}
          {e.status !== 'escalated' && <Button size="sm" variant="ghost" onClick={() => set({ status: 'escalated' })}>Escalate to {s.profile.creatorName}</Button>}
          {['client_inquiry', 'collaboration'].includes(e.category) && !e.leadId && (
            <Button size="sm" onClick={() => flagLead(e.category === 'collaboration' ? 'collaboration' : 'client_inquiry')}>Flag as lead</Button>
          )}
          {e.leadId && <Link href="/revenue" className="text-xs text-accent underline">Lead {e.leadId}</Link>}
          <Button
            size="sm"
            className="ml-auto"
            title="You already answered this in the app. Marks it done so nobody answers again."
            onClick={() => set({ status: 'posted_by_day', note: [e.note.trim(), `Manually replied by ${s.profile.creatorName}, ${nowStamp()}`].filter(Boolean).join(' · ') })}
          >
            Manually replied
          </Button>
          <Button size="sm" variant="ghost" onClick={() => set({ status: 'dismissed' })}>Dismiss</Button>
        </footer>
      )}
    </article>
  )
}

function Resources({ resources, keywords }: { resources: Resource[]; keywords: KeywordRule[] }) {
  const empty = { name: '', url: '', description: '' }
  const [f, setF] = useState(empty)
  const valid = f.name.trim() && /^https:\/\/\S+$/.test(f.url.trim())
  return (
    <Card className="mt-4">
      <CardTitle>Resources</CardTitle>
      <p className="mb-4 text-sm text-muted">What you give out: guides, templates, product links. Keyword campaigns deliver one of these, and only these.</p>
      <div className="flex flex-col gap-2">
        {resources.map((r) => (
          <div key={r.id} className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
            <Mono>{r.id}</Mono>
            <span className="font-medium">{r.name}</span>
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-accent hover:underline">{r.url}</a>
            {r.description && <span className="w-full text-xs text-muted">{r.description}</span>}
            <CopyButton text={r.url} label="Copy link" />
            <ConfirmButton
              size="sm"
              variant="ghost"
              message={`Delete resource ${r.name}? Campaigns using it switch off.`}
              onConfirm={() => {
                for (const k of keywords.filter((x) => x.resourceId === r.id)) patch('keywords', k.id, { resourceId: '', approvedResource: '', active: false, autoSend: false })
                remove('resources', r.id)
              }}
            >
              <Trash2 size={14} /> Delete
            </ConfirmButton>
          </div>
        ))}
        {!resources.length && <Empty title="No resources yet" />}
      </div>
      <form
        className="mt-4 grid gap-2 sm:grid-cols-[12rem_1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          upsert('resources', { id: nextId('RS', resources), name: f.name.trim(), url: f.url.trim(), description: f.description.trim() })
          setF(empty)
        }}
      >
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name" aria-label="Resource name" />
        <Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https:// link (no tracking params)" aria-label="Resource link" />
        <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What it is (optional)" aria-label="Resource description" />
        <Button type="submit" disabled={!valid}>Add resource</Button>
      </form>
    </Card>
  )
}

function PostUrls({ id, urls, onChange }: { id: string; urls: string[]; onChange: (urls: string[]) => void }) {
  const [text, setText] = useState(urls.join('\n'))
  const parsed = text.split(/\s+/).map((u) => u.trim()).filter(Boolean)
  const bad = parsed.filter((u) => !/^https?:\/\/\S+$/.test(u))
  return (
    <>
      <Textarea
        id={id}
        rows={3}
        value={text}
        placeholder={'https://www.tiktok.com/@you/video/…\nhttps://www.tiktok.com/@you/video/…'}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const next = parsed.filter((u) => /^https?:\/\/\S+$/.test(u))
          if (next.join('\n') !== urls.join('\n')) onChange(next)
        }}
      />
      {bad.length > 0 && <span className="text-xs text-warn">Not a link, will be skipped: {bad.join(', ')}</span>}
    </>
  )
}

function autoSendError(r: KeywordRule, resources: Resource[]): string | null {
  if (!r.active) return 'Activate this campaign before enabling auto-send.'
  if (!/\bdm\b/i.test(r.deliveryMethod)) return 'Set Delivery method to a DM (e.g. TikTok DM) before enabling auto-send.'
  const res = resources.find((x) => x.id === r.resourceId)
  if (!res || !/^https:\/\/\S+$/.test(res.url)) return 'Link a valid https resource before enabling auto-send.'
  if (!r.postUrls?.length) return 'Add at least one specific post URL. Wildcard auto-send is refused by the server.'
  const rendered = r.replyTemplate.replaceAll('{resource_url}', res.url)
  if (!rendered.includes(res.url)) return 'Include {resource_url} (or the exact resource link) in the DM template.'
  return null
}

function KeywordRules({ rules, resources }: { rules: KeywordRule[]; resources: Resource[] }) {
  const s = useAppState()
  const senderConnected = s.integrations?.keywordDmSender === 'connected'
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [newKw, setNewKw] = useState('')
  const set = (r: KeywordRule, changes: Partial<KeywordRule>) => {
    const next = { ...r, ...changes }
    const actErr = keywordActivationError(next)
    const autoErr = next.autoSend ? autoSendError(next, resources) : null
    patch('keywords', r.id, {
      ...changes,
      ...(actErr ? { active: false, autoSend: false } : {}),
      ...(autoErr ? { autoSend: false } : {}),
    })
  }
  return (
    <Card className="mt-4">
      <CardTitle icon={<ShieldCheck size={17} strokeWidth={1.6} />}>Keyword campaigns (AGENT · JOB · REVAMP)</CardTitle>
      <p className="mb-4 text-sm text-muted">
        Per-campaign auto-send is OFF by default. Only you can turn it on, and the server refuses anything except that campaign&apos;s exact DM on that campaign&apos;s specific posts.
      </p>
      <div className="flex flex-col gap-3">
        {rules.map((r) => (
          <details key={r.id} className="glass-inset group rounded-2xl">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2.5 px-4 py-3">
              <span className="font-mono text-sm font-semibold">{r.keyword}</span>
              <Badge tone={r.active ? 'ok' : 'neutral'}>{r.active ? 'Active' : 'Inactive'}</Badge>
              <Badge tone={r.autoSend ? 'accent' : 'neutral'}>{r.autoSend ? 'Auto-send ON' : 'Auto-send OFF'}</Badge>
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{r.approvedResource || 'No approved resource yet'}</span>
            </summary>
            <div className="grid gap-3 border-t border-ink-600/30 p-4 sm:grid-cols-2">
              <Field label="Resource">
                {(id) => (
                  <Select
                    id={id}
                    options={{ '': 'Choose a resource', ...Object.fromEntries(resources.map((x) => [x.id, x.name])) }}
                    value={r.resourceId ?? ''}
                    onChange={(resourceId: string) => {
                      const x = resources.find((y) => y.id === resourceId)
                      set(r, { resourceId, approvedResource: x ? `${x.name}: ${x.url}` : '' })
                    }}
                  />
                )}
              </Field>
              <Field label="Delivery method" hint="e.g. TikTok DM, Threads DM">{(id) => <Input id={id} value={r.deliveryMethod} onChange={(e) => set(r, { deliveryMethod: e.target.value })} />}</Field>
              <Field label="Exact CTA" className="sm:col-span-2">
                {(id) => (
                  <>
                    <p className="text-xs text-faint">What you say in the video. New CTA per line.</p>
                    <Textarea id={id} rows={3} value={r.cta} onChange={(e) => set(r, { cta: e.target.value })} />
                  </>
                )}
              </Field>
              <Field label="Only on these posts" hint="One link per line. Specific post URLs are required to enable auto-send." className="sm:col-span-2">
                {(id) => <PostUrls id={id} urls={r.postUrls ?? []} onChange={(postUrls) => set(r, { postUrls })} />}
              </Field>
              <Field label="Starting reply (edit per comment)" hint="{name} becomes their handle; {resource_url} becomes the linked resource URL." className="sm:col-span-2">
                {(id) => <Textarea id={id} value={r.replyTemplate} onChange={(e) => set(r, { replyTemplate: e.target.value })} />}
              </Field>
              <div className="glass-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 sm:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-fg">Per-campaign auto-send switch (creator only)</span>
                  {!senderConnected && <Badge tone="warn">No sender connected</Badge>}
                </div>
                <Checkbox
                  checked={!!r.autoSend}
                  strike={false}
                  label={r.autoSend ? 'Enabled' : !senderConnected ? 'Off · no sender connected' : 'Off (default)'}
                  onChange={(on) => {
                    if (!on) {
                      setErrors({ ...errors, [r.id]: '' })
                      patch('keywords', r.id, { autoSend: false })
                      return
                    }
                    const err = autoSendError(r, resources)
                    setErrors({ ...errors, [r.id]: err ?? '' })
                    if (!err) patch('keywords', r.id, { autoSend: true })
                  }}
                />
              </div>
              {errors[r.id] && <div className="sm:col-span-2"><Notice tone="danger">{errors[r.id]}</Notice></div>}
              <div className="flex gap-2 sm:col-span-2">
                <Button
                  size="sm"
                  variant={r.active ? 'secondary' : 'primary'}
                  onClick={() => {
                    const err = r.active ? null : keywordActivationError(r)
                    setErrors({ ...errors, [r.id]: err ?? '' })
                    if (!err) patch('keywords', r.id, { active: !r.active, ...(r.active ? { autoSend: false } : {}) })
                  }}
                >
                  {r.active ? 'Deactivate' : 'Activate'}
                </Button>
                <ConfirmButton size="sm" variant="ghost" className="ml-auto" message={`Delete keyword ${r.keyword}?`} onConfirm={() => remove('keywords', r.id)}>
                  <Trash2 size={14} /> Delete
                </ConfirmButton>
              </div>
            </div>
          </details>
        ))}
      </div>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const kw = newKw.trim().toUpperCase()
          if (!kw) return
          upsert('keywords', { id: nextId('K', rules), keyword: kw, approvedResource: '', deliveryMethod: 'TikTok DM', cta: '', replyTemplate: 'Hey {name}! Here is the link: {resource_url}', active: false, autoSend: false, resourceId: '', postUrls: [] })
          setNewKw('')
        }}
      >
        <Input value={newKw} onChange={(e) => setNewKw(e.target.value)} placeholder="New keyword (e.g. REVAMP)" aria-label="New keyword" />
        <Button type="submit" disabled={!newKw.trim()}>Add keyword</Button>
      </form>
    </Card>
  )
}

function CampaignAuditLog() {
  const s = useAppState()
  const logs = s.campaignLogs ?? []
  return (
    <Card className="mt-4">
      <CardTitle right={<Badge tone="neutral">{logs.length} logged</Badge>}>Keyword DM Fulfillment Audit Log</CardTitle>
      {logs.length === 0 ? (
        <Empty title="No keyword DMs sent yet">Every verified keyword DM fulfillment is logged here with who, when, and which post.</Empty>
      ) : (
        <div className="overflow-x-auto" role="region" aria-label="Keyword DM fulfillment log" tabIndex={0}>
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="text-[10px] tracking-[0.12em] text-muted uppercase">
              <tr className="border-b border-ink-600/35">
                <th scope="col" className="py-2 pr-3 font-medium">When</th>
                <th scope="col" className="py-2 pr-3 font-medium">Keyword</th>
                <th scope="col" className="py-2 pr-3 font-medium">Recipient</th>
                <th scope="col" className="py-2 pr-3 font-medium">Post</th>
                <th scope="col" className="py-2 font-medium">Sent By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-600/20">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 tabular-nums text-muted">{shortDateTime(l.sentAt)}</td>
                  <td className="py-2 pr-3"><Badge tone="accent">{l.keyword}</Badge></td>
                  <td className="py-2 pr-3 font-medium">{l.recipient}</td>
                  <td className="max-w-xs truncate py-2 pr-3 text-muted">{l.postUrl}</td>
                  <td className="py-2 text-muted">{l.sentBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
