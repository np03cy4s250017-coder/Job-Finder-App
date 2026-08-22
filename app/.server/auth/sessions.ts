import { createHash, randomBytes } from 'node:crypto'

import { and, eq, gt, inArray, lt } from 'drizzle-orm'

import type { Database } from '../db/client'
import { sessions, users, type UserRole } from '../db/schema'

export const SESSION_COOKIE_NAME = 'devjobs_session'
export const SECURE_SESSION_COOKIE_NAME = '__Host-devjobs_session'
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000

function sessionCookieName(secure: boolean): string {
  return secure ? SECURE_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME
}

export interface SessionUser {
  readonly id: string
  readonly email: string
  readonly name: string
  readonly role: UserRole
}

export interface CreatedSession {
  readonly token: string
  readonly expiresAt: Date
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export async function createSession(
  db: Database,
  userId: string,
  options: { readonly now?: Date; readonly ttlMs?: number } = {},
): Promise<CreatedSession> {
  const now = options.now ?? new Date()
  const ttlMs = options.ttlMs ?? DEFAULT_SESSION_TTL_MS
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + ttlMs)

  await db.insert(sessions).values({
    tokenHash: hashSessionToken(token),
    userId,
    expiresAt: expiresAt.getTime(),
    createdAt: now.getTime(),
    lastSeenAt: now.getTime(),
  })

  return { token, expiresAt }
}

export async function validateSession(
  db: Database,
  token: string,
  now: Date = new Date(),
): Promise<SessionUser | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null

  const tokenHash = hashSessionToken(token)
  const rows = await db
    .select({
      tokenHash: sessions.tokenHash,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1)

  const row = rows[0]
  if (row === undefined) return null
  if (row.expiresAt <= now.getTime()) {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
    return null
  }

  if (now.getTime() - row.lastSeenAt >= 5 * 60 * 1_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: now.getTime() })
      .where(eq(sessions.tokenHash, tokenHash))
  }

  return { id: row.id, email: row.email, name: row.name, role: row.role }
}

export async function revokeSession(db: Database, token: string): Promise<void> {
  if (token === '') return
  await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)))
}

export async function revokeAllUserSessions(db: Database, userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId))
}

export async function deleteExpiredSessions(db: Database, now: Date = new Date()): Promise<number> {
  const result = await db.delete(sessions).where(lt(sessions.expiresAt, now.getTime()))
  return result.rowsAffected
}

export function serializeSessionCookie(
  session: CreatedSession,
  options: { readonly secure?: boolean } = {},
): string {
  const secure = options.secure ?? process.env.NODE_ENV === 'production'
  const maxAgeSeconds = Math.max(0, Math.floor((session.expiresAt.getTime() - Date.now()) / 1_000))
  return [
    `${sessionCookieName(secure)}=${session.token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export function clearSessionCookies(
  options: { readonly secure?: boolean } = {},
): readonly string[] {
  const secure = options.secure ?? process.env.NODE_ENV === 'production'
  // Both names are cleared unconditionally. It costs one header and it closes
  // the case where an injected unprefixed cookie would outlive sign-out.
  return [SESSION_COOKIE_NAME, SECURE_SESSION_COOKIE_NAME].map((name) =>
    [
      `${name}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
      ...(secure ? ['Secure'] : []),
    ].join('; '),
  )
}

export function readSessionToken(
  cookieHeader: string | null,
  options: { readonly secure?: boolean } = {},
): string | null {
  if (cookieHeader === null) return null
  const secure = options.secure ?? process.env.NODE_ENV === 'production'

  // Over HTTPS only the __Host- prefixed cookie is trusted. The prefix is what
  // stops a sibling subdomain from writing a session cookie for this origin;
  // accepting the bare name as a fallback would hand that guarantee back.
  const accepted: readonly string[] = secure
    ? [SECURE_SESSION_COOKIE_NAME]
    : [SESSION_COOKIE_NAME, SECURE_SESSION_COOKIE_NAME]

  for (const cookie of cookieHeader.split(';')) {
    const [name, ...value] = cookie.trim().split('=')
    if (name !== undefined && accepted.includes(name)) return value.join('=') || null
  }
  return null
}

export async function limitConcurrentSessions(
  db: Database,
  userId: string,
  keep: number,
  now: Date = new Date(),
): Promise<void> {
  const live = await db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now.getTime())))
    .orderBy(sessions.lastSeenAt)

  const stale = live.slice(0, Math.max(0, live.length - keep)).map(({ tokenHash }) => tokenHash)
  if (stale.length === 0) return

  // One statement, not one per row: each round trip to a remote libSQL server
  // costs more than the delete itself.
  await db.delete(sessions).where(inArray(sessions.tokenHash, stale))
}
