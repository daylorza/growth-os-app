import { NextResponse, type NextRequest } from 'next/server'
import { clearSession, sameOrigin } from '../../../lib/session.server'

export const POST = (req: NextRequest) => {
  if (!sameOrigin(req)) return new NextResponse('Cross-site logout refused.', { status: 403 })
  return clearSession(NextResponse.redirect(new URL('/login', req.url), 303))
}
