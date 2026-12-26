import { KIND_LABEL, waitingOn } from './waiting'
import type { sinceYesterday } from './since'
import type { AppState } from './types'

/** The morning briefing as sentences: only counts and titles the dashboard already shows. */
export function briefing(s: AppState, news: ReturnType<typeof sinceYesterday>, now: number, today: string): string[] {
  const waiting = waitingOn(s, now)
  const out = [waiting.length ? `${waiting.length} thing${waiting.length === 1 ? ' is' : 's are'} waiting on you.` : 'Nothing is waiting on you.']
  if (waiting.length) {
    const kinds = [...new Set(waiting.map((w) => w.kind))]
    out.push(`${kinds.map((k) => `${KIND_LABEL[k]}: ${waiting.filter((w) => w.kind === k).length}`).join('. ')}.`)
    out.push(`Start with: ${waiting[0].title}.`)
  }
  const tasks = s.tasks.filter((t) => t.date === today && !t.done)
  out.push(tasks.length ? `Your priorities today: ${tasks.map((t) => t.title).join('. ')}.` : 'No priorities are set for today.')
  out.push(news.length ? `Since yesterday: ${news.slice(0, 3).map((n) => n.title).join('. ')}.` : 'There are no new numbers since yesterday.')
  return out
}
