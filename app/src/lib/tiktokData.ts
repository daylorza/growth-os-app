import { useMemo } from 'react'
import { shortDate, today } from './dates'
import { sourcedSnapshot } from './metrics'
import { privateTikTok } from './private'
import { useAppState, useToday } from './store'
import { daysBetweenISO, emptySnapshot, mergeSnapshots, newestDataDate, normalizeCsv, exportedAtFromName, parseExport, type TikTokSnapshot } from './tiktok'
import type { FollowerSnapshot } from './types'

export function vaultSnapshot(vault = privateTikTok()) {
  return vault && !vault.exports.some(e => e.file.startsWith('sample-data')) ? vault : emptySnapshot()
}

export function useTikTok(): TikTokSnapshot {
  const { tiktokImport } = useAppState()
  const vault = privateTikTok()
  return useMemo(() => {
    const base = vaultSnapshot(vault)
    return tiktokImport && !tiktokImport.exports.some(e => e.file.startsWith('sample-data')) ? mergeSnapshots(base, tiktokImport) : base
  }, [tiktokImport, vault])
}

export const STALE_AFTER_DAYS = 7

export function dataAge(tk: TikTokSnapshot, on = today()) {
  const newest = newestDataDate(tk)
  if (!newest) return null
  const days = daysBetweenISO(newest, on)
  return { newest, days, stale: days > STALE_AFTER_DAYS }
}

/** Manual snapshots plus the TikTok export's daily follower history (verified evidence). */
export function combinedSnapshots(manual: FollowerSnapshot[], tk: TikTokSnapshot): FollowerSnapshot[] {
  if (!tk.followers.length) return manual
  const exportDates = new Set(tk.followers.map((f) => f.date))
  const fromExport: FollowerSnapshot[] = tk.followers.map((f) => {
    const sample = f.file.startsWith('sample-data')
    return {
      id: `TT-${f.date}`,
      platform: 'tiktok',
      date: f.date,
      count: f.count,
      demo: sample,
      source: sample ? 'Sample data (fictional)' : `TikTok Studio export · ${shortDate(f.at.slice(0, 10))}`,
      verified: !sample,
    }
  })
  // Export history replaces demo TikTok snapshots and any manual entry for the same day.
  const kept = manual.filter((m) => m.platform !== 'tiktok' || (!m.demo && !exportDates.has(m.date)))
  return [...kept, ...fromExport]
}

export function useFollowerSnapshots() {
  const s = useAppState()
  const tk = useTikTok()
  const on = useToday()
  return useMemo(() => combinedSnapshots(s.snapshots, tk).filter(p => sourcedSnapshot(p, on)), [s.snapshots, tk, on])
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

export interface ImportResult {
  added: string[]
  duplicates: string[]
  rejected: string[]
}

/** Browser-side import. Kept in this browser only; the vault stays the source of record. */
export async function importTikTokFiles(files: File[], current: TikTokSnapshot | null, base: TikTokSnapshot): Promise<{ snapshot: TikTokSnapshot | null; result: ImportResult }> {
  const result: ImportResult = { added: [], duplicates: [], rejected: [] }
  const known = new Set([...base.exports, ...(current?.exports ?? [])].map((e) => e.sha256))
  const parts: TikTokSnapshot[] = current ? [current] : []
  for (const file of files) {
    const text = await file.text()
    const [raw, norm] = await Promise.all([sha256(text), sha256(normalizeCsv(text))])
    if (known.has(raw) || known.has(norm)) {
      result.duplicates.push(file.name)
      continue
    }
    const stamped = exportedAtFromName(file.name)
    const exportedAt = stamped ?? new Date(file.lastModified).toISOString().replace(/\.\d{3}Z$/, 'Z')
    const parsed = parseExport(file.name, text, norm, exportedAt, stamped ? 'filename' : 'mtime')
    if ('error' in parsed) {
      result.rejected.push(file.name)
      continue
    }
    known.add(norm)
    parts.push(parsed.snapshot)
    result.added.push(file.name)
  }
  return { snapshot: parts.length ? { ...mergeSnapshots(...parts), generatedAt: new Date().toISOString() } : current ?? emptySnapshot(), result }
}
