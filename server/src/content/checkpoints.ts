import type { PublishTarget } from '@growth-os/contracts'

// Buffer refreshes daily. Capture the first actual observation in each following
// day, never the poll timestamp or a later reading relabelled as a missed one.
export function checkpointsFor(target: PublishTarget, previous = target.checkpoints) {
  const m = target.metrics
  if (target.status !== 'sent' || !target.sentAt || !m?.values.length || m.source !== 'buffer') return previous
  const measured = Date.parse(m.measuredAt)
  if (!(measured <= Date.parse(m.readAt))) return previous
  const age = (measured - Date.parse(target.sentAt)) / 3600000
  for (const hours of [24, 72, 168] as const) {
    const key = `${hours}h` as const
    if (age >= hours && age < hours + 24 && !previous?.[key]) return { ...previous, [key]: m }
  }
  return previous
}
