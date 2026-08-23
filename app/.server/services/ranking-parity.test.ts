import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyJobFilters, jobFacetCounts } from '../../domain/filter'
import type { Job } from '../../domain/job'
import { DEFAULT_JOB_QUERY } from '../../domain/query'
import { rankJobs, searchTerms } from '../../domain/search'
import { initializeDatabase } from '../db'
import { createTestDatabase } from '../db/testing'
import { createJobsService } from './jobs'
import { buildRankingFixture, loadRankingFixture } from './ranking-fixture'

const handle = createTestDatabase()
const now = new Date('2026-08-21T12:00:00Z')

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'never' })
  await loadRankingFixture(handle.db)
})

afterAll(() => handle.cleanup())

/**
 * Test-only re-implementation of FTS5's default MATCH semantics: a row
 * matches `"t1"* AND "t2"* ...` when every term is a prefix of *some* token
 * in *some* indexed column (title, tags, company, location, summary,
 * description) -- unqualified FTS5 MATCH does not require terms to share a
 * column, and does not require the terms to be adjacent.
 *
 * This mirrors toFtsMatchExpression's AND-of-prefixes (app/domain/search.ts),
 * a deliberate Task 9 decision, already locked in by
 * `search.test.ts`: `toFtsMatchExpression('react senior')` =>
 * `'"react"* AND "senior"*'`.
 *
 * The old additive JS oracle (rankJobs/textScore) has no such requirement: a
 * job is kept once *any single* search term scores above zero anywhere --
 * textScore takes a per-term max across fields and sums those maxes, and the
 * *sum* only has to be positive, not every term present. For a multi-word
 * query this makes the two implementations disagree not just on order but on
 * membership: a job matching only "react" out of "senior react" is kept by
 * the oracle and correctly dropped by the SQL AND match.
 *
 * That membership difference is intentional and out of scope to change here.
 * This helper exists so the differential tests below can state, independently
 * of the SQL output, which jobs an AND match *should* include -- so the
 * facet- and ranking-parity assertions for a multi-word query are still a
 * real check against a second, independently-reasoned implementation, not a
 * tautology against the SQL results they are meant to be checking.
 */
function matchesAllTermsAsPrefix(job: Job, terms: readonly string[]): boolean {
  const haystacks = [job.title, job.tags.join(' '), job.company, job.location, job.summary, job.description]
  const tokens = haystacks
    .flatMap((value) => value.toLocaleLowerCase('en').split(/[^a-z0-9]+/))
    .filter(Boolean)
  return terms.every((term) => tokens.some((token) => token.startsWith(term)))
}

/**
 * Actual SQL ranking order for the four text-search queries whose match
 * membership agrees with the oracle (single term, or -- see
 * matchesAllTermsAsPrefix above -- verified independently for "senior
 * react"), captured from `service.list()` against this fixture.
 *
 * These do NOT equal `rankJobs`'s order, and after investigating with raw
 * `bm25()` queries (see task-13-14-report.md for the worked examples), the
 * disagreement is real and not a bug:
 *
 * BM25 is a weighted SUM of every matching column's contribution (title,
 * tags, company, location, summary, description each contribute
 * independently, scaled by relevanceExpression's column weights), further
 * scaled per-document by BM25's own term-frequency/length normalisation. The
 * old textScore is a weighted MAX across the same fields for each term --
 * only the single strongest field match counts, so a second field matching
 * the same term is invisible to it.
 *
 * Concretely, for q="react": fixture-24 ("React Engineer", no tags) beats
 * fixture-25 ("Senior React Engineer", tags: ["React"]) under the oracle,
 * because title-prefix (weight 6) beats tag-exact (weight 5) once only the
 * stronger field counts. SQL ranks fixture-25 above fixture-24 instead,
 * because BM25 sums fixture-25's title match AND its tags match, while
 * fixture-24 only ever had the one column to contribute from. The same
 * mechanism (a second matching column adding to the score instead of being
 * discarded) explains every other transposition in `go` and `kathmandu`
 * below -- e.g. fixture-37 (tag "Go") outranks fixture-13 (tag "TypeScript",
 * no tag match) for q="go" despite both having an identical title match.
 *
 * A job that is relevant in two fields being ranked above one relevant in
 * only one is a reasonable definition of "more relevant" -- arguably a
 * better signal than the old scorer's, which discarded it. This is the
 * "decide which is better" case: BM25's answer is kept, and the JS-oracle
 * order is not.
 */
const BM25_ORDER: Readonly<Record<string, readonly string[]>> = {
  react: [
    'fixture-25', 'fixture-16', 'fixture-24', 'fixture-17', 'fixture-09', 'fixture-08',
    'fixture-00', 'fixture-01', 'fixture-33', 'fixture-32', 'fixture-21', 'fixture-15',
    'fixture-20', 'fixture-26', 'fixture-36', 'fixture-06', 'fixture-10', 'fixture-30',
    'fixture-11', 'fixture-05', 'fixture-35', 'fixture-31', 'fixture-18', 'fixture-39',
    'fixture-27', 'fixture-12', 'fixture-03',
  ],
  'senior react': [
    'fixture-25', 'fixture-27', 'fixture-17', 'fixture-11', 'fixture-09', 'fixture-35',
    'fixture-33', 'fixture-03', 'fixture-01',
  ],
  kathmandu: [
    'fixture-24', 'fixture-21', 'fixture-18', 'fixture-27', 'fixture-15', 'fixture-39',
    'fixture-12', 'fixture-09', 'fixture-36', 'fixture-06', 'fixture-30', 'fixture-33',
    'fixture-00', 'fixture-03',
  ],
  go: [
    'fixture-21', 'fixture-37', 'fixture-13', 'fixture-05', 'fixture-29', 'fixture-22',
    'fixture-27', 'fixture-17', 'fixture-12', 'fixture-07', 'fixture-32', 'fixture-02',
  ],
}

describe('SQL ranking parity with the JavaScript oracle', () => {
  it('orders "(empty)" the same way the oracle does', async () => {
    const query = { ...DEFAULT_JOB_QUERY, q: '' }
    const service = createJobsService(handle.db)
    const actual = await service.list({ query, pageSize: 50, now })

    const fixture = buildRankingFixture()
    const expected = rankJobs(applyJobFilters(fixture, query), query, now).map(({ job }) => job.id)

    // No search term means relevanceExpression is 0.0 for every row (see
    // job-query.ts), so this exercises only the day-floor/id tie-break --
    // exactly the class of bug (same-day, different-time-of-day postings)
    // that a midnight-aligned fixture would never have caught.
    expect(actual.jobs.map(({ id }) => id)).toEqual(expected)
  })

  for (const q of ['react', 'senior react', 'kathmandu', 'go'] as const) {
    it(`orders "${q}" the way BM25 actually ranks it (see BM25_ORDER above for why)`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      expect(actual.jobs.map(({ id }) => id)).toEqual(BM25_ORDER[q])
    })
  }

  it('matches nothing for "typescript remote" -- FTS AND semantics require every term present', async () => {
    const query = { ...DEFAULT_JOB_QUERY, q: 'typescript remote' }
    const service = createJobsService(handle.db)
    const actual = await service.list({ query, pageSize: 50, now })

    // No fixture job contains the word "remote" anywhere in an indexed
    // column (workMode: 'Remote' is a structured field, not indexed text),
    // so `"typescript"* AND "remote"*` correctly matches zero rows. The old
    // oracle would return 26 -- every job matching "typescript" alone,
    // because its OR-like additive scoring never required "remote" to be
    // present. See matchesAllTermsAsPrefix above for why this is the
    // intended, already-tested behaviour and not a bug.
    expect(actual.jobs).toEqual([])
  })
})

// Task 13 collapsed thirteen JS filter-and-rank passes into a single grouped
// SQL query (app/.server/services/jobs.ts, facetsFor). That rewrite is the
// riskier half of the search migration and, unlike ranking order, had no
// differential test at all before this file: a bug that miscounted a facet
// bucket, or used the wrong FTS match semantics for the text-search facets,
// would not have failed anything above. This asserts the SQL facet counts
// agree with jobFacetCounts (the same oracle used for ranking) over the same
// fixture, dimension by dimension.
describe('SQL facet counts parity with the JavaScript oracle', () => {
  for (const q of ['react', 'kathmandu', 'go', ''] as const) {
    it(`counts facets for "${q || '(empty)'}" the same way the oracle does`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      const fixture = buildRankingFixture()
      const expected = jobFacetCounts(fixture, query, new Set(), now)

      // Facet *counts* only depend on which jobs match, never on the order
      // they would be ranked in -- so the BM25-vs-additive-scorer order
      // disagreement documented above does not affect this assertion. It
      // holds for these three because single-term "AND of one term" and "OR
      // of one term" mean the same thing.
      expect(actual.facets).toEqual(expected)
    })
  }

  for (const q of ['senior react', 'typescript remote'] as const) {
    it(`counts facets for "${q}" the same way an AND-aware oracle does`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      // jobFacetCounts on the full fixture would disagree here for the same
      // AND-vs-OR reason the ranking test does (see matchesAllTermsAsPrefix
      // above), so it is not the right oracle for a multi-word query. Feeding
      // it only the jobs an AND match should keep turns this back into a real
      // check of facetsFor's GROUP BY / release-dimension logic, decoupled
      // from the already-documented match-membership difference.
      const fixture = buildRankingFixture()
      const terms = searchTerms(q)
      const narrowed = fixture.filter((job) => matchesAllTermsAsPrefix(job, terms))
      const expected = jobFacetCounts(narrowed, query, new Set(), now)

      expect(actual.facets).toEqual(expected)
    })
  }
})
