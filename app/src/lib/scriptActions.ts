'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { SCRIPT_STATUSES, type ScriptChange, type ScriptVersion } from './scripts'
import { loadVersions, saveChange } from './scripts.server'
import { checkLogin } from './session.server'
import { apiBase } from './workspace.server'

async function signedIn() {
  if (!apiBase()) return true
  const auth = (await headers()).get('authorization')
  return !!auth && (await checkLogin(apiBase(), auth)) === 'ok'
}

/** What the browser sent, as a change this app knows, or null. */
function known(c: ScriptChange): ScriptChange | null {
  if (c?.kind === 'restore') return { kind: 'restore' }
  if (c?.kind === 'redo') return { kind: 'redo', note: String(c.note) }
  if (c?.kind === 'edit') return { kind: 'edit', text: String(c.text) }
  return c?.kind === 'status' && SCRIPT_STATUSES.includes(c.status) && (c.status as string) !== 'redo' ? { kind: 'status', status: c.status } : null
}

/** The creator changes a script: approve, reject, put back, redo or edit. Only her file changes: nothing is posted, scheduled or sent. */
export async function changeScript(id: string, rev: string, change: ScriptChange): Promise<string | null> {
  const c = known(change)
  if (!c) return 'Unknown change.'
  if (!(await signedIn())) return 'Sign in again to change a script.'
  const error = await saveChange(String(id), String(rev), c)
  if (!error) {
    revalidatePath('/')
    revalidatePath('/scripts')
  }
  return error
}

export async function scriptVersions(file: string): Promise<ScriptVersion[]> {
  return (await signedIn()) ? loadVersions(String(file)) : []
}
