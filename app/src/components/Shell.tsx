'use client'

import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarDays,
  ChevronRight,
  LayoutGrid,
  LogOut,
  Menu,
  MessageCircle,
  Orbit,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  Target,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NEEDS_ACTION } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { exitSampleMode, useAppState, useSyncStatus } from '../lib/store'
import { useDropDemoTikTokBaseline } from '../lib/tiktokData'
import { cx } from '../lib/cx'
import { SetupDrawer } from '../modules/Setup'
import { SyncBanner } from './SyncBanner'
import { MiniWave } from './WaveformChart'

interface Route {
  slug: string
  href: string
  label: string
  icon: LucideIcon
  group: 'primary' | 'loops'
}

const ROUTES: Route[] = [
  { slug: 'overview', href: '/', label: 'Overview', icon: LayoutGrid, group: 'primary' },
  { slug: 'audience', href: '/audience', label: 'Audience', icon: Users, group: 'primary' },
  { slug: 'studio', href: '/studio', label: 'Content Engine', icon: CalendarDays, group: 'primary' },
  { slug: 'intelligence', href: '/intelligence', label: 'Hooks & Analytics', icon: Activity, group: 'primary' },
  { slug: 'agents', href: '/agents', label: 'Agents', icon: Bot, group: 'primary' },
  { slug: 'settings', href: '/settings', label: 'Settings', icon: SlidersHorizontal, group: 'primary' },
  { slug: 'engagement', href: '/engagement', label: 'Inbox & Replies', icon: MessageCircle, group: 'loops' },
  { slug: 'revenue', href: '/revenue', label: 'Coupons & Leads', icon: Tag, group: 'loops' },
  { slug: 'goals', href: '/goals', label: 'Goals', icon: Target, group: 'loops' },
]

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [navOpen, setNavOpen] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeMenuButton = useRef<HTMLButtonElement>(null)
  useDropDemoTikTokBaseline()
  const profile = useProfile()
  const s = useAppState()
  const brand = profile.brandName.trim() || 'GROWTH OS'
  const route = ROUTES.find((r) => r.href === pathname) ?? ROUTES[0]
  const syncMode = useSyncStatus().mode
  const needsReply = s.engagements.filter((e) => NEEDS_ACTION.includes(e.status) && !e.demo).length
  const pendingApprovals =
    s.content.filter((c) => !c.demo && (c.status === 'needs_review' || (c.status === 'draft' && c.approval === 'pending'))).length +
    s.content.flatMap((c) => (c.demo ? [] : c.targets ?? [])).filter((t) => t.status === 'draft' || t.status === 'approved').length

  const primaryHandle = Object.values(profile.handles).find((h) => h?.trim()) || profile.creatorName

  useEffect(() => {
    document.title = `${profile.sample ? '[SAMPLE] ' : ''}${route.label} · ${brand}`
  }, [route, brand, profile.sample])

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

  const primaryRoutes = ROUTES.filter((r) => r.group === 'primary')
  const loopRoutes = ROUTES.filter((r) => r.group === 'loops')

  return (
    <div className={cx('min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]', profile.sample && 'sample-mode-frame')}>
      <a href="#main-content" className="sr-only z-50 rounded-full bg-accent px-4 py-2 text-sm font-medium text-[#fffaf7] focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>

      <aside
        id="main-navigation"
        className={cx(
          'glass-rail fixed inset-y-0 left-0 z-40 flex w-[min(16rem,100vw)] flex-col overflow-y-auto px-4 py-6 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[16rem]',
          navOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-3 px-2 pb-6">
          <span className="glass-orb flex size-9 shrink-0 items-center justify-center rounded-full text-accent">
            <Orbit size={18} strokeWidth={1.25} />
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium tracking-[0.2em] text-fg uppercase">{brand}</div>
            <div className="mt-0.5 text-[9px] tracking-[0.22em] text-muted uppercase">
              {profile.sample ? 'SAMPLE PREVIEW' : 'Growth OS'}
            </div>
          </div>
          <button
            ref={closeMenuButton}
            className="ml-auto flex size-11 items-center justify-center rounded-full text-muted hover:bg-white/40 lg:hidden"
            onClick={() => { setNavOpen(false); menuButton.current?.focus() }}
            aria-label="Close menu"
          >
            <X size={18} strokeWidth={1.4} />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex flex-col gap-1 border-t border-white/50 pt-5">
          {primaryRoutes.map((r, i) => {
            const active = r.slug === route.slug
            return (
              <Link
                key={r.slug}
                href={r.href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-full px-3.5 py-2.5 text-[13px] transition-all',
                  active ? 'glass-pill font-medium text-fg' : 'font-light text-fg/80 hover:bg-white/30 hover:text-fg',
                )}
              >
                <r.icon size={15} strokeWidth={1.25} className={active ? 'text-accent' : 'text-muted group-hover:text-fg'} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="mr-1.5 font-mono text-[10px] text-faint">{String(i + 1).padStart(2, '0')}</span>
                  {r.label}
                </span>
                {active && <ChevronRight size={13} strokeWidth={1.4} className="text-accent" />}
              </Link>
            )
          })}
        </nav>

        <nav aria-label="Growth loops" className="mt-5 flex flex-col gap-1 border-t border-white/45 pt-4">
          {loopRoutes.map((r) => {
            const active = r.slug === route.slug
            return (
              <Link
                key={r.slug}
                href={r.href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-full px-3.5 py-2 text-[13px] transition-all',
                  active ? 'glass-pill font-medium text-fg' : 'font-light text-fg/80 hover:bg-white/30 hover:text-fg',
                )}
              >
                <r.icon size={15} strokeWidth={1.25} className={active ? 'text-accent' : 'text-muted group-hover:text-fg'} />
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.slug === 'engagement' && needsReply > 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 font-mono text-[10px] text-[#fffaf7]" aria-label={`${needsReply} need a reply`}>
                    {needsReply}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="mt-auto pt-6">
          <Link
            href="/studio"
            onClick={() => setNavOpen(false)}
            className="glass-pill flex items-center gap-2.5 rounded-full px-3.5 py-2.5 transition-colors hover:bg-white/75"
          >
            <ShieldAlert size={14} strokeWidth={1.35} className="shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium tracking-[0.16em] text-fg uppercase">Buffer Gate</div>
              <div className="text-[10px] text-muted">
                {pendingApprovals > 0 ? `${pendingApprovals} awaiting approval` : 'Approval required'}
              </div>
            </div>
            <MiniWave className="text-accent" />
          </Link>

          <div className="mt-4 flex items-center gap-2.5 border-t border-white/45 px-2 pt-3">
            <span className="glass-orb flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-light text-accent uppercase">
              {profile.creatorName.slice(0, 1) || 'C'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-normal text-fg">{primaryHandle}</div>
              <div className="text-[10px] text-muted">Draft-only</div>
            </div>
            {syncMode !== 'local' && (
              <form method="post" action="/auth/logout">
                <button type="submit" aria-label="Sign out" title="Sign out" className="flex size-8 items-center justify-center rounded-full text-muted hover:bg-white/50 hover:text-fg">
                  <LogOut size={14} strokeWidth={1.4} />
                </button>
              </form>
            )}
          </div>
        </div>
      </aside>

      {navOpen && <div className="fixed inset-0 z-30 bg-[#3a251f]/35 backdrop-blur-xs lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="min-w-0">
        {profile.sample && (
          <div
            role="status"
            data-testid="sample-mode-banner"
            className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b-2 border-warn/60 bg-[#6b3c14] px-5 py-2.5 text-xs tracking-[0.12em] text-[#fffaf5] uppercase"
          >
            <AlertTriangle size={15} strokeWidth={1.75} aria-hidden />
            <span className="font-semibold">SAMPLE MODE</span>
            <span className="min-w-0 flex-1 font-normal tracking-normal normal-case opacity-95">
              Fictional sample data ({profile.creatorName}) — NOT live account metrics.
            </span>
            <button
              type="button"
              onClick={() => exitSampleMode()}
              className="rounded-full border border-white/60 bg-white/15 px-3.5 py-1 text-[11px] font-medium tracking-wider text-white uppercase hover:bg-white/25"
            >
              Exit Sample Mode
            </button>
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="rounded-full bg-[#fffaf5] px-3.5 py-1 text-[11px] font-medium tracking-wider text-[#542e0e] uppercase hover:bg-white"
            >
              Make it yours
            </button>
          </div>
        )}

        <div className="glass-rail sticky top-0 z-20 flex items-center gap-3 border-b border-white/55 px-4 py-2.5 lg:hidden">
          <button
            ref={menuButton}
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls="main-navigation"
            className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-white/40"
          >
            <Menu size={19} strokeWidth={1.4} />
          </button>
          <span className="text-xs font-medium tracking-[0.18em] uppercase">{route.label}</span>
          {profile.sample && (
            <span className="ml-auto rounded-full bg-warn px-2.5 py-0.5 text-[10px] font-semibold tracking-widest text-[#fffaf5] uppercase">
              SAMPLE
            </span>
          )}
        </div>

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1220px] outline-none px-5 py-8 sm:px-9 sm:py-10 xl:px-12">
          <SyncBanner />
          {children}
        </main>
        <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} />
      </div>
    </div>
  )
}
