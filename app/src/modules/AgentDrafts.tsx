'use client'

import type { Brief, Caption, Hook, Script } from '@growth-os/contracts'
import { useState } from 'react'
import { Button, Notice } from '../components/ui'
import { version } from '../lib/engine'
import { useAppState, useSyncStatus } from '../lib/store'
import type { ContentItem } from '../lib/types'

export function AgentDrafts({ item, apply }: { item: ContentItem; apply: (changes: Partial<ContentItem>) => void }) {
  const sync = useSyncStatus()
  const s = useAppState()
  const [message, setMessage] = useState('')
  if (sync.mode !== 'endpoint') return null
  const load = async () => {
    const get = async <T extends Brief | Hook | Script | Caption>(collection: string) => {
      const response = await fetch(`/api/${collection}?contentItemId=${encodeURIComponent(item.id)}`, { cache: 'no-store' })
      if (!response.ok) throw new Error('Drafts unavailable. No changes made.')
      return (await response.json() as T[]).filter(d => d.contentItemId === item.id && d.status !== 'killed').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    }
    try {
      const [[brief], hooks, [script], captions] = await Promise.all([get<Brief>('briefs'), get<Hook>('hooks'), get<Script>('scripts'), get<Caption>('captions')])
      if (!brief && !hooks.length && !script && !captions.length) return setMessage('No agent drafts for this idea yet.')
      const targets = [...(item.targets ?? [])]
      for (const c of captions) if (!targets.some(t => t.platform === c.platform))
        targets.push(version(c.platform, [c.text, c.hashtags].filter(Boolean).join('\n\n')))
      apply({
        objective: item.objective || brief?.objective || brief?.body || '', audience: item.audience || brief?.audience || '',
        talkingPoints: item.talkingPoints || script?.body || brief?.talkingPoints || '', cta: item.cta || brief?.cta || '',
        claimSource: item.claimSource || [brief?.sourceHandoffId, brief?.claimSource].filter(Boolean).join(' / '),
        hookCuriosity: item.hookCuriosity || hooks.find(h => h.kind === 'curiosity')?.text || '',
        hookOpinion: item.hookOpinion || hooks.find(h => h.kind === 'opinion')?.text || '',
        hookOutcome: item.hookOutcome || hooks.find(h => h.kind === 'outcome')?.text || '',
        targets, status: 'draft', approval: 'pending',
      })
      setMessage('Filled blank fields only. Review the draft and each platform version.')
    } catch (error) { setMessage((error as Error).message) }
  }
  return <>
    <Button disabled={sync.pending} onClick={load}>Fill blanks from {s.profile.agents.creative.name}</Button>
    {message && <Notice>{message}</Notice>}
  </>
}
