'use client'

import { AudioLines, Bot, BriefcaseBusiness, CalendarDays, ChevronDown, LayoutGrid, LogOut, Menu, MessageCircle, SlidersHorizontal, Target, TrendingUp, X } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useProfile } from '../lib/profile'
import { useSyncStatus } from '../lib/store'
import { SyncBanner } from './SyncBanner'

const routes = [
  ['/', 'Overview', LayoutGrid],
  ['/audience', 'Audience', TrendingUp],
  ['/studio', 'Content Engine', CalendarDays],
  ['/intelligence', 'Hook results', AudioLines],
  ['/engagement', 'Inbox', MessageCircle],
  ['/revenue', 'Brand & Revenue', BriefcaseBusiness],
  ['/agents', 'Agents', Bot],
  ['/goals', 'Goals', Target],
  ['/settings', 'Settings', SlidersHorizontal],
] as const

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [open, toggle] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const profile = useProfile()
  const sync = useSyncStatus()
  const label = routes.find(([href]) => href === pathname)?.[1] ?? 'Overview'

  useEffect(() => { document.title = `${label} | ${profile.brandName || 'Growth OS'}` }, [label, profile.brandName])
  useEffect(() => {
    if (!open) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toggle(false)
        button.current?.focus()
      }
    }
    const outside = (e: Event) => { if (!menu.current?.contains(e.target as Node)) toggle(false) }
    window.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  return <div className="workspace">
    <a href="#main-content" className="sr-only focus:not-sr-only">Skip to content</a>
    <header className="mast">
      <Link className="wordmark" href="/" aria-label="Growth OS home">
        <svg width="38" height="38" viewBox="0 0 44 44" fill="none" aria-hidden>
          {Array.from({ length: 10 }, (_, i) => <path key={i} transform={`rotate(${36*i} 22 22)`} d="M22 2 C36 3 38 20 29 24" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round"/>)}
        </svg>
        <span>{profile.brandName || 'Growth OS'}</span>
      </Link>
      <div className="directory" ref={menu}>
        <button ref={button} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="directory"
          onClick={() => toggle(!open)}>
          {open ? <X size={19}/> : <Menu size={19}/>} {label} <ChevronDown size={14}/>
        </button>
        <nav id="directory" hidden={!open} aria-label="Workspace">
          {routes.map(([href, name, Icon]) => <Link key={href} href={href} aria-current={href === pathname ? 'page' : undefined}
            onClick={() => toggle(false)}><Icon size={18}/>{name}</Link>)}
          {sync.mode !== 'local' && <form method="post" action="/auth/logout"><button><LogOut size={18}/> Sign out</button></form>}
        </nav>
      </div>
      <Link href="/settings" className="dial" aria-label="Workspace settings"><SlidersHorizontal size={19}/></Link>
    </header>
    <main id="main-content" tabIndex={-1} className={pathname === '/' ? 'home' : 'section-page'}>
      {(sync.pending || sync.error) && <SyncBanner />}
      {children}
    </main>
  </div>
}
