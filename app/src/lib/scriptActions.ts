'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { SCRIPT_STATUSES, type ScriptStatus } from './scripts'
import { saveStatus } from './scripts.server'
import { checkLogin } from './session.server'
import { apiBase } from './workspace.server'

/** The creator marks a script. It changes one line in her file: nothing is posted, scheduled or sent. */
export async function markScript(id: string, rev: string, status: ScriptStatus): Promise<string | null> {
  if (!SCRIPT_STATUSES.includes(status)) return 'Unknown status.'
  if (apiBase()) {
    const auth = (await headers()).get('authorization')
    if (!auth || (await checkLogin(apiBase(), auth)) !== 'ok') return 'Sign in again to change a script.'
  }
  const error = saveStatus(String(id), String(rev), status)
  if (!error) revalidatePath('/', 'layout')
  return error
}
