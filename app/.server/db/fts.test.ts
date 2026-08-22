import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'

import { initializeDatabase } from './index'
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
