'use client'

import {
  Activity,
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
import { useAppState, useSyncStatus } from '../lib/store'
import { useDropDemoTikTokBaseline } from '../lib/tiktokData'
import { cx } from '../lib/cx'
import { SetupDrawer } from '../modules/Setup'
import { SyncBanner } from './SyncBanner'
import { MiniWave } from './WaveformChart'

interface Route {
  slug: string
  href: string
  label: string
  description: string
  icon: LucideIcon
  group: 'primary' | 'loops'
}

const ROUTES: Route[] = [
  { slug: 'overview', href: '/', label: 'Overview', description: 'Mission control & daily priorities', icon: LayoutGrid, group: 'primary' },
  { slug: 'audience', href: '/audience', label: 'Audience', description: 'TikTok, X, Threads telemetry', icon: Users, group: 'primary' },
  { slug: 'studio', href: '/studio', label: 'Content Engine', description: 'Pipeline, calendar & queue', icon: CalendarDays, group: 'primary' },
  { slug: 'intelligence', href: '/intelligence', label: 'Viral Hooks', description: 'Hook analytics & weekly summary', icon: Activity, group: 'primary' },
  { slug: 'agents', href: '/agents', label: 'Agents', description: 'Analyst & creative operations', icon: Bot, group: 'primary' },
  { slug: 'settings', href: '/settings', label: 'Settings', description: 'Integrations, Buffer & tenants', icon: SlidersHorizontal, group: 'primary' },
  { slug: 'engagement', href: '/engagement', label: 'Inbox & Replies', description: 'Queue, discovery & keywords', icon: MessageCircle, group: 'loops' },
  { slug: 'revenue', href: '/revenue', label: 'Coupons & Leads', description: 'Promo codes, Stripe & pipeline', icon: Tag, group: 'loops' },
  { slug: 'goals', href: '/goals', label: 'Goals', description: 'Milestones, routines & tasks', icon: Target, group: 'loops' },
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
    s.content.filter((c) => c.status === 'needs_review' || (c.status === 'draft' && c.approval === 'pending')).length +
    s.content.flatMap((c) => c.targets ?? []).filter((t) => t.status === 'draft' || t.status === 'approved').length

  const primaryHandle = Object.values(profile.handles).find((h) => h?.trim()) || `@${profile.creatorName.toLowerCase().replace(/\s+/g, '_')}`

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

  const primaryRoutes = ROUTES.filter((r) => r.group === 'primary')
  const loopRoutes = ROUTES.filter((r) => r.group === 'loops')

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17.5rem_1fr]">
      <a href="#main-content" className="sr-only z-50 rounded-full bg-accent px-4 py-2 text-sm font-medium text-[#fffaf7] focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>

      <aside
        id="main-navigation"
        className={cx(
          'glass-rail fixed inset-y-0 left-0 z-40 flex w-[min(17.5rem,100vw)] flex-col overflow-y-auto px-4 py-5 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[17.5rem]',
          navOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-3 px-1 pb-5">
          <span className="glass-orb flex size-10 shrink-0 items-center justify-center rounded-full text-accent">
            <Orbit size={20} strokeWidth={1.5} />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-[0.14em] text-fg uppercase">{brand}</div>
            <div className="text-[10px] tracking-[0.16em] text-muted uppercase">Growth Operating System</div>
          </div>
          <button
            ref={closeMenuButton}
            className="ml-auto flex size-11 items-center justify-center rounded-full text-muted hover:bg-white/40 lg:hidden"
            onClick={() => { setNavOpen(false); menuButton.current?.focus() }}
            aria-label="Close menu"
          >
            <X size={18} strokeWidth={1.6} />
          </button>
        </div>

        <div className="border-t border-white/45 pt-4 pb-2.5 px-2 text-[10px] font-medium tracking-[0.2em] text-muted uppercase">
          Command Center
        </div>

        <nav aria-label="Command Center" className="flex flex-col gap-1">
          {primaryRoutes.map((r, i) => {
            const active = r.slug === route.slug
            const desc =
              r.slug === 'agents'
                ? `${profile.agents.analyst.name} & ${profile.agents.creative.name} operations`
                : r.description
            return (
              <Link
                key={r.slug}
                href={r.href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-all',
                  active ? 'glass-pill text-fg' : 'text-fg/85 hover:bg-white/35',
                )}
              >
                <r.icon size={17} strokeWidth={1.5} className={active ? 'text-accent' : 'text-muted group-hover:text-fg'} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">
                    <span className="font-mono text-[11px] text-faint">{String(i + 1).padStart(2, '0')} /</span> {r.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted">{desc}</span>
                </span>
                {active && <ChevronRight size={15} strokeWidth={1.5} className="text-accent" />}
              </Link>
            )
          })}
        </nav>

        <div className="mt-4 border-t border-white/40 pt-3.5 pb-2 px-2 text-[10px] font-medium tracking-[0.2em] text-muted uppercase">
          Growth Loops
        </div>

        <nav aria-label="Growth Loops" className="flex flex-col gap-1">
          {loopRoutes.map((r) => {
            const active = r.slug === route.slug
            return (
              <Link
                key={r.slug}
                href={r.href}
                onClick={() => setNavOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-2xl px-3 py-2 transition-all',
                  active ? 'glass-pill text-fg' : 'text-fg/85 hover:bg-white/35',
                )}
              >
                <r.icon size={16} strokeWidth={1.5} className={active ? 'text-accent' : 'text-muted group-hover:text-fg'} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{r.label}</span>
                  <span className="block truncate text-[11px] text-muted">{r.description}</span>
                </span>
                {r.slug === 'engagement' && needsReply > 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 font-mono text-[11px] font-medium text-[#fffaf7]" aria-label={`${needsReply} need a reply`}>
                    {needsReply}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        {/* Pinned Buffer Gate badge (always visible, never buried) */}
        <div className="mt-auto pt-5">
          <Link
            href="/studio"
            onClick={() => setNavOpen(false)}
            className="glass-pill flex items-center gap-2.5 rounded-2xl px-3.5 py-3 transition-colors hover:bg-white/75"
          >
            <ShieldAlert size={16} strokeWidth={1.5} className="shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold tracking-[0.14em] text-fg uppercase">Buffer Gate //</div>
              <div className="text-[10px] tracking-[0.12em] text-muted uppercase">
                Approval Required {pendingApprovals > 0 ? `(${pendingApprovals})` : ''}
              </div>
            </div>
            <MiniWave className="text-accent" />
          </Link>

          <div className="mt-3 flex items-center gap-2.5 px-2 pt-2 border-t border-white/40">
            <span className="glass-orb flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium text-accent uppercase">
              {profile.creatorName.slice(0, 1) || 'C'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-fg">{primaryHandle}</div>
              <div className="text-[10px] tracking-wide text-muted">Draft-Only · {profile.creatorName} approves</div>
            </div>
            {syncMode !== 'local' && (
              <form method="post" action="/auth/logout">
                <button type="submit" aria-label="Sign out" title="Sign out" className="flex size-8 items-center justify-center rounded-full text-muted hover:bg-white/50 hover:text-fg">
                  <LogOut size={14} strokeWidth={1.6} />
                </button>
              </form>
            )}
          </div>
        </div>
      </aside>

      {navOpen && <div className="fixed inset-0 z-30 bg-[#3a251f]/35 backdrop-blur-xs lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="min-w-0">
        <div className="glass-rail sticky top-0 z-20 flex items-center gap-3 border-b border-white/50 px-4 py-2.5 lg:hidden">
          <button
            ref={menuButton}
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-expanded={navOpen}
            aria-controls="main-navigation"
            className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-white/40"
          >
            <Menu size={20} strokeWidth={1.6} />
          </button>
          <span className="text-sm font-medium tracking-wide">{route.label}</span>
          <Link href="/studio" className="ml-auto rounded-full bg-accent/12 px-2.5 py-1 text-[10px] font-medium tracking-wider text-accent uppercase">
            Buffer Gate
          </Link>
        </div>

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1440px] outline-none px-4 py-5 sm:px-7 sm:py-7 xl:px-10">
          {profile.sample && (
            <div className="glass-pill mb-5 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 text-fg">
                You&apos;re exploring <strong>{profile.creatorName}</strong>, a fictional sample creator. All names, handles and numbers here are made up.
              </span>
              <button className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-medium text-[#fffaf7] hover:bg-accent-strong" onClick={() => setSetupOpen(true)}>
                Make it yours
              </button>
            </div>
          )}
          <SyncBanner />
          {children}
        </main>
        <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} />
      </div>
    </div>
  )
}
