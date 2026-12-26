'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { initialView, initStore, refresh, ServerStateContext, ServerTodayContext, SnapshotFilesContext, type InitialData, type SnapshotFiles } from '../lib/store'

const POLL_MS = 30_000
const REREAD_MS = 60_000
const NO_FILES: SnapshotFiles = { snapshots: [], problems: [] }

/**
 * Hydrates the client store from data the server component loaded. Server and first client render use the
 * same pure view; after hydration the client store takes over (local storage, or the endpoint plus polling).
 */
export function WorkspaceProvider({ initial, children }: { initial: InitialData; children: ReactNode }) {
  const [view] = useState(() => {
    const v = initialView(initial)
    if (typeof window !== 'undefined') initStore(initial)
    return v
  })

  // Script and snapshot files change outside this page: the server reads them again when the creator comes back, and once a minute.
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

  useEffect(() => {
    if (initial.mode === 'local') return
    // Agents write handoffs and snapshots on their own schedule: pick them up without a reload.
    const t = setInterval(() => refresh(), POLL_MS)
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [initial.mode])

  return (
    <ServerTodayContext.Provider value={initial.today}>
      <SnapshotFilesContext.Provider value={(initial.mode === 'local' && initial.private.snapshotFiles) || NO_FILES}>
        <ServerStateContext.Provider value={view}>{children}</ServerStateContext.Provider>
      </SnapshotFilesContext.Provider>
    </ServerTodayContext.Provider>
  )
}
