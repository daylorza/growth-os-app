import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { ROUTES, rolesFor, type RouteSpec } from '@growth-os/contracts'
import type { Response } from 'express'
import type { AuthedRequest } from '../common/actor'
import { enterTenant } from '../common/tenant'
import { CredentialsService } from './credentials.service'

export const CHALLENGE = 'Basic realm="Growth OS", charset="UTF-8"'

/** All the scripts folder sync needs. Its key can read and update script files, and cannot approve or publish anything. */
const SYNC_ROUTES = ['GET /api/scripts', 'PUT /api/scripts/file']

const toExpress = (p: string) => p.replace(/\{(\w+)\}/g, ':$1')
const TABLE = new Map<string, RouteSpec>(ROUTES.map((r) => [`${r.method} ${toExpress(r.path)}`, r]))

/**
 * Global guard driven by the contract route table: a route that is not in the table is refused,
 * every non-public route needs a credential, and the caller's role must be allowed on that route.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly credentials: CredentialsService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>()
    const spec = TABLE.get(`${req.method} ${req.route?.path}`)
    if (spec?.public) return true
    const actor = this.credentials.authenticate(req.header('authorization'))
    if (!actor) {
      ctx.switchToHttp().getResponse<Response>().setHeader('WWW-Authenticate', CHALLENGE)
      throw new UnauthorizedException()
    }
    // A key sent in the URL (moved into the header by the dashboard host) must be the connector key.
    if (req.header('x-growth-key-source') === 'query' && actor.scope !== 'mcp') throw new ForbiddenException('Only the connector key may be sent in the URL.')
    if (!spec) throw new ForbiddenException('This route is not in the API contract.')
    if (actor.scope === 'mcp' && spec.path !== '/mcp') throw new ForbiddenException('This key only works on /mcp.')
    if (actor.scope === 'scripts' && !SYNC_ROUTES.includes(`${spec.method} ${spec.path}`)) throw new ForbiddenException('This key only syncs script files.')
    if (!rolesFor(spec).includes(actor.role)) throw new ForbiddenException(`The ${actor.role} role cannot call ${spec.method} ${spec.path}.`)
    enterTenant(actor.tenant)
    // The dashboard identifies itself (only on a real browser login, never an API key) so writes are attributed to it.
    req.actor = actor.role === 'creator' && actor.via === 'login' && req.header('x-growth-client') === 'dashboard' ? { ...actor, name: 'dashboard' } : actor
    return true
  }
}
