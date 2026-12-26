'use client'

import { Activity, Bell, Bot, CalendarDays, Coins, LayoutGrid, LogOut, Menu, MessageCircle, Search, SlidersHorizontal, Target, TriangleAlert, UserRound, Users, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { ENGAGEMENT_PLATFORM } from '../lib/labels'
import { useProfile } from '../lib/profile'
import { useAppState, useSyncStatus } from '../lib/store'
import { useDropDemoTikTokBaseline } from '../lib/tiktokData'
import { ago, useNow } from '../lib/useNow'
import { agentLastSeen, KIND_LABEL, waitingOn, type Waiting } from '../lib/waiting'
import { SetupDrawer } from '../modules/Setup'
import { SyncBanner } from './SyncBanner'
import { Drawer, Input } from './ui'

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
  <svg viewBox="0 0 40 40" className="size-10 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
    {[0, 60, 120, 180, 240, 300].map((r) => (
      <path key={r} d="M20 14.5C25 10 31 11.500 35 17" transform={`rotate(${r} 20 20)`} />
    ))}
  </svg>
)

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [navOpen, setNavOpen] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [panel, setPanel] = useState<'search' | 'waiting' | null>(null)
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

  const item = (r: Route, number?: number) => {
    const active = r.slug === route.slug
    return (
      <Link
        key={r.slug}
        href={r.href}
        onClick={() => setNavOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={cx('group flex items-center gap-3.5 rounded-2xl px-3.5 py-2.5 transition-colors', active ? 'edge edge-bright bg-fg/5' : 'hover:bg-fg/6')}
      >
        <r.icon size={19} strokeWidth={1.4} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm">
            {number && <span className="text-muted tabular-nums">{String(number).padStart(2, '0')} / </span>}
            {r.label}
          </span>
          <span className="block truncate text-xs text-muted">{r.slug === 'agents' ? `${profile.agents.analyst.name} and ${profile.agents.creative.name}` : r.description}</span>
        </span>
        {badge[r.slug] > 0 && (
          <span className="rounded-full px-2 py-0.5 text-xs tabular-nums ring-1 ring-inset ring-fg/70" aria-label={`${badge[r.slug]} waiting`}>
            {badge[r.slug]}
          </span>
        )}
      </Link>
    )
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17.5rem_1fr]">
      <a href="#main-content" className="sr-only z-50 rounded-full bg-accent px-4 py-2 text-sm font-medium text-ink-950 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <aside
        id="main-navigation"
        className={cx(
          'fixed inset-y-0 left-0 z-40 w-[min(19rem,100vw)] flex-col overflow-y-auto border-r border-fg/20 bg-ink-800 p-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[17.5rem] lg:bg-ink-950/20',
          navOpen ? 'flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-3 px-1 pt-2 pb-5">
          <Mark />
          <div className="min-w-0">
            <div className="truncate text-base font-light tracking-[0.12em] [font-stretch:122%]">{brand}</div>
            <div className="text-[0.6875rem] tracking-[0.06em] text-muted uppercase">Growth Operating System</div>
          </div>
          <button ref={closeMenuButton} className="ml-auto flex size-11 items-center justify-center lg:hidden" onClick={() => { setNavOpen(false); menuButton.current?.focus() }} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          <div className="label border-t border-fg/20 px-2 pt-5 pb-3">Command center</div>
          {COMMAND.map((r, i) => item(r, i + 1))}
          <div className="label mt-3 px-2 pt-3 pb-2">Daily</div>
          {DAILY.map((r) => item(r))}
        </nav>
        <div className="mt-auto pt-6">
          <Link href={waiting.find((w) => ['failed', 'content', 'version'].includes(w.kind))?.href ?? '/studio'} onClick={() => setNavOpen(false)} className="edge edge-bright flex items-center gap-3 rounded-2xl bg-fg/5 px-4 py-3 transition-colors hover:bg-fg/8">
            <TriangleAlert size={19} strokeWidth={1.4} className="shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="label block text-[0.625rem]">Buffer gate</span>
              <span className="block text-xs">{gate ? `${gate} need${gate === 1 ? 's' : ''} your approval` : 'Approval required. Nothing waiting'}</span>
            </span>
          </Link>
          <p className="mt-4 px-1 text-xs leading-relaxed text-muted">
            Posts go out only through Buffer, per version {profile.creatorName} approved, at the time {profile.creatorName} set.
          </p>
          {syncMode !== 'local' && (
            <form method="post" action="/auth/logout" className="mt-2">
              <button type="submit" className="flex min-h-9 items-center gap-2 px-1 text-xs text-muted hover:text-fg">
                <LogOut size={14} /> Sign out
              </button>
            </form>
          )}
        </div>
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-ink-950/60 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-fg/15 bg-ink-800/90 px-4 py-2.5 backdrop-blur-xl sm:px-6 lg:px-8">
          <button ref={menuButton} onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="main-navigation" className="-ml-2 flex size-11 items-center justify-center lg:hidden">
            <Menu size={20} strokeWidth={1.4} />
          </button>
          <span className="label min-w-0 flex-1 truncate">{route.label}</span>
          <AgentStatus now={now} />
          <button type="button" onClick={() => setPanel('search')} aria-label="Search" className="orb size-11">
            <Search size={17} strokeWidth={1.4} />
          </button>
          <button type="button" onClick={() => setPanel('waiting')} aria-label={`Waiting on you: ${waiting.length}`} className="orb size-11">
            <Bell size={17} strokeWidth={1.4} />
            {waiting.length > 0 && <span className="absolute -top-0.5 -right-1 min-w-5 rounded-full bg-accent px-1 text-center text-[0.6875rem] leading-5 font-medium text-ink-950 tabular-nums" aria-hidden>{waiting.length > 99 ? '99+' : waiting.length}</span>}
          </button>
          <Link href="/settings" className="orb size-11" aria-label={`${profile.creatorName}'s profile and settings`}>
            <UserRound size={17} strokeWidth={1.4} />
          </Link>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto max-w-[92rem] px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          {profile.sample && (
            <div className="edge well mb-6 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">
                You're exploring <strong>{profile.creatorName}</strong>, a fictional sample creator. All names, handles and numbers here are made up.
              </span>
              <button className="btn-primary min-h-9 rounded-full px-4 text-sm" onClick={() => setSetupOpen(true)}>
                Make it yours
              </button>
            </div>
          )}
          <SyncBanner />
          {children}
        </main>
        <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} />
        <Drawer open={panel === 'waiting'} onClose={() => setPanel(null)} title={`Waiting on ${profile.creatorName}`}>
          <WaitingList items={waiting} onPick={() => setPanel(null)} />
        </Drawer>
        <SearchDrawer open={panel === 'search'} onClose={() => setPanel(null)} />
      </div>
    </div>
  )
}

/** When each agent last wrote something. There is no live connection to report, so this never says "online". */
function AgentStatus({ now }: { now: number | null }) {
  const s = useAppState()
  if (now == null) return null
  return (
    <ul className="hidden items-center gap-4 pr-2 text-xs md:flex" aria-label="Agent activity">
      {(['analyst', 'creative'] as const).map((role) => {
        const at = agentLastSeen(s, role)
        const fresh = !!at && now - Date.parse(at) < 86_400_000
        return (
          <li key={role} className="flex items-center gap-2">
            <span className={cx('size-2 rounded-full', fresh ? 'bg-fg shadow-[0_0_8px_1px_rgb(255_240_230/0.8)]' : 'ring-1 ring-fg/80')} aria-hidden />
            {s.profile.agents[role].name}: {at ? ago(at, now) : 'no activity yet'}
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
          <h3 className="label mb-2">{KIND_LABEL[k]}</h3>
          <ul className="flex flex-col gap-2">
            {items.filter((i) => i.kind === k).map((i) => (
              <li key={i.key}>
                <Link href={i.href} onClick={onPick} className="edge block rounded-2xl bg-fg/5 px-4 py-3 text-sm transition-colors hover:bg-fg/8">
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
            <Link href={h.href} onClick={onClose} className="edge block rounded-2xl bg-fg/5 px-4 py-3 text-sm hover:bg-fg/8">
              <span className="block truncate">{h.title}</span>
              <span className="block truncate text-xs text-muted">{h.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Drawer>
  )
}
