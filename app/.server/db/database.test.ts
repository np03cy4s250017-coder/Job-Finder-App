import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { verifyPassword } from '../auth/password'
import { initializeDatabase } from './index'
import { companyMembers, jobs, users } from './schema'
import { DEMO_ACCOUNTS } from './seed'
import { createTestDatabase } from './testing'

const handle = createTestDatabase()

afterAll(() => handle.cleanup())

describe('database initialization', () => {
  it('applies migrations and seeds an empty database exactly once', async () => {
    const first = await initializeDatabase(handle, { seed: 'when-empty' })
    const second = await initializeDatabase(handle, { seed: 'when-empty' })

    expect(first.migrations).toEqual(['0001_initial'])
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
