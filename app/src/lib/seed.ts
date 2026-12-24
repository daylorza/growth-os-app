import { BRIEF_FIELDS, UNKNOWN } from './labels'
import { today } from './dates'
import { privateWorkspace } from './private'
import type { AppState, BriefField, BriefKey, ContentItem, Owner, Profile } from './types'

export const blankContent = (id: string, plannedDate: string): ContentItem => ({
  id,
  title: '',
  owner: 'creative',
  status: 'idea',
  platform: 'tiktok',
  plannedDate,
  pillar: 'build',
  format: 'Talking head',
  mode: 'spontaneous',
  objective: '',
  audience: '',
  hookCuriosity: '',
  hookOpinion: '',
  hookOutcome: '',
  talkingPoints: '',
  visuals: '',
  caption: '',
  hashtags: '',
  cta: '',
  xAdaptation: '',
  claimSource: '',
  approval: 'pending',
  experimentId: '',
  url: '',
  publishedAt: '',
  metrics: {},
})

const unknownBrief = () =>
  Object.fromEntries(BRIEF_FIELDS.map((f) => [f.key, { value: UNKNOWN, verified: false }])) as Record<BriefKey, BriefField>

export const DEFAULT_AGENTS: Profile['agents'] = {
  analyst: { name: 'Analyst', role: 'Head of Growth, Audience Intelligence and Community Engagement' },
  creative: { name: 'Creative', role: 'Creative Director, Content Strategist and Brand Architect' },
}

const settings = (start: string): AppState['settings'] => ({ campaignStart: start, tiktokGoal: 1000, weeklyTikTokTarget: 5, planChecks: {} })

/** A real person's empty workspace: their profile, nothing invented. */
export function createBlankSeed(profile: Profile, start: string = today()): AppState {
  const brief = unknownBrief()
  brief.approvalPolicy = { value: `Draft-only. ${profile.creatorName} approves every post, reply, message, claim and commitment.`, verified: true }
  if (profile.handles.tiktok) brief.tiktokHandle = { value: profile.handles.tiktok, verified: false }
  if (profile.handles.x) brief.xHandle = { value: profile.handles.x, verified: false }
  return {
    version: 1,
    profile: { ...profile, sample: false },
    brief,
    settings: settings(start),
    content: [],
    engagements: [],
    resources: [],
    keywords: [],
    snapshots: [],
    experiments: [],
    reports: [],
    leads: [],
    tasks: [],
    checkins: [],
    handoffs: [],
    tiktokImport: null,
  }
}

/** Optional renames for data saved by older builds, kept in the private workspace (they contain names). */
export interface Migrations {
  owners?: Record<string, Owner>
  briefKeys?: Record<string, BriefKey>
  storageKeys?: string[]
}

/** Upgrade saved data: legacy owner names and brief keys, missing profile. */
export function migrateState(saved: Partial<AppState> & Record<string, unknown>, base: AppState, m: Migrations = (privateWorkspace() as { migrations?: Migrations } | undefined)?.migrations ?? {}): AppState {
  const owner = (o: string) => m.owners?.[o] ?? (o as Owner)
  const brief = { ...base.brief, ...(saved.brief ?? {}) } as Record<string, BriefField>
  for (const [old, key] of Object.entries(m.briefKeys ?? {})) {
    if (brief[old]) brief[key] = brief[old]
    delete brief[old]
  }
  const s = { ...base, ...saved, profile: saved.profile ?? base.profile, brief: brief as AppState['brief'] }
  return {
    ...s,
    content: s.content.map((c) => ({ ...c, owner: owner(c.owner) })),
    tasks: s.tasks.map((t) => ({ ...t, owner: owner(t.owner) })),
    handoffs: s.handoffs.map((h) => ({ ...h, from: owner(h.from), to: owner(h.to) })),
  }
}

export function emptyWorkspace(start = today()) {
  return createBlankSeed({ creatorName: 'You', brandName: '', projectName: '', company: '', handles: {}, agents: DEFAULT_AGENTS, sample: false }, start)
}

export function realWorkspace(s: AppState): AppState {
  if (s.profile.sample) return emptyWorkspace()
  const clean = { ...s }
  for (const [key, list] of Object.entries(s)) {
    if (Array.isArray(list)) Object.assign(clean, { [key]: list.filter(row => !row.demo) })
  }
  return clean
}

export function createSeed(start: string = today()): AppState {
  const ws = privateWorkspace()
  if (!ws || ws.profile?.sample) return emptyWorkspace(start)
  const base = ws.profile ? createBlankSeed(ws.profile, start) : emptyWorkspace(start)
  return realWorkspace(migrateState(ws as AppState & Record<string, unknown>, base))
}
