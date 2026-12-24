'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Card, CardTitle, ConfirmButton, CopyButton, Empty, Field, Input, Mono, PageHeader, Select, Textarea } from '../components/ui'
import { compareHooks } from '../lib/engine'
import { addDays, weekRange } from '../lib/dates'
import { EXPERIMENT_STATUS, PLATFORMS } from '../lib/labels'
import { nextId } from '../lib/rules'
import { patch, remove, upsert, useAppState, useToday } from '../lib/store'
import type { AudienceReport, Experiment } from '../lib/types'
import { HookQuery } from './Performance'

const EXP_FIELDS: [keyof Experiment, string, boolean?][] = [
  ['hypothesis', 'Hypothesis', true],
  ['change', 'One main change'],
  ['audiencePillar', 'Audience / pillar'],
  ['posts', 'Posts and dates'],
  ['primaryMetric', 'Primary metric'],
  ['baseline', 'Comparison / baseline'],
  ['window', 'Observation window'],
  ['result', 'Result', true],
  ['confidence', 'Confidence and limitations', true],
  ['nextAction', 'Next action'],
]

const REPORT_FIELDS: [keyof AudienceReport, string][] = [
  ['repeatedQuestions', 'Repeated questions'],
  ['evidence', 'Evidence (links, comment IDs)'],
  ['objections', 'Objections'],
  ['requestedTopics', 'Requested topics'],
  ['businessSignals', 'Business signals'],
  ['opportunities', 'Three content opportunities'],
  ['limitations', 'Uncertainty and sample limits'],
]

export default function ContentIntelligence() {
  const s = useAppState()
  const today = useToday()
  const weekly = PLATFORMS.map(p => compareHooks(s.content, p, '24h', today)).filter(r => r.posts.length)
  const report = weekly.length ? [`Buffer measurements / ${addDays(today, -7)} to ${addDays(today, -1)} UTC`,
    ...weekly.map(r => r.summary)].join('\n\n') : 'No measured posts in the last seven complete days.'
  return (
    <>
      <PageHeader eyebrow="Content Intelligence" title="Experiments, trends and insights">
        Change one main variable at a time. Small samples and delayed distribution are limitations, not conclusions.
      </PageHeader>

      <HookQuery />
      <Card className="mt-4">
        <CardTitle
          right={
            <Button size="sm" onClick={() => upsert('experiments', { id: nextId('X', s.experiments), hypothesis: '', change: '', audiencePillar: '', posts: '', primaryMetric: '', baseline: '', window: '', result: '', confidence: '', nextAction: '', status: 'planned' })}>
              <Plus size={14} /> New experiment
            </Button>
          }
        >
          Experiment log
        </CardTitle>
        {s.experiments.length === 0 ? (
          <Empty title="No experiments yet">Start with one hook or format change.</Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {s.experiments.map((x) => (
              <details key={x.id} className="rounded-xl border border-ink-600 bg-ink-900">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
                  <Mono>{x.id}</Mono>
                  <span className="min-w-0 flex-1 truncate">{x.hypothesis || 'Untitled hypothesis'}</span>
                  <Badge tone={x.status === 'running' ? 'accent' : x.status === 'done' ? 'ok' : 'neutral'}>{EXPERIMENT_STATUS[x.status]}</Badge>
                </summary>
                <div className="grid gap-3 border-t border-ink-600 p-4 sm:grid-cols-2">
                  {EXP_FIELDS.map(([k, label, wide]) => (
                    <Field key={k} label={label} className={wide ? 'sm:col-span-2' : undefined}>
                      {(id) => <Textarea id={id} rows={wide ? 2 : 1} value={String(x[k] ?? '')} onChange={(e) => patch('experiments', x.id, { [k]: e.target.value })} />}
                    </Field>
                  ))}
                  <Field label="Status">{(id) => <Select id={id} options={EXPERIMENT_STATUS} value={x.status} onChange={(status) => patch('experiments', x.id, { status })} />}</Field>
                  <div className="flex items-end justify-end">
                    <ConfirmButton size="sm" variant="ghost" message={`Delete ${x.id}?`} onConfirm={() => remove('experiments', x.id)}><Trash2 size={14} /> Delete</ConfirmButton>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle
          right={
            <Button size="sm" onClick={() => upsert('reports', { id: nextId('R', s.reports), weekOf: weekRange().start, repeatedQuestions: '', evidence: '', objections: '', requestedTopics: '', businessSignals: '', opportunities: '', limitations: '' })}>
              <Plus size={14} /> New weekly report
            </Button>
          }
        >
          What my audience is telling us
        </CardTitle>
        {s.reports.length === 0 ? (
          <Empty title="No audience report yet">{s.profile.agents.analyst.name} fills this in weekly from real comments and mentions.</Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {[...s.reports].sort((a, b) => b.weekOf.localeCompare(a.weekOf)).map((r) => (
              <details key={r.id} className="rounded-xl border border-ink-600 bg-ink-900" open={r === s.reports.at(-1)}>
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
                  <Mono>{r.id}</Mono> Week of {r.weekOf}
                </summary>
                <div className="grid gap-3 border-t border-ink-600 p-4 sm:grid-cols-2">
                  <Field label="Week of">{(id) => <Input id={id} type="date" value={r.weekOf} onChange={(e) => patch('reports', r.id, { weekOf: e.target.value })} />}</Field>
                  <div />
                  {REPORT_FIELDS.map(([k, label]) => (
                    <Field key={k} label={label}>
                      {(id) => <Textarea id={id} value={String(r[k] ?? '')} onChange={(e) => patch('reports', r.id, { [k]: e.target.value })} />}
                    </Field>
                  ))}
                  <div className="flex items-end justify-end sm:col-span-2">
                    <ConfirmButton size="sm" variant="ghost" message={`Delete ${r.id}?`} onConfirm={() => remove('reports', r.id)}><Trash2 size={14} /> Delete</ConfirmButton>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4">
        <CardTitle right={<CopyButton text={report} label="Copy report" />}>Weekly report draft</CardTitle>
        {!weekly.length ? <p className="text-sm">{report}</p> : <pre className="overflow-x-auto rounded-xl bg-ink-900 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted">{report}</pre>}
      </Card>
    </>
  )
}
