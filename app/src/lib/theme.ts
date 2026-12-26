import { useSyncExternalStore } from 'react'
import { KEY, LIGHT } from './themeScript'

export type Theme = 'dark' | 'light'
export type ThemeChoice = Theme | 'system'

const listeners = new Set<() => void>()
const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(LIGHT) : null)

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}
const resolve = (c: ThemeChoice): Theme => (c === 'system' ? (media()?.matches ? 'light' : 'dark') : c)

function apply() {
  document.documentElement.dataset.theme = resolve(readChoice())
  listeners.forEach((f) => f())
}

function subscribe(f: () => void) {
  listeners.add(f)
  const m = media()
  m?.addEventListener('change', apply)
  // Another tab changed it.
  const onStorage = (e: StorageEvent) => e.key === KEY && apply()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(f)
    m?.removeEventListener('change', apply)
    window.removeEventListener('storage', onStorage)
  }
}

/** Saves the choice in this browser. `from` is where the new theme opens on screen. */
export function setTheme(choice: ThemeChoice, from?: { x: number; y: number }) {
  const run = () => {
    try {
      if (choice === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, choice)
    } catch {
      document.documentElement.dataset.theme = resolve(choice)
    }
    apply()
  }
  const root = document.documentElement
  if (resolve(choice) === root.dataset.theme || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return run()
  if (from) {
    root.style.setProperty('--theme-x', `${from.x}px`)
    root.style.setProperty('--theme-y', `${from.y}px`)
  }
  document.startViewTransition(run)
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, () => resolve(readChoice()), () => 'dark')
export const useThemeChoice = (): ThemeChoice => useSyncExternalStore(subscribe, readChoice, () => 'system')

const MOTION = '(prefers-reduced-motion: reduce)'
const watchMotion = (f: () => void) => {
  const m = typeof window.matchMedia === 'function' ? window.matchMedia(MOTION) : null
  m?.addEventListener('change', f)
  return () => m?.removeEventListener('change', f)
}
export const useReducedMotion = () => useSyncExternalStore(watchMotion, () => typeof window.matchMedia === 'function' && window.matchMedia(MOTION).matches, () => false)

const never = () => () => undefined
/** False on the server and during hydration: for effects that can only draw in a browser. */
export const useMounted = () => useSyncExternalStore(never, () => true, () => false)
