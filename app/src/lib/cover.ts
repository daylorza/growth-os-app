/** 9:16 covers drawn in the browser from the hook itself. Same words, four looks. */
const W = 1080
const H = 1920
const LOOKS = [
  { ground: ['#121212', '#121212'], ink: '#fafafa', glow: ['#4cc9ff', '#b36bff', '#ff6bb5'] },
  { ground: ['#f4f4f4', '#ffffff'], ink: '#141414', glow: ['#ffb27a', '#ff8fc6', '#9db4ff'] },
  { ground: ['#0b2a6b', '#006bef'], ink: '#ffffff', glow: ['#84b8ff', '#4cc9ff', '#b36bff'] },
  { ground: ['#3a0d2e', '#d6336c'], ink: '#ffffff', glow: ['#ffa45c', '#ff6bb5', '#b36bff'] },
] as const
export const COVER_LOOKS = LOOKS.length

/** Breaks text into lines no wider than `max`, by whatever `width` says a line measures. */
export function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const lines: string[] = []
  for (const word of text.trim().split(/\s+/)) {
    const next = lines.length ? `${lines.at(-1)} ${word}` : word
    if (lines.length && width(next) <= max) lines[lines.length - 1] = next
    else lines.push(word)
  }
  return lines
}

export async function drawCover(text: string, by: string, look: number): Promise<string> {
  const { ground, ink, glow } = LOOKS[look % LOOKS.length]
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const c = canvas.getContext('2d')
  if (!c) throw new Error('This browser cannot draw the cover.')
  const font = (px: number, weight = 600) => `${weight} ${px}px "Inter Variable", system-ui, sans-serif`
  await document.fonts.load(font(100))
  const base = c.createLinearGradient(0, 0, W * 0.4, H)
  base.addColorStop(0, ground[0])
  base.addColorStop(1, ground[1])
  c.fillStyle = base
  c.fillRect(0, 0, W, H)
  glow.forEach((colour, i) => {
    const [x, y, r] = [W * [0.05, 0.6, 1.05][i], H * [1.02, 1.08, 0.94][i], 620]
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `${colour}cc`)
    g.addColorStop(1, `${colour}00`)
    c.fillStyle = g
    c.fillRect(0, 0, W, H)
  })
  // TikTok covers the top bar, the right rail and the caption: keep the words inside.
  const box = { x: 96, y: 420, w: 800, h: 880 }
  let size = 150
  let lines: string[] = []
  for (; size > 44; size -= 6) {
    c.font = font(size)
    lines = wrap(text, box.w, (s) => c.measureText(s).width)
    if (lines.length * size * 1.08 <= box.h && lines.every((l) => c.measureText(l).width <= box.w)) break
  }
  c.fillStyle = ink
  c.textBaseline = 'top'
  c.letterSpacing = `${-size * 0.035}px`
  lines.forEach((l, i) => c.fillText(l, box.x, box.y + i * size * 1.08))
  c.letterSpacing = '0px'
  c.font = font(38, 500)
  c.fillText(by, box.x, box.y - 90)
  return canvas.toDataURL('image/png')
}
