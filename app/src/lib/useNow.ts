import { useSyncExternalStore } from 'react'

let now = 0
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

const subscribe = (tick: () => void) => {
  if (!now) now = Date.now()
  listeners.add(tick)
  if (!timer) {
    timer = setInterval(() => {
      now = Date.now()
      for (const l of listeners) l()
    }, 60_000)
  }
  return () => {
    listeners.delete(tick)
    if (!listeners.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}
/** The browser's clock, refreshed each minute on one shared timer. null on the server and during hydration, so local times never mismatch. */
export const useNow = () => useSyncExternalStore<number | null>(subscribe, () => (now ||= Date.now()), () => null)

export const ago = (iso: string, at: number) => {
  const min = Math.round((at - Date.parse(iso)) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`
  return `${Math.round(min / 1440)} days ago`
}
