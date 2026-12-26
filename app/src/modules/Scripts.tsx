'use client'

import { ArrowRight, FileText } from 'lucide-react'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { Segmented } from '../components/fx'
import { Markdown } from '../components/Markdown'
import { Badge, Button, Card, CardTitle, CopyButton, Drawer, Empty, Field, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { useProfile } from '../lib/profile'
import { changeScript, scriptVersions } from '../lib/scriptActions'
import type { CopyText, Script, ScriptChange, ScriptsView, ScriptStatus, ScriptVersion } from '../lib/scripts'

const LABEL: Record<ScriptStatus, string> = { idea: 'Idea', 'outline ready': 'Outline ready', approved: 'Approved', redo: 'Redo', filmed: 'Filmed', posted: 'Posted', rejected: 'Rejected' }
const TONE: Record<ScriptStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { idea: 'neutral', 'outline ready': 'warn', approved: 'accent', redo: 'warn', filmed: 'ok', posted: 'ok', rejected: 'neutral' }
const DONE: ScriptStatus[] = ['filmed', 'posted', 'rejected']
/** Reject and redo have their own buttons: one can be undone, the other needs a note. */
const { redo: _redo, rejected: _rejected, ...PICK } = LABEL

export default function Scripts({ view }: { view: ScriptsView }) {
  return (
    <>
      <PageHeader eyebrow="Scripts" title="What to film next">Tap a script to read it, approve it, reject it, edit it or ask for a redo. This only changes the script. It never posts, schedules or sends anything.</PageHeader>
      <ScriptList view={view} />
    </>
  )
}

/** The Overview panel shows the first few scripts still to film; the Scripts screen shows them all, with rejected ones behind a filter. */
export function ScriptList({ view, limit }: { view: ScriptsView; limit?: number }) {
  const [opened, setOpened] = useState<Script | null>(null)
  const [picked, setFilter] = useState<'active' | 'rejected'>('active')
  const active = view.scripts.filter((s) => s.status !== 'rejected')
  const rejected = view.scripts.filter((s) => s.status === 'rejected')
  // Once the last rejected script is put back, the list is the active one again.
  const filter = rejected.length ? picked : 'active'
  const shown = limit ? active.filter((s) => !DONE.includes(s.status)).slice(0, limit) : filter === 'rejected' ? rejected : active
  // A file that moves away while it is open stays on screen, so an unsaved edit is not lost with it.
  const open = opened && (view.scripts.find((s) => s.id === opened.id) ?? opened)

  return (
    <Card>
      <CardTitle right={limit
        ? <Link href="/scripts" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hover:text-fg">All {active.length} scripts <ArrowRight size={14} aria-hidden /></Link>
        : rejected.length > 0 && <Segmented size="sm" label="Show" value={filter} onChange={setFilter} options={[['active', `Active ${active.length}`], ['rejected', `Rejected ${rejected.length}`]]} />}
      >
        {limit ? 'Scripts to film' : `${shown.length} ${filter === 'rejected' ? 'rejected ' : ''}script${shown.length === 1 ? '' : 's'}`}
      </CardTitle>
      {view.error && <Notice tone="danger">{view.error}</Notice>}
      {!view.error && !shown.length && (
        <Empty title={view.scripts.length ? 'No scripts left to film' : 'No scripts yet'}>
          {view.source === 'none' ? 'Link your scripts folder first. The README has the one command.' : view.source === 'server' ? 'Run pnpm scripts:sync on your Mac to send new scripts here.' : 'New script files in your folder show up here on their own.'}
        </Empty>
      )}
      {shown.length > 0 && (
        <ul className="divide-y divide-ink-700">
          {shown.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setOpened(s)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-fg/5">
                <FileText size={17} className="shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium">{s.title}</span>
                  {s.series && <span className="block truncate text-xs text-muted">{s.series}</span>}
                  {s.status === 'redo' && s.note && <span className="mt-0.5 line-clamp-2 text-xs text-warn">Redo: {s.note}</span>}
                </span>
                <Badge tone={TONE[s.status]}>{LABEL[s.status]}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!limit && view.source === 'server' && <p className="mt-4 text-xs text-muted">From your scripts folder, as of the last sync. New files and changes move when you run pnpm scripts:sync on your Mac.</p>}
      {!limit && view.skipped.length > 0 && <p className="mt-4 text-xs text-muted">Not shown, because they do not look like scripts: {view.skipped.join(', ')}. Add a status line to a file to show it.</p>}
      {open && <ScriptDrawer key={open.id} script={open} source={view.source} onClose={() => setOpened(null)} />}
    </Card>
  )
}

function ScriptDrawer({ script: s, source, onClose }: { script: Script; source: ScriptsView['source']; onClose: () => void }) {
  const writer = useProfile().owner('creative')
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()
  // An edit belongs to the version it started from. If the file changes meanwhile, saving is refused and the text stays here.
  const [draft, setDraft] = useState<{ kind: 'edit' | 'redo'; text: string; from: string; rev: string } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const dirty = !!draft && draft.text.trim() !== draft.from.trim()

  const save = (change: ScriptChange, rev = s.rev) =>
    start(async () => {
      const problem = source === 'sample' ? 'Sample scripts cannot be changed.' : await changeScript(s.id, rev, change).catch(() => 'Could not save. Check the connection and try again.')
      setError(problem)
      if (!problem) setDraft(null)
    })
  const begin = (kind: 'edit' | 'redo') => {
    const from = kind === 'edit' ? s.source : s.note
    setError(null)
    setDraft({ kind, text: from, from, rev: s.rev })
  }
  const stop = () => { setDraft(null); setError(null); setLeaving(false) }
  const waiting = s.status === 'idea' || s.status === 'outline ready' || s.status === 'redo'

  return (
    <Drawer
      open
      onClose={() => (dirty ? setLeaving(true) : onClose())}
      title={<span className="flex items-center gap-3">{source === 'sample' && <strong className="shrink-0 rounded-full bg-warn px-3 py-1 text-xs font-semibold tracking-wide text-ink-950">SAMPLE</strong>}<span className="line-clamp-2">{s.title}</span></span>}
      footer={
        <>
          {draft ? (
            <>
              <Button variant="primary" disabled={busy || !dirty || !draft.text.trim()} onClick={() => save(draft.kind === 'edit' ? { kind: 'edit', text: draft.text } : { kind: 'redo', note: draft.text }, draft.rev)}>{draft.kind === 'edit' ? 'Save' : 'Ask for a redo'}</Button>
              <Button disabled={busy} onClick={stop}>Cancel</Button>
            </>
          ) : s.status === 'rejected' ? (
            <Button variant="primary" disabled={busy} onClick={() => save({ kind: 'restore' })}>Put back</Button>
          ) : (
            <>
              {waiting && <Button variant="primary" disabled={busy} onClick={() => save({ kind: 'status', status: 'approved' })}>Approve to film</Button>}
              <Button disabled={busy} onClick={() => save({ kind: 'status', status: 'rejected' })}>Reject</Button>
              <Button disabled={busy} onClick={() => begin('redo')}>Redo</Button>
              <Button disabled={busy} onClick={() => begin('edit')}>Edit</Button>
              <label className="flex items-center gap-2 text-xs text-muted sm:ml-auto">Status <Select className="w-auto!" disabled={busy} options={(s.status === 'redo' ? { ...PICK, redo: LABEL.redo } : PICK) as typeof PICK} value={s.status as keyof typeof PICK} onChange={(status) => save({ kind: 'status', status })} /></label>
            </>
          )}
          <p className="w-full text-xs text-muted">{draft?.kind === 'redo' ? `Saves your note with the script. It does not message ${writer}, and this version is kept.` : draft ? 'Saves to the script file. The version before is kept.' : 'Changes the script only. Nothing is posted, scheduled or sent.'}</p>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Notice tone="danger">{error}</Notice>}
        {leaving && dirty && (
          <Notice>
            <span className="flex flex-wrap items-center gap-2">What you typed is not saved. <Button size="sm" onClick={() => setLeaving(false)}>Keep it open</Button><Button size="sm" variant="danger" onClick={onClose}>Discard</Button></span>
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={TONE[s.status]}>{LABEL[s.status]}</Badge>
          {s.series && <span>{s.series}</span>}
          {s.unsynced && <span className="text-warn">Not in your folder yet. Run pnpm scripts:sync on your Mac.</span>}
        </div>
        {s.status === 'redo' && s.note && draft?.kind !== 'redo' && <Notice><strong className="font-medium">Redo:</strong> {s.note}</Notice>}
        {draft?.kind === 'redo' && (
          <Field label={`What should ${writer} change?`} hint="For example: good idea, but open on the result and cut it to 30 seconds.">
            {(id) => <Textarea id={id} autoFocus rows={4} maxLength={1000} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />}
          </Field>
        )}
        {draft?.kind === 'edit' ? (
          <Field label="Script" hint="Plain Markdown, exactly as it is in the file.">
            {(id) => <Textarea id={id} autoFocus spellCheck rows={22} className="text-base! leading-relaxed" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />}
          </Field>
        ) : (
          <>
            {s.body ? <Markdown>{s.body}</Markdown> : <p className="text-sm text-muted">This file only has a title so far.</p>}
            {s.caption && <Copy label="Caption" value={s.caption} />}
            {s.firstComment && <Copy label="First comment" value={s.firstComment} />}
            {source !== 'sample' && <Versions key={s.rev} file={s.file} />}
          </>
        )}
      </div>
    </Drawer>
  )
}

/** Replaced versions of the file, read when she asks for them. */
function Versions({ file }: { file: string }) {
  const [versions, setVersions] = useState<ScriptVersion[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = () => { scriptVersions(file).then(setVersions, () => setFailed(true)) }
  return (
    <details className="text-sm" onToggle={(e) => { if (e.currentTarget.open && !versions) load() }}>
      <summary className="cursor-pointer py-1 text-xs text-muted">From {file}. Earlier versions</summary>
      {failed ? <p className="mt-2 text-xs text-danger">Could not load them. Try again.</p>
        : !versions ? <p className="mt-2 text-xs text-muted">Loading.</p>
          : !versions.length ? <p className="mt-2 text-xs text-muted">None yet. One is kept each time you edit or ask for a redo.</p>
            : versions.map((v) => (
              <details key={v.replacedAt} className="well mt-2 rounded-2xl p-3">
                <summary className="cursor-pointer text-xs">Replaced {new Date(v.replacedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</summary>
                <div className="mt-2 flex justify-end"><CopyButton text={v.text} label="Copy this version" /></div>
                <pre className="mt-2 max-h-96 overflow-auto font-sans text-xs leading-relaxed whitespace-pre-wrap">{v.text}</pre>
              </details>
            ))}
    </details>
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
