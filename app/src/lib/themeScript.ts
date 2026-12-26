export const KEY = 'growth-os-theme'
export const LIGHT = '(prefers-color-scheme: light)'

/** Runs in <head> before first paint, so a light page never flashes dark. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${KEY}')}catch(e){}document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('${LIGHT}').matches?'light':'dark'`
