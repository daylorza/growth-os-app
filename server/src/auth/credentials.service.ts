import { Inject, Injectable } from '@nestjs/common'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { Actor } from '../common/actor'
import { MAIN } from '../common/tenant'
import { CONFIG, type AppConfig, type TenantConfig } from '../config'

const digest = (s: string) => createHash('sha256').update(s).digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))

/**
 * Two credential kinds:
 * - HTTP Basic with the creator login (browser dashboard, curl): role creator.
 * Either one also decides the workspace (tenant).
 * - Bearer key, one per role (analyst, creative, creator scripts, scheduler).
 */
@Injectable()
export class CredentialsService {
  private readonly workspaces: Pick<TenantConfig, 'id' | 'creatorUser' | 'creatorPass' | 'keys'>[]

  constructor(@Inject(CONFIG) config: AppConfig) {
    this.workspaces = [{ id: MAIN, creatorUser: config.creatorUser, creatorPass: config.creatorPass, keys: config.keys }, ...(config.tenants ?? [])]
  }

  authenticate(authorization: string | undefined): Actor | null {
    if (!authorization) return null
    const [scheme, value = ''] = authorization.split(' ', 2)
    if (scheme?.toLowerCase() === 'basic') {
      const decoded = Buffer.from(value, 'base64').toString('utf8')
      const i = decoded.indexOf(':')
      if (i < 0) return null
      const [user, pass] = [decoded.slice(0, i), decoded.slice(i + 1)]
      let found: Actor | null = null
      for (const w of this.workspaces) {
        const ok = [same(user, w.creatorUser), same(pass, w.creatorPass)].every(Boolean)
        if (ok) found = { name: w.creatorUser, role: 'creator', via: 'login', tenant: w.id }
      }
      return found
    }
    if (scheme?.toLowerCase() === 'bearer' && value) {
      // Compare against every key so timing does not reveal which one matched.
      let found: Actor | null = null
      for (const w of this.workspaces) for (const k of w.keys) if (same(value, k.token)) found = { name: k.name, role: k.role, via: 'key', tenant: w.id, ...(k.scope ? { scope: k.scope } : {}) }
      return found
    }
    return null
  }
}
