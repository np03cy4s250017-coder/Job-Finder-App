import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import { z } from 'zod'

import type { Database } from '../db/client'
import { candidateProfiles, users } from '../db/schema'
import { hashPassword, passwordSchema, verifyPassword } from './password'
import {
  createSession,
  limitConcurrentSessions,
  revokeSession,
  validateSession,
  type CreatedSession,
  type SessionUser,
} from './sessions'

const registrationSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(2).max(80),
  password: passwordSchema,
})

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().max(128),
})

export type AuthErrorCode = 'email_taken' | 'invalid_credentials'

export class AuthError extends Error {
  readonly code: AuthErrorCode

  constructor(code: AuthErrorCode, message: string) {
    super(message)
    this.name = 'AuthError'
    this.code = code
  }
}

export interface AuthResult {
  readonly user: SessionUser
  readonly session: CreatedSession
}

export interface AuthService {
  registerCandidate(input: z.input<typeof registrationSchema>): Promise<AuthResult>
  login(input: z.input<typeof loginSchema>): Promise<AuthResult>
  authenticateToken(token: string, now?: Date): Promise<SessionUser | null>
  logout(token: string): Promise<void>
}

let dummyHashPromise: Promise<string> | null = null

function normaliseEmail(email: string): string {
  return email.trim().toLocaleLowerCase('en-US')
}

function publicUser(row: typeof users.$inferSelect): SessionUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role }
}

export function createAuthService(
  db: Database,
  options: { readonly now?: () => Date; readonly sessionTtlMs?: number } = {},
): AuthService {
  const now = options.now ?? (() => new Date())

  return {
    async registerCandidate(input) {
      const parsed = registrationSchema.parse({
        ...input,
        email: normaliseEmail(input.email),
      })
      const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.email)).limit(1)
      if (existing.length > 0) {
        throw new AuthError('email_taken', 'An account already exists for this email address.')
      }

      const timestamp = now().getTime()
      const user = {
        id: randomUUID(),
        email: parsed.email,
        name: parsed.name,
        passwordHash: await hashPassword(parsed.password),
        role: 'candidate' as const,
        createdAt: timestamp,
        updatedAt: timestamp,
      }

      try {
        await db.transaction(async (tx) => {
          await tx.insert(users).values(user)
          await tx.insert(candidateProfiles).values({
            userId: user.id,
            remotePreference: false,
            updatedAt: timestamp,
          })
        })
      } catch (error) {
        const raced = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.email)).limit(1)
        if (raced.length > 0) {
          throw new AuthError('email_taken', 'An account already exists for this email address.')
        }
        throw error
      }

      const session = await createSession(db, user.id, {
        now: now(),
        ttlMs: options.sessionTtlMs,
      })
      return { user: publicUser(user), session }
    },

    async login(input) {
      const parsed = loginSchema.parse({
        ...input,
        email: normaliseEmail(input.email),
      })
      const rows = await db.select().from(users).where(eq(users.email, parsed.email)).limit(1)
      const user = rows[0]
      dummyHashPromise ??= hashPassword('not-a-real-password')
      const passwordHash = user?.passwordHash ?? (await dummyHashPromise)
      const valid = await verifyPassword(passwordHash, parsed.password)

      if (user === undefined || !valid) {
        throw new AuthError('invalid_credentials', 'Email or password is incorrect.')
      }

      const session = await createSession(db, user.id, {
        now: now(),
        ttlMs: options.sessionTtlMs,
      })
      // After creation, so the new session counts toward the cap rather than
      // pushing the total to keep + 1.
      await limitConcurrentSessions(db, user.id, 4, now())
      return { user: publicUser(user), session }
    },

    authenticateToken(token, at = now()) {
      return validateSession(db, token, at)
    },

    logout(token) {
      return revokeSession(db, token)
    },
  }
}
