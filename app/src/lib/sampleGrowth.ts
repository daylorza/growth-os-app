import { addDays, parseDate, weekRange } from './dates'
import type { FollowerSnapshot, AppState, Checkpoint, ContentItem, HookKind, Platform, PublishTarget, TargetStatus } from './types'

/** Fictional posts, replies, coupons and followers for the sample creator, so every panel has something to show. All of it is made up and marked demo. */
const HOURS: Record<Checkpoint, number> = { h24: 25, h72: 74, d7: 170 }
const GROWTH: Record<Checkpoint, number> = { h24: 0.52, h72: 0.84, d7: 1 }

const isoAt = (date: string, hour: number) => {
  const d = parseDate(date)
  d.setHours(hour)
  return d.toISOString()
}

const target = (platform: Platform, date: string, hour: number, status: TargetStatus, caption: string, reach?: number, rate = 0.05): PublishTarget => {
  const at = Date.parse(isoAt(date, hour))
  const live = status === 'sent'
  const read = (c: Checkpoint) => {
    const n = Math.round((reach ?? 0) * GROWTH[c])
    const measuredAt = new Date(at + HOURS[c] * 3_600_000).toISOString()
    const count = (type: string, name: string, value: number) => ({ type, name, value: Math.round(value), unit: 'count' as const })
    return { measuredAt, ageHours: HOURS[c], values: [platform === 'x' ? count('impressions', 'Impressions', n) : count('views', 'Views', n), count('reactions', 'Reactions', n * rate * 0.72), count('comments', 'Comments', n * rate * 0.19), count('shares', 'Shares', n * rate * 0.09)] }
  }
  const reached = live && reach ? (Object.keys(HOURS) as Checkpoint[]).filter((c) => at + HOURS[c] * 3_600_000 <= Date.now()) : []
  const last = reached.at(-1)
  return {
    platform,
    caption,
    scheduledAt: new Date(at).toISOString(),
    status,
    bufferPostId: live || status === 'scheduled' ? `sample-${platform}-${date}` : '',
    liveUrl: live ? `https://example.com/${platform}/${date}` : '',
    error: '',
    ...(last ? { metrics: { source: 'buffer' as const, measuredAt: read(last).measuredAt, readAt: read(last).measuredAt, values: read(last).values }, checkpoints: Object.fromEntries(reached.map((c) => [c, read(c)])) } : {}),
  }
}

type Row = [title: string, hook: string, kind: HookKind, format: string, platform: Platform, daysAgo: number, reach: number, rate: number]
const POSTS: Row[] = [
  ['Seven dinners from one prompt', 'Watch one prompt turn into seven dinners.', 'outcome', 'Demo', 'threads', 24, 2840, 0.081],
  ['The shopping list that writes itself', 'This list wrote itself while I slept.', 'outcome', 'Demo', 'threads', 20, 2210, 0.072],
  ['I cut my planning to four minutes', 'Four minutes. That is the whole meal plan.', 'outcome', 'Talking head', 'threads', 15, 1960, 0.064],
  ['What my planner gets wrong', 'My planner made one mistake three times.', 'curiosity', 'Talking head', 'threads', 22, 1120, 0.049],
  ['The setting nobody touches', 'There is a setting in every planner nobody opens.', 'curiosity', 'Demo', 'threads', 17, 940, 0.044],
  ['Why Tuesday always fails', 'Every meal plan dies on Tuesday. Here is why.', 'curiosity', 'Talking head', 'threads', 12, 1310, 0.052],
  ['Meal apps ignore your calendar', 'Meal apps fail because they never read your calendar.', 'opinion', 'Talking head', 'threads', 10, 760, 0.038],
  ['One week, no takeaway', 'We went seven days without takeaway.', 'outcome', 'Vlog', 'tiktok', 18, 4120, 0.069],
  ['The fridge photo trick', 'I sent an AI a photo of my fridge.', 'curiosity', 'Demo', 'tiktok', 13, 6350, 0.088],
  ['Stop saving recipes', 'You do not need more recipes.', 'opinion', 'Talking head', 'tiktok', 9, 1870, 0.041],
  ['Architecture in one picture', 'The whole planner fits in one picture.', 'curiosity', 'Thread', 'x', 14, 690, 0.031],
  ['The bug that ate Sunday', 'A single comma cost me Sunday.', 'curiosity', 'Thread', 'x', 8, 1240, 0.036],
]

const sampleFigures = (date: string, totals: FollowerSnapshot['totals'], values: NonNullable<FollowerSnapshot['periods']>[number]['values']) => ({ totals, periods: [{ label: 'Last 7 days', from: addDays(date, -7), to: addDays(date, -1), values }] })

type Seed = Pick<AppState, 'content' | 'engagements' | 'resources' | 'keywords' | 'snapshots' | 'coupons' | 'redemptions' | 'leads' | 'deliveries' | 'handoffs'>

export function sampleGrowth(today: string, blank: (id: string, date: string) => ContentItem): Seed {
  const monday = weekRange(today).start
  const inWeek = (n: number) => addDays(monday, n)
  const base = (id: string, date: string, c: Partial<ContentItem>): ContentItem => ({ ...blank(id, date), demo: true, objective: 'Show one real result and earn a follow.', audience: 'Busy professionals', ...c })

  const published = POSTS.map(([title, hook, kind, format, platform, daysAgo, reach, rate], i) => {
    const date = addDays(today, -daysAgo)
    const t = target(platform, date, 9, 'sent', title, reach, rate)
    return base(`C-${String(i + 11).padStart(3, '0')}`, date, {
      title, format, platform, status: 'published', approval: 'approved', leadHook: kind, publishedAt: t.scheduledAt, url: t.liveUrl, targets: [t],
      ...(kind === 'curiosity' ? { hookCuriosity: hook } : kind === 'opinion' ? { hookOpinion: hook } : { hookOutcome: hook }),
    })
  })

  // This week: earlier days are live, today waits for approval, later days are queued or drafted.
  const WEEK: [string, Platform, number, number][] = [
    ['The five-item pantry', 'threads', 0, 9],
    ['How I test a new recipe', 'x', 1, 11],
    ['Leftovers, planned on purpose', 'tiktok', 2, 18],
    ['One prompt, three budgets', 'threads', 3, 12],
    ['The grocery bill, before and after', 'tiktok', 4, 18],
    ['Batch cooking for people who hate it', 'x', 5, 10],
    ['Sunday reset in one take', 'threads', 6, 17],
  ]
  const week = WEEK.map(([title, platform, n, hour], i) => {
    const date = inWeek(n)
    const when = date < today ? 'past' : date === today ? 'today' : i % 2 ? 'queued' : 'drafted'
    const t = target(platform, date, when === 'today' ? 23 : hour, when === 'past' ? 'sent' : when === 'queued' ? 'scheduled' : 'draft', `${title}. Full plan in the comments.`, when === 'past' ? 900 + i * 210 : undefined)
    return base(`C-${String(i + 31).padStart(3, '0')}`, date, {
      title,
      platform,
      leadHook: 'outcome',
      hookOutcome: `${title}: the result first.`,
      talkingPoints: '1. The result\n2. How it was made\n3. The one thing to copy',
      caption: `${title}. Full plan in the comments.`,
      cta: 'Comment PLAN for the template.',
      mediaUrl: 'https://media.example.com/sample.mp4',
      status: when === 'past' ? 'published' : when === 'queued' ? 'scheduled' : 'needs_review',
      approval: when === 'past' || when === 'queued' ? 'approved' : 'pending',
      ...(when === 'past' ? { url: t.liveUrl, publishedAt: t.scheduledAt } : {}),
      targets: [t],
    })
  })

  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
  const e = (id: string, h: number, x: Partial<AppState['engagements'][number]>): AppState['engagements'][number] => ({
    id, platform: 'threads', sourcePost: '', author: '', comment: '', keyword: '', category: 'question', draftReply: '', status: 'new', leadId: '', note: 'Sample item. Not a real person.', createdAt: ago(h), updatedAt: ago(h), demo: true, ...x,
  })
  const planPost = week[0].targets![0].liveUrl || 'https://example.com/threads/plan'
  return {
    content: [...published, ...week],
    engagements: [
      e('E-011', 3, { kind: 'outreach', author: '@sample_seeker', comment: 'I applied to 100 jobs this month and heard back from two. What am I doing wrong?', searchTerm: 'applied to 100 jobs', sourcePost: 'https://example.com/@sample_seeker/post/1', status: 'drafted', draftReply: 'Two replies from that many is rough, and it is rarely about you. Which part goes quiet: before the first call, or after it?' }),
      e('E-012', 4, { kind: 'outreach', author: '@sample_cook', comment: 'Is there any planner that works around night shifts?', searchTerm: 'meal planner', sourcePost: 'https://example.com/@sample_cook/post/1', status: 'drafted', draftReply: 'Night shifts break most planners because they assume dinner is at six. Do your shifts rotate, or are they fixed?' }),
      e('E-013', 6, { author: '@sample_planner', comment: 'PLAN please!', keyword: 'PLAN', sourcePost: `${planPost}/comment/1`, postUrl: planPost, status: 'sent_by_agent', channel: 'dm', draftReply: 'Hey sample_planner, here is the weekly template: https://example.com/plan', note: 'Sample item. Campaign DM PLAN sent under permit DL-SAMPLE.' }),
      e('E-014', 8, { platform: 'instagram', author: '@sample_brand', comment: 'Would you review our kitchen scale?', category: 'collaboration', status: 'escalated', sourcePost: 'https://example.com/p/sample' }),
      e('E-015', 30, { platform: 'tiktok', author: '@sample_fan', comment: 'Did the fridge photo thing really work?', status: 'posted_by_day', draftReply: 'It did, twice. The second try even spotted the open yoghurt.' }),
    ],
    resources: [{ id: 'RS-001', name: 'Weekly plan template', url: 'https://example.com/plan', description: 'A blank week with a shopping list', demo: true }],
    keywords: [{ id: 'K-010', keyword: 'PLAN', approvedResource: 'Weekly plan template: https://example.com/plan', resourceId: 'RS-001', postUrls: [planPost], deliveryMethod: 'DM', cta: 'Comment PLAN for the template.', replyTemplate: 'Hey {name}, here is the weekly template: {link}', active: true, demo: true }],
    // X stops three weeks ago, to show how an old number is flagged.
    snapshots: [
      ...(['threads', 'x'] as const).flatMap((platform, k) =>
        Array.from({ length: 30 }, (_, i) => {
          const date = addDays(today, i - (k ? 50 : 30))
          return { id: `S-${platform}-${i}`, platform, date, count: (k ? 118 : 204) + Math.round(i * (k ? 1.1 : 2.6) + Math.sin(i * 1.3) * 3), source: 'Sample data (fictional)', verified: false, demo: true, ...(i === 29 ? sampleFigures(date, k ? { following: '96', posts: '310' } : { following: '142' }, k ? { views: '2,310', profileViews: '19', likes: '41', comments: '6', shares: '4', netFollowers: '+7' } : { views: '5.6K', likes: '212', comments: '38', netFollowers: '+18' }) : {}) }
        }),
      ),
      { id: 'S-tiktok-file', platform: 'tiktok', date: addDays(today, -1), count: 412, source: 'Sample data (fictional)', verified: false, demo: true, ...sampleFigures(addDays(today, -1), { following: '58', likes: '6,120' }, { views: '3.4K', profileViews: '61', likes: '188', comments: '14', shares: '22', netFollowers: '+9' }) },
    ],
    coupons: [
      { id: 'CO-001', code: 'PLAN-EP1', contentItemId: 'C-019', offer: 'Kitchen audit', percentOff: 50, active: true, demo: true },
      { id: 'CO-002', code: 'PLAN-EP2', contentItemId: 'C-018', offer: 'Kitchen audit', percentOff: 50, active: true, demo: true },
    ],
    redemptions: [{ id: 'RD-001', couponId: 'CO-001', code: 'PLAN-EP1', contentItemId: 'C-019', customer: 'sample-buyer@example.com', amount: 75, currency: 'USD', at: ago(11), source: 'Sample checkout', leadId: 'L-001', demo: true }],
    leads: [{ id: 'L-001', handle: 'sample-buyer@example.com', platform: 'other', type: 'client_inquiry', status: 'new', summary: 'Redeemed PLAN-EP1 (Kitchen audit), 75 USD.', nextStep: 'Follow up on the redemption', source: 'Coupon PLAN-EP1 · C-019', revenueEvidence: '', createdAt: addDays(today, -1), demo: true }],
    deliveries: [{ id: 'DL-SAMPLE', campaignId: 'K-010', keyword: 'PLAN', engagementId: 'E-013', platform: 'threads', recipient: '@sample_planner', postUrl: planPost, text: 'Hey sample_planner, here is the weekly template: https://example.com/plan', status: 'delivered', issuedAt: ago(6), resultAt: ago(5.9), note: '' }],
    handoffs: [],
  }
}
