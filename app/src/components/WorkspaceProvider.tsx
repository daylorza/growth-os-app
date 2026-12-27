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

  // Script and snapshot files change outside this page: re-read from the server only on routes that render them.
  const router = useRouter()
  useEffect(() => {
    const needsServerReread = () => initial.mode === 'local' || window.location.pathname === '/' || window.location.pathname === '/scripts'
    const again = () => {
      if (document.visibilityState === 'visible' && needsServerReread()) router.refresh()
    }
    const t = setInterval(again, REREAD_MS)
    window.addEventListener('focus', again)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', again)
    }
  }, [router, initial.mode])

  useEffect(() => {
    if (initial.mode === 'local') return
    // Agents write handoffs and snapshots on their own schedule: pick them up while this tab is visible.
    const poll = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const t = setInterval(poll, POLL_MS)
    window.addEventListener('focus', poll)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', poll)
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
