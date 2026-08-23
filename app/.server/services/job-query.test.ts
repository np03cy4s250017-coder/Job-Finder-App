import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'

import { DEFAULT_JOB_QUERY, type JobQuery } from '../../domain/query'
import { DEMO_ACCOUNTS, initializeDatabase } from '../db'
import { indexJob } from '../db/fts'
import { jobs } from '../db/schema'
import { createTestDatabase } from '../db/testing'
import { jobScope, orderExpression, relevanceExpression } from './job-query'

/**
 * These tests exist because the seed catalogue can't see the bug class they
 * cover: every seeded job is posted at an exact UTC midnight AND on a
 * distinct day (see app/.server/db/seed.ts), so day-truncation and same-day
 * tie-breaks are invisible against it. Real postings (employer.ts's
 * `postedAt: timestamp` from `now.getTime()`) have a genuine time of day.
 * Every fixture below uses an explicit, non-midnight timestamp on purpose.
 */

const handle = createTestDatabase()
const DAY_MS = 86_400_000
const COMPANY_NAME = 'Everest Systems'

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'when-empty' })
})

afterAll(() => handle.cleanup())

interface SyntheticJob {
  readonly id: string
  readonly postedAt: number
  readonly title?: string
  readonly tags?: readonly string[]
}

async function insertSyntheticJob(job: SyntheticJob): Promise<void> {
  const title = job.title ?? `Kathmandu ${job.id} Engineer`
  const tags = job.tags ?? [job.id]
  const summary = `Synthetic fixture for ${job.id}, not part of the seed catalogue.`
  const description = `${summary} Built to exercise date-granularity ranking parity with the JavaScript oracle.`
  const location = 'Kathmandu, Nepal'

  await handle.db.insert(jobs).values({
    id: job.id,
    slug: job.id,
    companyId: DEMO_ACCOUNTS.companyId,
    title,
    summary,
    description,
    responsibilities: ['Exercise the ranking parity fixture.'],
    requirements: ['None -- test fixture only.'],
    benefits: ['None -- test fixture only.'],
    location,
    workMode: 'Remote',
    type: 'Full-time',
    level: 'Mid',
    salaryMinNpr: null,
    salaryMaxNpr: null,
    currency: 'NPR',
    tags,
    status: 'published',
    featured: false,
    postedAt: job.postedAt,
    expiresAt: null,
    createdAt: job.postedAt,
    updatedAt: job.postedAt,
    version: 1,
  })

  await indexJob(handle.db, {
    id: job.id,
    title,
    tags,
    companyName: COMPANY_NAME,
    location,
    summary,
    description,
  })
}

async function scopedIds(query: JobQuery, now: number, ids: readonly string[]): Promise<readonly string[]> {
  const scope = jobScope(query, now, undefined, null)
  const idList = sql.join(ids.map((id) => sql`${id}`), sql`, `)
  const rows = await handle.db.all<{ id: string }>(sql`
    SELECT j.id ${scope} AND j.id IN (${idList}) ORDER BY ${orderExpression(query, now)}
  `)
  return rows.map((row) => row.id)
}

async function relevanceScores(
  query: JobQuery,
  now: number,
  ids: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const scope = jobScope(query, now, undefined, null)
  const idList = sql.join(ids.map((id) => sql`${id}`), sql`, `)
  const rows = await handle.db.all<{ id: string; score: number }>(sql`
    SELECT j.id, ${relevanceExpression(query, now)} AS score
    ${scope} AND j.id IN (${idList})
  `)
  return new Map(rows.map((row) => [row.id, row.score]))
}

/**
 * A hand reimplementation of `recencyBoost` in app/domain/search.ts (it is
 * not exported, so it can't be imported directly). This is the oracle these
 * tests hold the SQL to -- if `recencyBoost` ever changes, this should
 * change with it.
 */
function oracleRecencyBoost(postedAtMs: number, nowMs: number): number {
  const postedDate = new Date(postedAtMs).toISOString().slice(0, 10)
  const dayStart = Date.parse(`${postedDate}T00:00:00Z`)
  const daysSincePosted = Math.max(0, (nowMs - dayStart) / DAY_MS)
  return 1 + 0.3 * Math.max(0, 1 - daysSincePosted / 60)
}

describe('day-granularity parity with the JavaScript ranking oracle', () => {
  const now = Date.parse('2026-09-20T12:00:00Z')

  it('breaks a same-day newest-sort tie by id, not by time of day', async () => {
    const dayStart = Date.parse('2026-09-10T00:00:00Z')
    await insertSyntheticJob({ id: 'job-parity-tie-zzz-late', postedAt: dayStart + 20 * 60 * 60 * 1000 })
    await insertSyntheticJob({ id: 'job-parity-tie-aaa-early', postedAt: dayStart + 2 * 60 * 60 * 1000 })

    const query: JobQuery = { ...DEFAULT_JOB_QUERY, sort: 'newest' }
    const ids = await scopedIds(query, now, ['job-parity-tie-zzz-late', 'job-parity-tie-aaa-early'])

    // Both posted the same UTC day: the oracle (`rankJobs` in
    // app/domain/search.ts) ties on `postedDate`, a day-granularity string,
    // and falls through to `id`. Millisecond ordering would rank the later
    // time-of-day (zzz-late, 20:00) first instead, regardless of id.
    expect(ids).toEqual(['job-parity-tie-aaa-early', 'job-parity-tie-zzz-late'])
  })

  it('gives a mid-afternoon posting the same day-level relevance boost the oracle would', async () => {
    const term = 'parityafternoon'
    await insertSyntheticJob({
      id: 'job-parity-afternoon',
      postedAt: Date.parse('2026-09-10T14:30:00Z'),
      title: `Kathmandu ${term} Engineer`,
      tags: [term],
    })
    await insertSyntheticJob({
      id: 'job-parity-midnight',
      postedAt: Date.parse('2026-09-05T00:00:00Z'),
      title: `Kathmandu ${term} Engineer`,
      tags: [term],
    })

    const query: JobQuery = { ...DEFAULT_JOB_QUERY, q: term }
    const scores = await relevanceScores(query, now, ['job-parity-afternoon', 'job-parity-midnight'])
    const afternoon = scores.get('job-parity-afternoon')
    const midnight = scores.get('job-parity-midnight')
    expect(afternoon).toBeDefined()
    expect(midnight).toBeDefined()

    // The two rows are indexed with byte-identical FTS content, so their raw
    // bm25 scores are equal and cancel out of the ratio -- what's left is
    // purely the recency multiplier, which must match the oracle's
    // day-truncated `recencyBoost`, not a millisecond-precision version of it.
    const actualRatio = (afternoon as number) / (midnight as number)
    const expectedRatio =
      oracleRecencyBoost(Date.parse('2026-09-10T14:30:00Z'), now) /
      oracleRecencyBoost(Date.parse('2026-09-05T00:00:00Z'), now)
    expect(actualRatio).toBeCloseTo(expectedRatio, 3)
  })

  it('caps a future-dated posting at the same 1.3x boost as a fully decayed one gets at 1.0x, not higher', async () => {
    const term = 'parityfuture'
    await insertSyntheticJob({
      id: 'job-parity-future',
      postedAt: now + 5 * DAY_MS,
      title: `Kathmandu ${term} Engineer`,
      tags: [term],
    })
    await insertSyntheticJob({
      id: 'job-parity-decayed',
      postedAt: now - 90 * DAY_MS,
      title: `Kathmandu ${term} Engineer`,
      tags: [term],
    })

    const query: JobQuery = { ...DEFAULT_JOB_QUERY, q: term }
    const scores = await relevanceScores(query, now, ['job-parity-future', 'job-parity-decayed'])
    const future = scores.get('job-parity-future')
    const decayed = scores.get('job-parity-decayed')
    expect(future).toBeDefined()
    expect(decayed).toBeDefined()

    // job-parity-decayed is 90 days old, past the 60-day boost window, so its
    // multiplier is exactly 1.0x under both the buggy and fixed SQL -- a
    // stable denominator, unaffected by this bug. Dividing it out leaves the
    // future job's raw multiplier: the oracle clamps `daysSincePosted` at 0
    // for any future date (`Math.max(0, ...)` in recencyBoost), so it must be
    // exactly 1.3x, never higher, no matter how far in the future it's dated.
    const actualRatio = (future as number) / (decayed as number)
    expect(actualRatio).toBeCloseTo(1.3, 3)
  })
})
