import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { verifyPassword } from '../auth/password'
import { createDatabase, initializeDatabase } from './index'
import { companies, companyMembers, jobs, savedJobs, users } from './schema'
import { DEMO_ACCOUNTS } from './seed'
import { createTestDatabase } from './testing'

const handle = createTestDatabase()

afterAll(() => handle.cleanup())

describe('database initialization', () => {
  it('applies migrations and seeds an empty database exactly once', async () => {
    const first = await initializeDatabase(handle, { seed: 'when-empty' })
    const second = await initializeDatabase(handle, { seed: 'when-empty' })

    expect(first.migrations).toEqual(['0001_initial', '0002_jobs_fts'])
    expect(first.seed.seeded).toBe(true)
    expect(second.migrations).toEqual([])
    expect(second.seed.seeded).toBe(false)

    const jobRows = await handle.db.select({ id: jobs.id }).from(jobs)
    expect(jobRows).toHaveLength(8)
  })

  it('creates the documented accounts and employer ownership', async () => {
    const accountRows = await handle.db
      .select()
      .from(users)
      .where(eq(users.id, DEMO_ACCOUNTS.candidate.id))
      .limit(1)
    expect(accountRows[0]?.email).toBe(DEMO_ACCOUNTS.candidate.email)
    expect(accountRows[0]?.passwordHash).not.toBe(DEMO_ACCOUNTS.candidate.password)
    expect(
      await verifyPassword(accountRows[0]?.passwordHash ?? '', DEMO_ACCOUNTS.candidate.password),
    ).toBe(true)

    const memberships = await handle.db
      .select()
      .from(companyMembers)
      .where(eq(companyMembers.userId, DEMO_ACCOUNTS.employer.id))
    expect(memberships).toEqual([
      expect.objectContaining({
        companyId: DEMO_ACCOUNTS.companyId,
        role: 'owner',
      }),
    ])
  })
})

function causeChain(error: unknown): string {
  const parts: string[] = []
  let current: unknown = error
  while (current instanceof Error) {
    parts.push(current.message)
    current = current.cause
  }
  return parts.join(' | ')
}

describe('referential integrity', () => {
  it('rejects a restricted delete on a connection that did not run migrations', async () => {
    const handle = createTestDatabase()
    await initializeDatabase(handle, { seed: 'when-empty' })

    // A second handle over the same file models a fresh pooled connection,
    // which is what every request gets against a remote libSQL server.
    const fresh = createDatabase({ url: handle.url })
    await fresh.ready
    try {
      // Drizzle wraps driver errors, so the constraint name is on the cause
      // rather than on the message it throws.
      const rejection: unknown = await fresh.db
        .delete(companies)
        .where(eq(companies.id, DEMO_ACCOUNTS.companyId))
        .then(() => null, (error: unknown) => error)

      expect(rejection).not.toBeNull()
      expect(causeChain(rejection)).toMatch(/FOREIGN KEY/i)
    } finally {
      fresh.close()
      handle.cleanup()
    }
  })

  it('cascades a delete through to dependent rows', async () => {
    const handle = createTestDatabase()
    await initializeDatabase(handle, { seed: 'when-empty' })
    const fresh = createDatabase({ url: handle.url })
    await fresh.ready
    try {
      // saved_jobs cascades from jobs. applications deliberately does not --
      // it is ON DELETE RESTRICT -- so asserting against it would prove
      // nothing whether or not enforcement was on.
      await fresh.db.insert(savedJobs).values({
        userId: DEMO_ACCOUNTS.candidate.id,
        jobId: 'job-everest-react',
        savedAt: Date.now(),
      })
      await fresh.db.delete(jobs).where(eq(jobs.id, 'job-everest-react'))

      const orphans = await fresh.db
        .select()
        .from(savedJobs)
        .where(eq(savedJobs.jobId, 'job-everest-react'))
      expect(orphans).toHaveLength(0)
    } finally {
      fresh.close()
      handle.cleanup()
    }
  })
})
