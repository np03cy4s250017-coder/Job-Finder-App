import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { initializeDatabase } from '../db'
import { sessions, users } from '../db/schema'
import { DEMO_ACCOUNTS } from '../db/seed'
import { createTestDatabase } from '../db/testing'
import { AuthError, createAuthService } from './service'
import { readSessionToken, serializeSessionCookie } from './sessions'

const handle = createTestDatabase()
const now = new Date('2026-08-21T12:00:00Z')

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'when-empty' })
})

afterAll(() => handle.cleanup())

describe('authentication service', () => {
  it('logs in a seeded account and resolves its opaque database session', async () => {
    const auth = createAuthService(handle.db, { now: () => now, sessionTtlMs: 60_000 })
    const result = await auth.login({
      email: DEMO_ACCOUNTS.candidate.email,
      password: DEMO_ACCOUNTS.candidate.password,
    })

    expect(result.user.id).toBe(DEMO_ACCOUNTS.candidate.id)
    expect(result.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(await auth.authenticateToken(result.session.token, now)).toEqual(result.user)

    const cookie = serializeSessionCookie(result.session, { secure: false })
    expect(cookie).toContain('HttpOnly')
    expect(readSessionToken(cookie)).toBe(result.session.token)

    const productionCookie = serializeSessionCookie(result.session, { secure: true })
    expect(productionCookie).toContain('__Host-devjobs_session=')
    expect(productionCookie).toContain('Secure')
    expect(readSessionToken(productionCookie)).toBe(result.session.token)
  })

  it('returns the same credential error for unknown users and bad passwords', async () => {
    const auth = createAuthService(handle.db, { now: () => now })
    for (const input of [
      { email: 'unknown@devjobs.local', password: 'WrongPassword!2026' },
      { email: DEMO_ACCOUNTS.candidate.email, password: 'WrongPassword!2026' },
    ]) {
      await expect(auth.login(input)).rejects.toMatchObject({
        code: 'invalid_credentials',
      } satisfies Partial<AuthError>)
    }
  })

  it('normalizes registration email and revokes sessions on logout', async () => {
    const auth = createAuthService(handle.db, { now: () => now })
    const result = await auth.registerCandidate({
      email: '  NEW.CANDIDATE@Example.com ',
      name: 'New Candidate',
      password: 'LongCandidate!2026',
    })
    expect(result.user.email).toBe('new.candidate@example.com')

    await auth.logout(result.session.token)
    expect(await auth.authenticateToken(result.session.token, now)).toBeNull()
  })

  it('keeps at most four live sessions per user, counting the one just created', async () => {
    const auth = createAuthService(handle.db)
    await auth.registerCandidate({
      email: 'cap@devjobs.local',
      name: 'Cap Tester',
      password: 'Candidate!2026',
    })

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await auth.login({ email: 'cap@devjobs.local', password: 'Candidate!2026' })
    }

    const rows = await handle.db
      .select({ tokenHash: sessions.tokenHash })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(users.email, 'cap@devjobs.local'))

    expect(rows).toHaveLength(4)
  })
})
