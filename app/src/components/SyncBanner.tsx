'use client'

import { refresh, useSyncStatus } from '../lib/store'
import { cx } from '../lib/cx'
import { useLongWait } from '../lib/useLongWait'
import { BusyBeam, StatusOrb } from './fx'

const NAME = { endpoint: 'Live', offline: 'Offline', local: 'This browser', empty: 'No workspace' }

/** Where this dashboard's data lives right now, and whether the last save worked. */
export function SyncBanner() {
  const s = useSyncStatus()
  const slow = useLongWait(s.pending)
  if (s.mode === 'local' && !s.error) return null
  return (
    <div className="mb-6">
      <BusyBeam busy={s.pending}>
        <div role="status" className={cx('flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5 text-xs', s.error ? 'bg-warn/12' : 'well')}>
          {slow ? <StatusOrb state="connecting" /> : <span aria-hidden className={cx('size-2 rounded-full', s.error ? 'bg-warn' : 'bg-ok')} />}
          <span className="font-medium">{NAME[s.mode]}</span>
          <span className="min-w-0 flex-1 text-muted">
            {s.error ??
              (s.pending ? 'Saving…' : `Saved to the Growth OS endpoint${s.lastSync ? ` · synced ${new Date(s.lastSync).toLocaleTimeString('en-US')}` : ''}`)}
          </span>
          {(s.mode === 'endpoint' || s.mode === 'offline') && (
            <button type="button" className="min-h-6 font-medium text-accent hover:underline" onClick={() => refresh(true)}>
              Refresh
            </button>
          )}
        </div>
      </BusyBeam>
    </div>
  )
}
