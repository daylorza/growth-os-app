'use client'

import { useState } from 'react'
import { Button, Card, Select } from '../components/ui'
import { compareHooks, HOOKS, nextBrief, type Window } from '../lib/engine'
import { PLATFORM } from '../lib/labels'
import { nextId } from '../lib/rules'
import { upsert, useAppState, useSnapshotDate, useToday } from '../lib/store'
import type { Platform } from '../lib/types'
import { Editor } from './ContentStudio'

export function HookQuery() {
  const [platform, choose] = useState<Platform>('tiktok')
  const [window, select] = useState<Window>('24h')
  const [id, open] = useState('')
  const { content } = useAppState()
  const today = useToday()
  const asOf = useSnapshotDate()
  const item = content.find(c => c.id === id)
  const result = compareHooks(content, platform, window)
  return <Card>
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="mr-auto">Which hook format wins?</h2>
      <Select className="w-auto!" aria-label="Platform" options={PLATFORM} value={platform} onChange={choose}/>
      <Select className="w-auto!" aria-label="Checkpoint" value={window} options={{ '24h': '24 hours', '72h': '72 hours', '168h': '7 days' }} onChange={select}/>
    </div>
    <p className="mt-5">{result.verdict}</p>
    <p className="my-2 text-sm text-muted">Mean {result.metric} per post. At least three measured posts in each of two formats. Buffer refreshes daily; the first measurement in the day after each checkpoint counts.</p>
    {result.gaps && asOf && <p className="text-sm">Measured posts: {result.gaps}.<small className="block">Buffer checkpoint snapshot / {asOf}</small></p>}
    {result.formats.filter(f => f.rows.length).map(f => <div className="mt-4" key={f.kind}>
      {HOOKS[f.kind]} / {f.mean!.toFixed(1)} mean {result.metric}
      <div className="text-xs break-all">Buffer metrics {f.rows.map(row =>
        <button key={row.c.id} className="m-1 underline" onClick={() => open(row.c.id)}>{row.cite}</button>)}</div>
    </div>)}
    <Button className="mt-5" onClick={() => {
      const draft = nextBrief(result, nextId('C', content), today)
      upsert('content', draft)
      open(draft.id)
    }}>Draft next brief</Button>
    {item && <Editor item={item} onClose={() => open('')}/>}
  </Card>
}
