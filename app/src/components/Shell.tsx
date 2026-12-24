'use client'

import {
  Bot,
  BriefcaseBusiness,
  CalendarDays,
  ChevronRight,
  FlaskConical,
  LayoutGrid,
  LogOut,
  Menu,
  MessageCircle,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
  X,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NEEDS_ACTION } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { useAppState, useSyncStatus } from '../lib/store'
import { useDropDemoTikTokBaseline } from '../lib/tiktokData'
import { cx } from '../lib/cx'
import { SetupDrawer } from '../modules/Setup'
import { SyncBanner } from './SyncBanner'

interface Route {
  slug: string
  href: string
  label: string
  description: string
  icon: LucideIcon
}

const ROUTES: Route[] = [
  { slug: 'overview', href: '/', label: 'Overview', description: 'Mission control', icon: LayoutGrid },
  { slug: 'audience', href: '/audience', label: 'Audience', description: 'TikTok, X, Threads', icon: TrendingUp },
  { slug: 'studio', href: '/studio', label: 'Content Engine', description: 'Calendar & briefs', icon: CalendarDays },
  { slug: 'intelligence', href: '/intelligence', label: 'Viral Hooks', description: 'Analytics & insights', icon: FlaskConical },
  { slug: 'agents', href: '/agents', label: 'Agents', description: 'Analyst and creative agents', icon: Bot },
  { slug: 'settings', href: '/settings', label: 'Settings', description: 'Accounts & connections', icon: SlidersHorizontal },
  { slug: 'engagement', href: '/engagement', label: 'Inbox', description: 'Comments and DMs', icon: MessageCircle },
  { slug: 'revenue', href: '/revenue', label: 'Brand & Revenue', description: 'Leads and partnerships', icon: BriefcaseBusiness },
  { slug: 'goals', href: '/goals', label: 'Goals', description: 'Milestones, routines and tasks', icon: Target },
]

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [navOpen, setNavOpen] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeMenuButton = useRef<HTMLButtonElement>(null)
  useDropDemoTikTokBaseline()
  const profile = useProfile()
  const brand = profile.brandName.trim() || 'GROWTH OS'
  const route = ROUTES.find((r) => r.href === pathname) ?? ROUTES[0]
  const syncMode = useSyncStatus().mode
  const needsReply = useAppState().engagements.filter((e) => NEEDS_ACTION.includes(e.status) && (profile.sample || !e.demo)).length

  useEffect(() => {
    document.title = `${route.label} · ${brand} Growth OS`
  }, [route, brand])

  useEffect(() => {
    if (!navOpen) return
    closeMenuButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavOpen(false)
        menuButton.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <a href="#main-content" className="sr-only z-50 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-ink-950 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <aside
        id="main-navigation"
        className={cx(
          'rail fixed inset-y-0 left-0 z-40 w-[min(19rem,100vw)] flex-col overflow-y-auto p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-full',
          navOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-3 px-2 pt-2 pb-5">
          <svg width="37" height="37" className="mark shrink-0" viewBox="0 0 44 44" fill="none" aria-hidden>
            {Array.from({ length: 9 }, (_, i) => <path key={i} transform={`rotate(${40 * i} 22 22)`} d="M22 2C35 2 40 16 29 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>)}
          </svg>
          <div className="min-w-0">
            <div className="truncate font-semibold tracking-wide">{brand}</div>
            <div className="text-[10px] text-muted">Growth Operating System</div>
          </div>
          <button ref={closeMenuButton} className="ml-auto flex size-11 items-center justify-center text-muted lg:hidden" onClick={() => { setNavOpen(false); menuButton.current?.focus() }} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <div className="border-t border-ink-600 pt-5 pb-3 px-2 text-[11px] tracking-widest text-accent uppercase">
          Command center
        </div>
        <nav className="flex flex-col gap-1.5">
          {ROUTES.map((r, i) => {
            const active = r.slug === route.slug
            return (
              <Link
                key={r.slug}
                href={r.href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors',
                  i === 6 && 'mt-3 border-t border-ink-600',
                  active ? 'lit' : 'hover:bg-ink-800',
                )}
              >
                <r.icon size={18} className={active ? 'text-accent' : 'text-muted group-hover:text-fg'} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">
                    {i < 6 && <span className="text-xs text-faint">0{i + 1} / </span>}{r.label}
                  </span>
                  <span className={cx('block truncate text-xs text-muted', i >= 6 && 'hidden')}>
                    {r.slug === 'agents'
                      ? `${profile.agents.analyst.name} & ${profile.agents.creative.name}`
                      : r.slug === 'revenue' && profile.company.trim()
                        ? `${profile.company} leads and partnerships`
                        : r.description}
                  </span>
                </span>
                {r.slug === 'engagement' && needsReply > 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 font-mono text-xs font-medium text-ink-950" aria-label={`${needsReply} need a reply`} title={`${needsReply} need a reply`}>
                    {needsReply}
                  </span>
                )}
                {active && <ChevronRight size={16} className="text-accent" />}
              </Link>
            )
          })}
        </nav>
        <div className="mt-auto pt-6">
          <Link href="/studio" className="lit flex items-center gap-3 rounded-2xl p-3 text-xs"><ShieldCheck size={21}/><span>Buffer Gate<br/><strong className="font-medium">Approval required</strong></span></Link>
          <div className="mt-5 flex items-center gap-3 border-t border-ink-600 px-2 pt-4">
            <span className="orb">{profile.creatorName.slice(0, 1)}</span>
            <div className="min-w-0 text-sm"><div className="truncate">{profile.handles.tiktok || profile.creatorName}</div>
            {profile.sample ? <button className="text-xs underline" onClick={() => setSetupOpen(true)}>Sample / Make it yours</button> : <span className="text-xs">Creator</span>}</div>
          </div>
        </div>
        {syncMode !== 'local' && (
          <form method="post" action="/auth/logout" className="mt-4 px-2">
            <button type="submit" className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-xs text-muted hover:text-fg">
              <LogOut size={14} /> Sign out
            </button>
          </form>
        )}
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="min-w-0">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-ink-600 bg-ink-950/90 px-4 py-3 backdrop-blur lg:hidden">
          <button ref={menuButton} onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="main-navigation" className="flex size-11 items-center justify-center text-muted">
            <Menu size={20} />
          </button>
          <span className="text-sm font-medium">{route.label}</span>
          <Link href="/studio" className="ml-auto flex items-center gap-1 text-xs"><ShieldCheck size={16}/>Approval required</Link>
        </div>
        <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1640px] outline-none p-4 sm:p-6 xl:p-7">
          {profile.sample && (
            <button className="mb-3 text-xs text-muted underline lg:hidden" onClick={() => setSetupOpen(true)}>Fictional sample / Make it yours</button>
          )}
          <SyncBanner />
          {children}
        </main>
        <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} />
      </div>
    </div>
  )
}
