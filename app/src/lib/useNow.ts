import { useSyncExternalStore } from 'react'

let now = 0
const subscribe = (tick: () => void) => {
  now = Date.now()
  const t = setInterval(() => {
    now = Date.now()
    tick()
  }, 60_000)
  tick()
  return () => clearInterval(t)
}
/** The browser's clock, refreshed each minute. null on the server and during hydration, so local times never mismatch. */
export const useNow = () => useSyncExternalStore<number | null>(subscribe, () => now || null, () => null)

export const ago = (iso: string, at: number) => {
  const min = Math.round((at - Date.parse(iso)) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`
  return `${Math.round(min / 1440)} days ago`
}
