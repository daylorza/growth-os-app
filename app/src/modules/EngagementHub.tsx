'use client'

import Link from 'next/link'
import { Plus, Trash2 } from 'lucide-react'
import { groundingFor, nextSlot, ungrounded } from '@growth-os/contracts/dist/src/engine'
import { memo, useEffect, useMemo, useState } from 'react'
import { Segmented } from '../components/fx'
import { Badge, Button, Card, CardTitle, ConfirmButton, CopyButton, Empty, Field, Input, Mono, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { cx } from '../lib/cx'
import { nowStamp, shortDateTime, today } from '../lib/dates'
import { CATEGORY, ENGAGEMENT_PLATFORM, NEEDS_ACTION, REPLY_CHANNEL, REPLY_STATUS } from '../lib/labels'
import { alreadyHandled, campaignFor, channelFor, earlierContact, fillTemplate, isPostLink, isRepeatReply, keywordActivationError, matchKeywords, nextId, replyApproveError, replyRiskWarnings, sameRecipient } from '../lib/rules'
import { getState, patch, remove, upsert, useAppState, useSyncStatus } from '../lib/store'
import type { CommentCategory, Engagement, EngagementPlatform, KeywordRule, LeadType, ReplyChannel, ReplyStatus, Resource } from '../lib/types'

import { AutoSend, DeliveryLog, ReplySettings } from './Campaigns'

const TABS: Record<string, { label: string; statuses: ReplyStatus[]; kind?: 'inbound' | 'outreach' }> = {
  todo: { label: 'Needs action', statuses: NEEDS_ACTION, kind: 'inbound' },
  targets: { label: 'Reply targets', statuses: NEEDS_ACTION, kind: 'outreach' },
  approved: { label: 'Approved to post', statuses: ['approved'] },
  done: { label: 'Done', statuses: ['posted_by_day', 'sent_by_agent', 'dismissed'] },
}

export default function EngagementHub() {
  const s = useAppState()
  const [tab, setTab] = useState<keyof typeof TABS>('todo')
  const [channel, setChannel] = useState<EngagementPlatform | 'all'>('all')
  const inTab = (e: Engagement, t: (typeof TABS)[string]) => t.statuses.includes(e.status) && (!t.kind || (e.kind ?? 'inbound') === t.kind)

  const [more, setMore] = useState(false)
  // A link to one item (search, the waiting list) opens the tab that holds it.
  // Next.js App Router updates same-page hashes via history.pushState without firing hashchange, so also catch clicks on hash links.
  useEffect(() => {
    const open = (explicitId?: string) => {
      const id = explicitId ?? decodeURIComponent(window.location.hash.slice(1))
      if (id === 'campaigns') setMore(true)
      const e = getState().engagements.find((x) => x.id === id)
      if (e) {
        setChannel('all')
        setTab(Object.keys(TABS).find((k) => inTab(e, TABS[k])) ?? 'todo')
      }
      if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: 'start' }))
    }
    const onHash = () => open()
    const onClick = (ev: MouseEvent) => {
      const a = (ev.target as HTMLElement | null)?.closest?.('a[href*="#"]') as HTMLAnchorElement | null
      if (!a) return
      const hash = a.hash.slice(1)
      if (hash && (a.pathname === window.location.pathname || a.getAttribute('href')?.startsWith('#'))) {
        requestAnimationFrame(() => open(decodeURIComponent(hash)))
      }
    }
    open()
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onHash)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onHash)
      document.removeEventListener('click', onClick)
    }
  }, [])

  const list = useMemo(
    () =>
      s.engagements
        .filter((e) => inTab(e, TABS[tab]) && (channel === 'all' || e.platform === channel))
        .sort((a, b) => Number(b.status === 'escalated') - Number(a.status === 'escalated') || b.createdAt.localeCompare(a.createdAt)),
    [s.engagements, tab, channel],
  )
  const tabCounts = useMemo(
    () => Object.fromEntries(Object.entries(TABS).map(([k, t]) => [k, s.engagements.filter((e) => inTab(e, t)).length])),
    [s.engagements],
  )

  return (
    <>
      <PageHeader eyebrow="Inbox" title="Everyone who needs an answer">
        One queue for TikTok, Threads, X and Instagram, including Buffer's inbox. Approve a reply, then post it yourself.
      </PageHeader>

      <Card>
        <div className="mb-3">
          <Segmented label="Filter engagement queue" value={tab} onChange={setTab} options={Object.entries(TABS).map(([k, t]) => [k, <>{t.label} <span className="text-xs text-muted tabular-nums">{tabCounts[k]}</span></>] as const)} />
        </div>
        <div className="mb-5">
          <Segmented size="sm" label="Channel" value={channel} onChange={setChannel} options={(['all', ...Object.keys(ENGAGEMENT_PLATFORM)] as (EngagementPlatform | 'all')[]).map((p) => [p, p === 'all' ? 'All channels' : ENGAGEMENT_PLATFORM[p]] as const)} />
        </div>
        {list.length === 0 ? (
          <Empty title={tab === 'todo' ? 'Inbox clear' : 'Nothing here yet'}>
            {tab === 'todo' && 'New comments arrive here when the Growth OS server is connected. You can also add one below.'}
            {tab === 'targets' && 'Add a search term under Reply targets to get fresh ones each day.'}
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {list.map((e) => (
              <EngagementCard key={e.id} e={e} />
            ))}
          </div>
        )}
      </Card>

      <div className="mt-5"><CommentForm /></div>
      <details className="mt-5" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary className="glass edge flex min-h-12 cursor-pointer items-center rounded-3xl px-5 text-sm sm:px-6">Campaigns, resources and reply settings</summary>
      <ReplySettings />
      <div id="campaigns" className="scroll-mt-20"><KeywordRules rules={s.keywords} resources={s.resources} /></div>
      <DeliveryLog />
      <Resources resources={s.resources} keywords={s.keywords} />
      </details>
    </>
  )
}

function CommentForm() {
  const s = useAppState()
  const empty = { platform: 'tiktok' as EngagementPlatform, sourcePost: '', author: '', comment: '' }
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
          const draft = rule ? fillTemplate(rule.replyTemplate, f.author).replaceAll('{link}', s.resources.find((r) => r.id === rule.resourceId)?.url ?? '') : ''
          upsert('engagements', {
            id: nextId('E', s.engagements),
            ...f,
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
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr]">
          <Field label="Platform">{(id) => <Select id={id} options={ENGAGEMENT_PLATFORM} value={f.platform} onChange={(platform) => setF({ ...f, platform })} />}</Field>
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

const EngagementCard = memo(function EngagementCard({ e }: { e: Engagement }) {
  const s = useAppState()
  const [error, setError] = useState<string | null>(null)
  const set = (changes: Partial<Engagement>) => {
    patch('engagements', e.id, { ...changes, updatedAt: nowStamp() })
    setError(null)
  }
  // A DM from an active campaign is the approved delivery, and its text is meant to repeat.
  const campaign = useMemo(() => campaignFor(e, s.keywords), [e, s.keywords])
  const resource = campaign && s.resources.find((r) => r.id === campaign.resourceId)
  const warnings = useMemo(() => replyRiskWarnings(e.draftReply, s.profile.creatorName).filter((w) => !(campaign && w.startsWith('Mentions a DM'))), [e.draftReply, s.profile.creatorName, campaign])
  const repeat = useMemo(() => !campaign && isRepeatReply(e.draftReply, s.engagements, e.id), [campaign, e.draftReply, s.engagements, e.id])
  const already = useMemo(() => sameRecipient(e, s.engagements), [e, s.engagements])
  const contacted = useMemo(() => already.filter(earlierContact), [already])
  const grounding = useMemo(() => groundingFor({ ...e, note: e.note ?? '' }, { engagements: s.engagements, keywords: s.keywords, resources: s.resources, brief: s.brief }), [e, s.engagements, s.keywords, s.resources, s.brief])
  const loose = useMemo(() => (e.draftReply.trim() ? ungrounded(e.draftReply, grounding, e.comment) : []), [e.draftReply, grounding, e.comment])
  const locked = e.status === 'posted_by_day' || e.status === 'sent_by_agent' || e.status === 'dismissed'
  const answered = !locked && alreadyHandled(e)
  const link = /^https?:\/\/\S+$/.test(e.sourcePost.trim()) ? e.sourcePost.trim() : null
  const creative = s.profile.agents.creative.name
  const live = useSyncStatus().mode === 'endpoint'
  // Handing a reply to the creative agent needs the server. In a browser-only workspace nobody is listening.
  const creativeLane = live && (['tiktok', 'threads', 'instagram'] as const).includes(e.platform as 'tiktok')
  // A send request counts only for the text it carried: after the reply is edited and re-approved, it can be sent again.
  const sendRequested = useMemo(() => !!e.draftReply.trim() && s.handoffs.some((h) => h.to === 'creative' && h.refs?.some((r) => r.collection === 'engagement_queue' && r.id === e.id) && h.message.includes(e.draftReply)), [e.draftReply, e.id, s.handoffs])
  const channel = channelFor(e, s.keywords)
  // A comment reply needs the post or comment itself; a profile link sends the agent looking, and it ends up in DMs.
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
      message: `Send the approved reply on ${e.id} (${where}${link ? `, ${link}` : ''}). ${how}\n\nFirst open your conversation with them and the comment's replies: if ${s.profile.creatorName} already messaged them this link or answered there, do not send; set ${e.id} to status dismissed and add "Not sent: already DM'd by the creator, <date>" (or "already replied") to its note instead.${earlier} Wait until ${e.sendAfter || 'it is approved'} (its sendAfter in the queue): replies go out a few at a time. Otherwise send exactly this text, once:\n\n${e.draftReply}\n\nThen mark it done: PATCH /api/engagement-queue/${e.id} with status sent_by_agent (reply text unchanged) and add "Sent by the creative agent, <time>" to its note.`,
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
    <article id={e.id} className={cx('scroll-mt-20 well rounded-2xl p-4', e.status === 'escalated' && 'ring-1 ring-inset ring-danger/50')}>
      <header className="flex flex-wrap items-center gap-2 text-xs">
        <Mono>{e.id}</Mono>
        <span className="text-muted">{ENGAGEMENT_PLATFORM[e.platform]}{e.account ? ` · ${e.account}` : ''}</span>
        {e.author && <span className="text-muted">@{e.author.replace(/^@/, '')}</span>}
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="py-1 text-accent hover:underline">
            Open on {ENGAGEMENT_PLATFORM[e.platform]} ↗
          </a>
        ) : (
          e.sourcePost && <span className="truncate text-faint">on {e.sourcePost}</span>
        )}
        <Badge>{REPLY_CHANNEL[channel]}</Badge>
        {already.length > 0 && <Badge tone="warn">Repeat contact</Badge>}
        {e.searchTerm && <span className="text-muted">found by “{e.searchTerm}”</span>}
        {e.keyword && <Badge tone="accent">{e.keyword}</Badge>}
        <span className="ml-auto"><Badge tone={e.status === 'escalated' ? 'danger' : e.status === 'approved' || e.status === 'sent_by_agent' ? 'ok' : 'neutral'}>{e.status === 'sent_by_agent' ? `Sent by ${creative}` : REPLY_STATUS[e.status]}</Badge></span>
      </header>
      <p className="mt-3 text-sm">“{e.comment}”</p>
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
          Campaign DM: <Mono>{campaign.keyword}</Mono>{resource ? ` → ${resource.name}` : ''}
        </p>
      )}
      {answered && <Notice tone="danger">Already answered: {e.note}. Don't send this again.</Notice>}
      {already.length > 0 && (
        <Notice tone={contacted.length ? 'danger' : 'neutral'}>
          {contacted.length ? 'Earlier contact with' : 'Already in the queue for'} @{e.author.replace(/^@/, '')}: {already.map((o) => `${o.id} (${REPLY_STATUS[o.status]}${alreadyHandled(o) ? ', answered' : ''})`).join(', ')}. Don't DM them twice.
        </Notice>
      )}
      {!locked && <GroundingLine g={grounding} />}
      {e.status === 'approved' && e.sendAfter && <p className="mt-3 text-xs">In the stagger queue: goes out no earlier than <span className="tabular-nums">{shortDateTime(e.sendAfter)}</span>.</p>}
      {(warnings.length > 0 || repeat || error || (!locked && loose.length > 0)) && (
        <div className="mt-2 flex flex-col gap-1">
          {error && <Notice tone="danger">{error}</Notice>}
          {warnings.map((w) => <Notice key={w}>{w}</Notice>)}
          {!locked && loose.map((x) => <Notice key={x}>{x}. Add it to your resources or verified brief, or take it out.</Notice>)}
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
              else set({ status: 'approved', sendAfter: nextSlot([...s.engagements.filter((o) => o.id !== e.id && (o.status === 'approved' || o.status === 'sent_by_agent')).map((o) => o.sendAfter), ...s.deliveries.map((d) => d.issuedAt)], Date.now(), s.settings) })
            }}>
              Approve reply ({s.profile.creatorName})
            </Button>
          ) : (
            <>
              <CopyButton text={e.draftReply} label="Copy reply" />
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-ink-600 px-3 py-1.5 text-sm hover:bg-ink-800">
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
          {e.leadId && <Link href="/revenue" className="text-xs text-accent">Lead {e.leadId}</Link>}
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
})

/** What this draft stands on, so an approval takes a glance instead of a search. */
function GroundingLine({ g }: { g: ReturnType<typeof groundingFor> }) {
  const parts = [
    g.campaign && `${g.campaign.keyword} campaign`,
    g.resource && g.resource.name,
    g.history.length > 0 && `${g.history.length} earlier message${g.history.length === 1 ? '' : 's'}`,
    g.facts.length > 0 && `${g.facts.length} verified fact${g.facts.length === 1 ? '' : 's'}`,
    g.voice.length > 0 && `${g.voice.length} of your replies as voice`,
  ].filter(Boolean)
  return (
    <details className="mt-3 text-xs">
      <summary className="w-fit cursor-pointer">Grounded in {parts.length ? parts.join(', ') : 'their comment only'}</summary>
      <dl className="well mt-2 grid gap-3 rounded-2xl p-4 leading-relaxed">
        {g.history.length > 0 && <div><dt className="text-muted">With this person</dt>{g.history.map((h) => <dd key={h.id}>{h.at.slice(0, 10)}: “{h.comment}”{h.reply && ` You: “${h.reply}”`}</dd>)}</div>}
        {g.facts.length > 0 && <div><dt className="text-muted">Verified in your brief</dt>{g.facts.map((f) => <dd key={f.key}>{f.value}</dd>)}</div>}
        {g.voice.length > 0 && <div><dt className="text-muted">Your recent replies</dt>{g.voice.map((v) => <dd key={v}>“{v}”</dd>)}</div>}
        <div><dt className="text-muted">Boundaries</dt><dd>{g.boundaries}</dd></div>
      </dl>
    </details>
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
          <div key={r.id} className="flex flex-wrap items-center gap-3 well rounded-2xl px-4 py-3 text-sm">
            <Mono>{r.id}</Mono>
            <span className="font-medium">{r.name}</span>
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="min-w-24 flex-1 truncate py-1 text-accent hover:underline">{r.url}</a>
            {r.description && <span className="w-full text-xs text-muted">{r.description}</span>}
            <CopyButton text={r.url} label="Copy link" />
            <ConfirmButton
              size="sm"
              variant="ghost"
              message={`Delete resource ${r.name}? Campaigns using it switch off.`}
              onConfirm={() => {
                for (const k of keywords.filter((x) => x.resourceId === r.id)) patch('keywords', k.id, { resourceId: '', approvedResource: '', active: false })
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

/** One link per line. Typing stays free; the list is saved when the box loses focus. */
function PostUrls({ id, urls, onChange }: { id: string; urls: string[]; onChange: (urls: string[]) => void }) {
  const joined = urls.join('\n')
  const [draft, setDraft] = useState({ base: joined, value: joined })
  const text = draft.base === joined ? draft.value : joined
  const setText = (value: string) => setDraft({ base: joined, value })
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

function KeywordRules({ rules, resources }: { rules: KeywordRule[]; resources: Resource[] }) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [newKw, setNewKw] = useState('')
  const set = (r: KeywordRule, changes: Partial<KeywordRule>) => {
    const next = { ...r, ...changes }
    // Editing a live rule re-checks it; a rule that loses its resource is switched off.
    patch('keywords', r.id, { ...changes, ...(keywordActivationError(next) ? { active: false } : {}), ...(r.autoSend ? { autoSend: false, autoSendText: '' } : {}) })
  }
  return (
    <Card className="mt-4">
      <CardTitle>Keyword campaigns</CardTitle>
      <p className="mb-4 text-sm text-muted">
        Only ask viewers to comment a keyword once there is a real, approved resource and a delivery method you can actually fulfil. Never promise a DM that cannot be sent.
      </p>
      <div className="flex flex-col gap-3">
        {rules.map((r) => (
          <details key={r.id} className="group well rounded-2xl">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
              <span className="font-mono text-sm">{r.keyword}</span>
              <Badge tone={r.active ? 'ok' : 'neutral'}>{r.active ? 'Active' : 'Inactive'}</Badge>
              {r.autoSend && <Badge tone="accent">Auto-send on</Badge>}
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{r.approvedResource || 'No approved resource yet'}</span>
            </summary>
            <div className="grid gap-3 border-t border-ink-600 p-4 sm:grid-cols-2">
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
              <Field label="Delivery method" hint="e.g. Link in bio, pinned comment">{(id) => <Input id={id} value={r.deliveryMethod} onChange={(e) => set(r, { deliveryMethod: e.target.value })} />}</Field>
              <Field label="Exact CTA" className="sm:col-span-2">
                {(id) => (
                  <>
                    <p className="text-xs text-faint">What you say in the video. New CTA per line.</p>
                    <Textarea id={id} rows={3} value={r.cta} onChange={(e) => set(r, { cta: e.target.value })} />
                  </>
                )}
              </Field>
              <Field label="Only on these posts" hint="One link per line. Empty: any post." className="sm:col-span-2">
                {(id) => <PostUrls id={id} urls={r.postUrls ?? []} onChange={(postUrls) => set(r, { postUrls })} />}
              </Field>
              <Field label="Starting reply (edit per comment)" hint="{name} becomes the person's handle, {link} the resource link." className="sm:col-span-2">
                {(id) => <Textarea id={id} value={r.replyTemplate} onChange={(e) => set(r, { replyTemplate: e.target.value })} />}
              </Field>
              {errors[r.id] && <div className="sm:col-span-2"><Notice tone="danger">{errors[r.id]}</Notice></div>}
              <AutoSend rule={r} resource={resources.find((x) => x.id === r.resourceId) ?? null} />
              <div className="flex gap-2 sm:col-span-2">
                <Button
                  size="sm"
                  variant={r.active ? 'secondary' : 'primary'}
                  onClick={() => {
                    const err = r.active ? null : keywordActivationError(r)
                    setErrors({ ...errors, [r.id]: err ?? '' })
                    if (!err) patch('keywords', r.id, { active: !r.active })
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
          upsert('keywords', { id: nextId('K', rules), keyword: kw, approvedResource: '', deliveryMethod: '', cta: '', replyTemplate: '', active: false, resourceId: '', postUrls: [] })
          setNewKw('')
        }}
      >
        <Input value={newKw} onChange={(e) => setNewKw(e.target.value)} placeholder="New keyword" aria-label="New keyword" />
        <Button type="submit" disabled={!newKw.trim()}>Add keyword</Button>
      </form>
    </Card>
  )
}
