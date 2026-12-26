'use client'

import { ArrowRight, FileText } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { Markdown } from '../components/Markdown'
import { Badge, Button, Card, CardTitle, CopyButton, Drawer, Empty, Notice, PageHeader, Select } from '../components/ui'
import { markScript } from '../lib/scriptActions'
import { fromContent, sortScripts, type CopyText, type Script, type ScriptsView, type ScriptStatus } from '../lib/scripts'
import { patch, useAppState } from '../lib/store'

const LABEL: Record<ScriptStatus, string> = { idea: 'Idea', 'outline ready': 'Outline ready', approved: 'Approved', filmed: 'Filmed', posted: 'Posted' }
const TONE: Record<ScriptStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { idea: 'neutral', 'outline ready': 'warn', approved: 'accent', filmed: 'ok', posted: 'ok' }
const REREAD_MS = 60_000

/** Files change outside this page: read the folder again when the creator comes back to it, and once a minute. */
function useFresh() {
  const router = useRouter()
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') router.refresh() }
    const t = setInterval(again, REREAD_MS)
    window.addEventListener('focus', again)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', again)
    }
  }, [router])
}

export default function Scripts({ view }: { view: ScriptsView }) {
  return (
    <>
      <PageHeader eyebrow="Scripts" title="What to film next">Tap a script to read the outline. Approving marks it ready to film. It never posts, schedules or sends anything.</PageHeader>
      <ScriptList view={view} />
    </>
  )
}

/** The Overview panel shows the first few scripts still to film; the Scripts screen shows them all. */
export function ScriptList({ view, limit }: { view: ScriptsView; limit?: number }) {
  const { content } = useAppState()
  const [openId, setOpenId] = useState<string | null>(null)
  useFresh()
  const all = useMemo(() => (view.source === 'content' ? sortScripts(fromContent(content)) : view.scripts), [view, content])
  const shown = limit ? all.filter((s) => s.status !== 'filmed' && s.status !== 'posted').slice(0, limit) : all
  const open = all.find((s) => s.id === openId)

  return (
    <Card>
      <CardTitle right={limit && <Link href="/scripts" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hover:text-fg">All {all.length} scripts <ArrowRight size={14} aria-hidden /></Link>}>{limit ? 'Scripts to film' : `${all.length} script${all.length === 1 ? '' : 's'}`}</CardTitle>
      {view.error && <Notice tone="danger">{view.error}</Notice>}
      {!view.error && !shown.length && (
        <Empty title="No scripts yet">
          {view.source === 'none' ? 'Set GROWTH_OS_SCRIPTS_DIR to your scripts folder and restart.' : view.source === 'content' ? 'Content items with a script show up here.' : 'New script files in your folder show up here on their own.'}
        </Empty>
      )}
      {shown.length > 0 && (
        <ul className="divide-y divide-ink-700">
          {shown.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setOpenId(s.id)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-fg/5">
                <FileText size={17} className="shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium">{s.title}</span>
                  {s.series && <span className="block truncate text-xs text-muted">{s.series}</span>}
                </span>
                <Badge tone={TONE[s.status]}>{LABEL[s.status]}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!limit && view.source === 'content' && <p className="mt-4 text-xs text-muted">This server has no scripts folder, so these are the script bodies saved on your content items. They do not update from the folder on their own.</p>}
      {!limit && view.skipped.length > 0 && <p className="mt-4 text-xs text-muted">Not shown, because they do not look like scripts: {view.skipped.join(', ')}. Add a status line to a file to show it.</p>}
      {open && <ScriptDrawer key={open.id} script={open} source={view.source} onClose={() => setOpenId(null)} />}
    </Card>
  )
}

function ScriptDrawer({ script: s, source, onClose }: { script: Script; source: ScriptsView['source']; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const mark = (status: ScriptStatus) =>
    start(async () => {
      if (source === 'content') return patch('content', s.file, { approval: 'approved', status: 'approved' })
      if (source === 'sample') return setError('Sample scripts cannot be changed.')
      setError(await markScript(s.id, s.rev, status).catch(() => 'Could not save the status. Try again.'))
    })
  const waiting = s.status === 'idea' || s.status === 'outline ready'
  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="flex items-center gap-3">{source === 'sample' && <strong className="shrink-0 rounded-full bg-warn px-3 py-1 text-xs font-semibold tracking-wide text-ink-950">SAMPLE</strong>}<span className="line-clamp-2">{s.title}</span></span>}
      footer={
        <>
          {waiting && <Button variant="primary" disabled={busy} onClick={() => mark('approved')}>Approve to film</Button>}
          {source === 'content' ? <Link href={`/studio?run=${encodeURIComponent(s.file)}`} className="inline-flex min-h-10 items-center px-3 text-sm text-muted hover:text-fg">Edit in Content Engine</Link> : (
            <label className="ml-auto flex items-center gap-2 text-xs text-muted">Status <Select className="w-auto!" disabled={busy} options={LABEL} value={s.status} onChange={mark} /></label>
          )}
          <p className="w-full text-xs text-muted">Marks the script only. Nothing is posted, scheduled or sent.</p>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={TONE[s.status]}>{LABEL[s.status]}</Badge>
          {s.series && <span>{s.series}</span>}
        </div>
        {s.body ? <Markdown>{s.body}</Markdown> : <p className="text-sm text-muted">This file only has a title so far.</p>}
        {s.caption && <Copy label="Caption" value={s.caption} />}
        {s.firstComment && <Copy label="First comment" value={s.firstComment} />}
        {source === 'folder' && <p className="text-xs text-muted">From {s.file}</p>}
      </div>
    </Drawer>
  )
}

const Copy = ({ label, value }: { label: string; value: CopyText }) => (
  <section aria-label={label} className="well rounded-2xl p-4">
    <div className="mb-2 flex items-center justify-between gap-3">
      <h3 className="text-sm font-medium">{label}</h3>
      <CopyButton text={value.text} label={`Copy ${label.toLowerCase()}`} />
    </div>
    <p className="text-sm leading-relaxed whitespace-pre-wrap">{value.text}</p>
    {!value.final && <p className="mt-2 text-xs text-warn">The file has this as a note. Check the wording before you paste it.</p>}
  </section>
)
