'use client'

import { Activity, Bell, Bot, CalendarDays, Coins, LayoutGrid, LogOut, Menu, MessageCircle, Moon, Search, ShieldCheck, SlidersHorizontal, Sun, Target, UserRound, Users, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { ENGAGEMENT_PLATFORM } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { useAppState, useSyncStatus } from '../lib/store'
import { setTheme, useMounted, useTheme } from '../lib/theme'
import { useDropDemoTikTokBaseline } from '../lib/tiktokData'
import { ago, useNow } from '../lib/useNow'
import { agentLastSeen, KIND_LABEL, waitingOn, type Waiting } from '../lib/waiting'
import { SetupDrawer } from '../modules/Setup'
import { BriefingDrawer } from './Briefing'
import { AgentBot } from './fx'
import { QuickMenu } from './QuickMenu'
import { SyncBanner } from './SyncBanner'
import { Button, Drawer, Input } from './ui'

interface Route {
  slug: string
  href: string
  label: string
  description: string
  icon: LucideIcon
}

const COMMAND: Route[] = [
  { slug: 'overview', href: '/', label: 'Overview', description: 'What needs you today', icon: LayoutGrid },
  { slug: 'audience', href: '/audience', label: 'Audience', description: 'TikTok, X, Threads', icon: Users },
  { slug: 'studio', href: '/studio', label: 'Content Engine', description: 'Idea to live to learned', icon: CalendarDays },
  { slug: 'intelligence', href: '/intelligence', label: 'Viral Hooks', description: 'Which hook wins, and why', icon: Activity },
  { slug: 'agents', href: '/agents', label: 'Agents', description: '', icon: Bot },
  { slug: 'settings', href: '/settings', label: 'Settings', description: 'Accounts and automation', icon: SlidersHorizontal },
]
const DAILY: Route[] = [
  { slug: 'engagement', href: '/engagement', label: 'Inbox', description: 'Replies, targets, campaigns', icon: MessageCircle },
  { slug: 'revenue', href: '/revenue', label: 'Leads & Coupons', description: 'Codes, redemptions, leads', icon: Coins },
  { slug: 'goals', href: '/goals', label: 'Goals', description: 'Milestones and tasks', icon: Target },
]
const ROUTES = [...COMMAND, ...DAILY]

/** The spiral from the layout reference, as thin line work. */
const Mark = () => (
  <svg viewBox="0 0 40 40" className="size-9 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    {[0, 60, 120, 180, 240, 300].map((r) => (
      <path key={r} d="M20 14.5C25 10 31 11.500 35 17" transform={`rotate(${r} 20 20)`} />
    ))}
  </svg>
)

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [navOpen, setNavOpen] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [panel, setPanel] = useState<'search' | 'waiting' | 'briefing' | null>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeMenuButton = useRef<HTMLButtonElement>(null)
  useDropDemoTikTokBaseline()
  const profile = useProfile()
  const brand = profile.brandName.trim() || 'GROWTH OS'
  const route = ROUTES.find((r) => r.href === pathname) ?? ROUTES[0]
  const syncMode = useSyncStatus().mode
  const state = useAppState()
  const now = useNow()
  const waiting = useMemo(() => waitingOn(state, now ?? 0), [state, now])
  const gate = waiting.filter((w) => w.kind === 'content' || w.kind === 'version' || w.kind === 'failed').length
  const inbox = waiting.filter((w) => w.kind === 'reply' || w.kind === 'target' || w.kind === 'escalation').length
  const badge: Record<string, number> = { engagement: inbox, revenue: waiting.filter((w) => w.kind === 'lead').length }

  useEffect(() => {
    document.title = `${route.label} · ${brand} Growth OS`
  }, [route, brand])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPanel('search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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

  const item = (r: Route) => {
    const active = r.slug === route.slug
    return (
      <Link
        key={r.slug}
        href={r.href}
        onClick={() => setNavOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={cx('flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors', active ? 'bg-fg/9 text-fg' : 'text-muted hover:bg-fg/5 hover:text-fg')}
      >
        <r.icon size={17} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{r.label}</span>
        {badge[r.slug] > 0 && <span className="rounded-full bg-fg/9 px-2 py-0.5 text-xs text-fg tabular-nums" aria-label={`${badge[r.slug]} waiting`}>{badge[r.slug]}</span>}
      </Link>
    )
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a href="#main-content" className="sr-only z-50 rounded-full bg-accent px-4 py-2 text-sm font-medium text-ink-950 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <aside
        id="main-navigation"
        className={cx(
          'fixed inset-y-0 left-0 z-40 w-[min(18rem,100vw)] flex-col overflow-y-auto border-r border-ink-700 bg-ink-900 p-3 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[15.5rem]',
          navOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-2.5 px-2 pt-2 pb-5">
          <Mark />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight">{brand}</div>
            <div className="text-xs text-muted">Growth Operating System</div>
          </div>
          <button ref={closeMenuButton} className="ml-auto flex size-11 items-center justify-center lg:hidden" onClick={() => { setNavOpen(false); menuButton.current?.focus() }} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-0.5">
          {COMMAND.map(item)}
          <div className="label px-3 pt-5 pb-2 text-xs text-muted">Daily</div>
          {DAILY.map(item)}
        </nav>
        <div className="mt-auto pt-6">
          <AgentRoster now={now} onPick={() => setNavOpen(false)} />
          <Link href={waiting.find((w) => ['failed', 'content', 'version'].includes(w.kind))?.href ?? '/studio'} onClick={() => setNavOpen(false)} className="edge glass mt-3 block rounded-2xl p-3.5 transition-colors hover:bg-fg/6">
            <span className="flex items-center gap-2 text-[0.8125rem] font-medium"><ShieldCheck size={16} className="shrink-0" aria-hidden /> Buffer gate</span>
            <span className={cx('mt-1.5 block text-xs', gate ? 'text-warn' : 'text-ok')}>{gate ? `${gate} need${gate === 1 ? 's' : ''} your approval` : 'Approval required. Nothing waiting'}</span>
            <span className="mt-1.5 block text-xs leading-relaxed text-muted">Only what {profile.creatorName} approved goes out, at the time {profile.creatorName} set.</span>
          </Link>
          {syncMode !== 'local' && (
            <form method="post" action="/auth/logout" className="mt-2">
              <button type="submit" className="flex min-h-9 items-center gap-2 px-3 text-xs text-muted hover:text-fg">
                <LogOut size={14} aria-hidden /> Sign out
              </button>
            </form>
          )}
        </div>
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-ink-900/85 px-4 py-2.5 backdrop-blur-xl sm:px-6 lg:px-8">
          <button ref={menuButton} onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="main-navigation" className="-ml-2 flex size-11 items-center justify-center lg:hidden">
            <Menu size={20} />
          </button>
          <span className="min-w-0 flex-1 truncate text-sm font-medium lg:invisible">{route.label}</span>
          <button type="button" onClick={() => setPanel('search')} aria-label="Search" className="orb h-10 gap-2 px-3 text-[0.8125rem] text-muted sm:pr-2 sm:pl-3.5">
            <Search size={16} aria-hidden />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded-full bg-fg/7 px-2 py-0.5 font-sans text-xs sm:inline">⌘K</kbd>
          </button>
          <ThemeToggle />
          <button type="button" onClick={() => setPanel('waiting')} aria-label={`Waiting on you: ${waiting.length}`} className="orb size-10">
            <Bell size={16} aria-hidden />
            {waiting.length > 0 && <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-action px-1 text-center text-[0.6875rem] leading-5 font-semibold text-white tabular-nums" aria-hidden>{waiting.length > 99 ? '99+' : waiting.length}</span>}
          </button>
          <Link href="/settings" className="orb size-10" aria-label={`${profile.creatorName}'s profile and settings`}>
            <UserRound size={16} aria-hidden />
          </Link>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto max-w-[84rem] px-4 pt-4 pb-28 outline-none sm:px-6 lg:px-8">
          {profile.sample && (
            <div className="well mb-6 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
              <span className="min-w-0 flex-1 text-muted">
                You're exploring <strong className="text-fg">{profile.creatorName}</strong>, a fictional sample creator. All names, handles and numbers here are made up.
              </span>
              <Button size="sm" className="min-h-9 px-4" onClick={() => setSetupOpen(true)}>Make it yours</Button>
            </div>
          )}
          <SyncBanner />
          {children}
        </main>
        <QuickMenu onBriefing={() => setPanel('briefing')} />
        <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} />
        <Drawer open={panel === 'waiting'} onClose={() => setPanel(null)} title={`Waiting on ${profile.creatorName}`}>
          <WaitingList items={waiting} onPick={() => setPanel(null)} />
        </Drawer>
        <BriefingDrawer open={panel === 'briefing'} onClose={() => setPanel(null)} />
        <SearchDrawer open={panel === 'search'} onClose={() => setPanel(null)} />
      </div>
    </div>
  )
}

function ThemeToggle() {
  const theme = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const Icon = theme === 'dark' ? Sun : Moon
  return (
    <button type="button" className="orb size-10" aria-label={`Switch to ${next} mode`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTheme(next, { x: r.x + r.width / 2, y: r.y + r.height / 2 }) }}>
      {useMounted() && <Icon size={16} aria-hidden />}
    </button>
  )
}

/** When each agent last wrote something. There is no live connection to report, so this never says "online". */
function AgentRoster({ now, onPick }: { now: number | null; onPick: () => void }) {
  const s = useAppState()
  return (
    <ul aria-label="Agent activity">
      {(['analyst', 'creative'] as const).map((role) => {
        const at = agentLastSeen(s, role)
        return (
          <li key={role}>
            <Link href="/agents" onClick={onPick} className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-fg/5">
              <AgentBot role={role} at={at} now={now} />
              <span className="min-w-0">
                <span className="block truncate text-[0.8125rem] font-medium">{s.profile.agents[role].name}</span>
                <span className="block truncate text-xs text-muted">{at && now != null ? `Last wrote ${ago(at, now)}` : 'No activity yet'}</span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function WaitingList({ items, onPick }: { items: Waiting[]; onPick?: () => void }) {
  if (!items.length) return <p className="text-sm">Nothing is waiting. You're clear.</p>
  const kinds = [...new Set(items.map((i) => i.kind))]
  return (
    <div className="flex flex-col gap-5">
      {kinds.map((k) => (
        <section key={k} aria-label={KIND_LABEL[k]}>
          <h3 className="mb-2 text-xs font-medium text-muted">{KIND_LABEL[k]}</h3>
          <ul className="flex flex-col gap-2">
            {items.filter((i) => i.kind === k).map((i) => (
              <li key={i.key}>
                <Link href={i.href} onClick={onPick} className="block rounded-2xl bg-fg/4 px-4 py-3 text-sm transition-colors hover:bg-fg/8">
                  <span className="block truncate">{i.title}</span>
                  <span className="block truncate text-xs text-muted">{i.detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function SearchDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useAppState()
  const [q, setQ] = useState('')
  const text = q.trim().toLowerCase()
  const hits = useMemo(() => {
    if (!text) return []
    const has = (...xs: (string | undefined)[]) => xs.some((x) => x?.toLowerCase().includes(text))
    return [
      ...ROUTES.filter((r) => has(r.label, r.description)).map((r) => ({ key: r.slug, href: r.href, title: r.label, detail: 'Screen' })),
      ...s.content.filter((c) => has(c.id, c.title, c.hookCuriosity, c.hookOpinion, c.hookOutcome)).map((c) => ({ key: c.id, href: `/studio?run=${encodeURIComponent(c.id)}`, title: c.title || 'Untitled', detail: `Content · ${c.id}` })),
      ...s.engagements.filter((e) => has(e.id, e.author, e.comment, e.keyword)).map((e) => ({ key: e.id, href: `/engagement#${e.id}`, title: e.author || e.id, detail: `${ENGAGEMENT_PLATFORM[e.platform]} · ${e.comment}` })),
      ...s.leads.filter((l) => has(l.id, l.handle, l.summary)).map((l) => ({ key: l.id, href: '/revenue', title: l.handle || l.id, detail: `Lead · ${l.summary}` })),
      ...s.coupons.filter((c) => has(c.code, c.offer)).map((c) => ({ key: c.id, href: '/revenue', title: c.code, detail: `Coupon · ${c.offer}` })),
    ].slice(0, 30)
  }, [s, text])
  return (
    <Drawer open={open} onClose={onClose} title="Search">
      <Input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Posts, people, leads, codes" aria-label="Search everything" />
      <p className="mt-3 text-xs text-muted" role="status">{text ? `${hits.length} result${hits.length === 1 ? '' : 's'}` : 'Open this anywhere with Command or Ctrl + K.'}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {hits.map((h) => (
          <li key={h.key}>
            <Link href={h.href} onClick={onClose} className="block rounded-2xl bg-fg/4 px-4 py-3 text-sm hover:bg-fg/8">
              <span className="block truncate">{h.title}</span>
              <span className="block truncate text-xs text-muted">{h.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Drawer>
  )
}
