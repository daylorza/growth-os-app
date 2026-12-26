/**
 * Syncs the scripts folder with the deployed dashboard, both ways. Safe to run again: files are matched by name.
 *
 *   pnpm scripts:sync                        send what changed here, write back what changed in the dashboard
 *   pnpm scripts:sync --dry-run              only say what it would do
 *   pnpm scripts:sync --keep mac slate.md    settle a conflict (or --keep server)
 *
 * GROWTH_OS_SYNC_URL: the dashboard's address. The key: GROWTH_OS_SCRIPTS_KEY, or the "growth-os-scripts" item in the Mac's Keychain.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { Script } from '@growth-os/contracts'
import { localScriptsDir } from '../src/lib/scriptsFolder.ts'
import { syncScripts, type SyncOptions } from '../src/lib/scriptsSync.ts'

const env = (k: string) => process.env[k]?.trim() ?? ''

function keychain() {
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'growth-os-scripts', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

async function main() {
  const args = process.argv.slice(2)
  const at = args.indexOf('--keep')
  const [side, file] = at < 0 ? [] : args.slice(at + 1)
  if (at >= 0 && ((side !== 'mac' && side !== 'server') || !file)) throw new Error('Use --keep mac <file> or --keep server <file>.')
  const url = env('GROWTH_OS_SYNC_URL').replace(/\/$/, '')
  const dir = localScriptsDir(env('GROWTH_OS_PRIVATE_DIR') || join(process.cwd(), '..', 'private'))
  if (!url) throw new Error('Set GROWTH_OS_SYNC_URL in app/.env.local to the dashboard address, for example http://100.x.y.z:8766.')
  if (!dir) throw new Error('There is no scripts folder. Link it first: README, "Scripts folder".')
  const key = env('GROWTH_OS_SCRIPTS_KEY') || keychain()
  if (!key) throw new Error('There is no sync key on this Mac yet. README, "Sync scripts to the deployed dashboard", step 1.')

  async function call<T>(path: string, body?: object): Promise<T> {
    const res = await fetch(`${url}${path}`, {
      method: body ? 'PUT' : 'GET',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-growth-source': 'scripts-sync' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => { throw new Error('The server cannot be reached. Check that Tailscale is connected, then run this again.') })
    if (res.status === 401) throw new Error('The server refused the key. It may have been rotated: README, step 1.')
    if (res.status === 404) throw new Error('The server does not have script sync yet. Deploy this version first.')
    if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `${path}: ${res.status}`)
    return (await res.json()) as T
  }

  const options: SyncOptions = {
    dir,
    api: { list: () => call<Script[]>('/api/scripts'), save: (body) => call('/api/scripts/file', body) },
    log: console.log,
    dryRun: args.includes('--dry-run'),
    ...(side ? { keep: { side: side as 'mac' | 'server', file } } : {}),
  }
  const r = await syncScripts(options)
  console.log(r.sent + r.written + r.removed + r.conflicts.length ? `${r.sent} sent, ${r.written} written to the folder, ${r.removed} hidden, ${r.conflicts.length} in conflict.${options.dryRun ? ' Dry run: nothing was changed.' : ''}` : 'Everything matches.')
  if (r.conflicts.length) {
    console.log('A file in conflict was not touched on either side. Pick one: pnpm scripts:sync --keep mac <file>, or --keep server <file>.')
    process.exitCode = 1
  }
}

main().catch((e: Error) => {
  console.error(e.message)
  process.exitCode = 1
})
