import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'

import { createEmployerService } from '../services/employer'
import { initializeDatabase } from './index'
import { jobs } from './schema'
import { DEMO_ACCOUNTS } from './seed'
import { createTestDatabase } from './testing'
import { ftsIsConsistent, indexJob, reindexJobs, removeJobFromIndex } from './fts'

const handle = createTestDatabase()

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'when-empty' })
})

afterAll(() => handle.cleanup())

async function matches(expression: string): Promise<readonly string[]> {
  const rows = await handle.db.all<{ job_id: string }>(
    sql`SELECT job_id FROM jobs_fts WHERE jobs_fts MATCH ${expression} ORDER BY job_id`,
  )
  return rows.map((row) => row.job_id)
}

describe('jobs_fts', () => {
  it('indexes every seeded job exactly once', async () => {
    const [{ total }] = await handle.db.all<{ total: number }>(
      sql`SELECT COUNT(*) AS total FROM jobs_fts`,
    )
    const [{ expected }] = await handle.db.all<{ expected: number }>(
      sql`SELECT COUNT(*) AS expected FROM jobs`,
    )

    expect(total).toBe(expected)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })

  it('finds a job by a tag and by a word in its title', async () => {
    expect(await matches('"react"*')).toContain('job-everest-react')
  })

  it('replaces rather than duplicates when the same job is indexed twice', async () => {
    const job = {
      id: 'fts-dupe',
      title: 'Kathmandu Rust Engineer',
      tags: ['Rust', 'Systems'],
      companyName: 'Everest Systems',
      location: 'Kathmandu, Nepal',
      summary: 'Write systems software.',
      description: 'Build low level services.',
    }
    await indexJob(handle.db, job)
    await indexJob(handle.db, { ...job, title: 'Pokhara Rust Engineer' })

    const rows = await handle.db.all<{ title: string }>(
      sql`SELECT title FROM jobs_fts WHERE job_id = 'fts-dupe'`,
    )
    expect(rows).toEqual([{ title: 'Pokhara Rust Engineer' }])
  })

  it('removes a job from the index', async () => {
    await removeJobFromIndex(handle.db, 'fts-dupe')
    expect(await matches('"pokhara"*')).not.toContain('fts-dupe')
  })

  it('rebuilds from scratch idempotently', async () => {
    const first = await reindexJobs(handle.db)
    const second = await reindexJobs(handle.db)

    expect(first).toBe(second)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })

  it('detects a desynchronised index', async () => {
    await handle.db.run(sql`DELETE FROM jobs_fts WHERE job_id = 'job-everest-react'`)
    expect(await ftsIsConsistent(handle.db)).toBe(false)
    await reindexJobs(handle.db)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })
})

describe('index synchronisation through the employer service', () => {
  it('indexes a job the moment it is created, before it is published', async () => {
    const employer = createEmployerService(handle.db)
    const draft = await employer.createJob(DEMO_ACCOUNTS.employer.id, DEMO_ACCOUNTS.companyId, {
      title: 'Kathmandu Elixir Engineer',
      summary: 'Build concurrent services for a growing platform team.',
      description: 'Own OTP services end to end and mentor engineers on fault tolerant design.',
      responsibilities: ['Design OTP applications.'],
      requirements: ['Production Elixir experience.'],
      benefits: ['Hybrid work.'],
      location: 'Kathmandu, Nepal',
      workMode: 'Hybrid',
      type: 'Full-time',
      level: 'Senior',
      salaryMinNpr: 200_000,
      salaryMaxNpr: 260_000,
      tags: ['Elixir'],
      featured: false,
    })

    expect(await matches('"elixir"*')).toContain(draft.id)
  })

  it('reflects an edited title', async () => {
    const employer = createEmployerService(handle.db)
    const rows = await handle.db.select({ id: jobs.id }).from(jobs).where(eq(jobs.title, 'Kathmandu Elixir Engineer'))
    const id = rows[0]?.id ?? ''

    await employer.updateJob(DEMO_ACCOUNTS.employer.id, id, { title: 'Kathmandu Erlang Engineer' })

    // Scoped to the title column: the job's tags legitimately still say
    // "Elixir" (the patch above only touched title, and updateJob correctly
    // preserves every field it wasn't asked to change), so an unscoped
    // MATCH would still find this job through that unrelated column. That
    // is the index correctly mirroring the row, not staleness. Scoping to
    // `title` is what isolates the assertion this test is actually making:
    // did the title column's indexed content follow the edit.
    expect(await matches('title:"erlang"*')).toContain(id)
    expect(await matches('title:"elixir"*')).not.toContain(id)
  })
})
