'use client'

import { AudioLines, MessageCircle, PenLine, Plus } from 'lucide-react'
import { Liquid } from 'liquid-gooey'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { useTheme } from '../lib/theme'

/** One round button that splits into the three things done most often. */
export function QuickMenu({ onBriefing }: { onBriefing: () => void }) {
  const router = useRouter()
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const actions = [
    { label: 'New brief', icon: PenLine, run: () => router.push('/studio?new=1') },
    { label: 'Daily briefing', icon: AudioLines, run: onBriefing },
    { label: 'Open the inbox', icon: MessageCircle, run: () => router.push('/engagement') },
  ]
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      toggle.current?.focus()
    }
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  return (
    <div ref={root} className="pointer-events-none fixed right-4 bottom-4 z-20 sm:right-6 sm:bottom-6">
      <Liquid fill={theme === 'dark' ? '#303030' : '#ffffff'} shadow={theme === 'dark' ? '0 6px 20px rgba(0,0,0,.45)' : '0 1px 2px rgba(0,0,0,.14), 0 8px 22px rgba(0,0,0,.14)'} blur={9} style={{ position: 'relative', width: 56, height: 248 }}>
        {actions.map((a, i) => (
          <Liquid.Item key={a.label} x={0} y={open ? -(i + 1) * 62 : 0} transition="bouncy" delay={open ? i * 35 : 0} style={{ position: 'absolute', left: 4, bottom: 4 }}>
            <button type="button" tabIndex={open ? 0 : -1} aria-hidden={!open} aria-label={a.label} onClick={() => { setOpen(false); a.run() }} className={cx('relative flex size-12 items-center justify-center rounded-full', open ? 'pointer-events-auto' : 'opacity-0')}>
              <a.icon size={18} aria-hidden />
              <span aria-hidden className={cx('edge absolute right-full mr-3 rounded-full bg-ink-800 px-3 py-1.5 text-xs font-medium whitespace-nowrap shadow-md transition-opacity', open ? 'opacity-100 delay-150' : 'opacity-0')}>{a.label}</span>
            </button>
          </Liquid.Item>
        ))}
        <Liquid.Item style={{ position: 'absolute', left: 0, bottom: 0 }}>
          <button ref={toggle} type="button" aria-expanded={open} aria-label={open ? 'Close quick actions' : 'Quick actions'} onClick={() => setOpen(!open)} className="pointer-events-auto flex size-14 items-center justify-center rounded-full">
            <Plus size={22} className={cx('transition-transform duration-300', open && 'rotate-45')} aria-hidden />
          </button>
        </Liquid.Item>
      </Liquid>
    </div>
  )
}
