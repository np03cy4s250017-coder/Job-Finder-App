import { redirect } from 'react-router'

import {
  clearSessionCookies,
  readSessionToken,
  serializeSessionCookie,
  type CreatedSession,
  type SessionUser,
} from './auth'
import type { UserRole } from './db'
import { getRuntimeServices } from './runtime'
import { requestUsesSecureCookies } from './security/cookies'

export async function getViewer(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request.headers.get('Cookie'), {
    secure: requestUsesSecureCookies(request),
  })
  if (token === null) return null
  const { auth } = await getRuntimeServices()
  return auth.authenticateToken(token)
}

export async function requireViewer(
  request: Request,
  roles: readonly UserRole[] = [],
): Promise<SessionUser> {
  const viewer = await getViewer(request)
  if (viewer === null) {
    const url = new URL(request.url)
    const returnTo = `${url.pathname}${url.search}`
    throw redirect(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`)
  }
  if (roles.length > 0 && !roles.includes(viewer.role)) {
    throw new Response('You do not have access to this page.', { status: 403 })
  }
  return viewer
}

export function sessionCookieHeader(request: Request, session: CreatedSession): string {
  return serializeSessionCookie(session, { secure: requestUsesSecureCookies(request) })
}

export function clearedSessionCookieHeaders(request: Request): readonly string[] {
  return clearSessionCookies({ secure: requestUsesSecureCookies(request) })
}

export function safeReturnTo(value: FormDataEntryValue | string | null, fallback = '/jobs'): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return fallback
  try {
    const parsed = new URL(value, 'https://devjobs.local')
    return parsed.origin === 'https://devjobs.local' ? `${parsed.pathname}${parsed.search}${parsed.hash}` : fallback
  } catch {
    return fallback
  }
}
