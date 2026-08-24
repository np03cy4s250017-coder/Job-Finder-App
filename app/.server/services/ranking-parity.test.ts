import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyJobFilters, jobFacetCounts } from '../../domain/filter'
import { DEFAULT_JOB_QUERY } from '../../domain/query'
import { rankJobs } from '../../domain/search'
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

const QUERIES = ['react', 'senior react', 'kathmandu', 'typescript remote', 'go', ''] as const

/**
 * Actual SQL ranking order for every text-search query, captured from
 * `service.list()` against this fixture.
 *
 * `toFtsMatchExpression` (app/domain/search.ts) joins multi-word queries with
 * OR, not AND -- so, like the JS oracle, a job needs only one matching term
 * to be included. Match *membership* between SQL and the oracle agrees
 * exactly for every query here (see the facet-parity block below, which
 * needs no adjustment at all as a result). What still disagrees is *order*,
 * and after investigating with raw `bm25()` queries (worked examples in
 * task-13-14-report.md) that disagreement is real and not a bug:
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
 * discarded) explains every other transposition below -- e.g. fixture-37
 * (tag "Go") outranks fixture-13 (tag "TypeScript", no tag match) for q="go"
 * despite both having an identical title match.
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
    'fixture-25', 'fixture-27', 'fixture-19', 'fixture-17', 'fixture-11', 'fixture-09',
    'fixture-35', 'fixture-33', 'fixture-03', 'fixture-01', 'fixture-16', 'fixture-24',
    'fixture-08', 'fixture-00', 'fixture-32', 'fixture-21', 'fixture-15', 'fixture-20',
    'fixture-26', 'fixture-36', 'fixture-06', 'fixture-10', 'fixture-30', 'fixture-05',
    'fixture-31', 'fixture-18', 'fixture-39', 'fixture-12',
  ],
  kathmandu: [
    'fixture-24', 'fixture-21', 'fixture-18', 'fixture-27', 'fixture-15', 'fixture-39',
    'fixture-12', 'fixture-09', 'fixture-36', 'fixture-06', 'fixture-30', 'fixture-33',
    'fixture-00', 'fixture-03',
  ],
  'typescript remote': [
    'fixture-20', 'fixture-36', 'fixture-12', 'fixture-28', 'fixture-04', 'fixture-21',
    'fixture-18', 'fixture-23', 'fixture-26', 'fixture-16', 'fixture-13', 'fixture-06',
    'fixture-38', 'fixture-33', 'fixture-08', 'fixture-03', 'fixture-11', 'fixture-31',
    'fixture-01', 'fixture-24', 'fixture-39', 'fixture-15', 'fixture-27', 'fixture-09',
    'fixture-30', 'fixture-00',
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

  for (const q of ['react', 'senior react', 'kathmandu', 'typescript remote', 'go'] as const) {
    it(`orders "${q}" the way BM25 actually ranks it (see BM25_ORDER above for why)`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      expect(actual.jobs.map(({ id }) => id)).toEqual(BM25_ORDER[q])
    })
  }
})

// Task 13 collapsed thirteen JS filter-and-rank passes into a single grouped
// SQL query (app/.server/services/jobs.ts, facetsFor). That rewrite is the
// riskier half of the search migration and, unlike ranking order, had no
// differential test at all before this file: a bug that miscounted a facet
// bucket, or used the wrong FTS match semantics for the text-search facets,
// would not have failed anything above. This asserts the SQL facet counts
// agree with jobFacetCounts (the same oracle used for ranking) over the same
// fixture, dimension by dimension.
//
// Facet *counts* only depend on which jobs match, never on the order they
// would be ranked in, so the BM25-vs-additive-scorer order disagreement
// documented above does not affect this assertion -- and now that
// toFtsMatchExpression joins terms with OR (matching rankJobs's "any term
// scores above zero" membership rule), no query here needs a narrowed or
// adjusted oracle: all six pass against the plain, unmodified
// jobFacetCounts.
describe('SQL facet counts parity with the JavaScript oracle', () => {
  for (const q of QUERIES) {
    it(`counts facets for "${q || '(empty)'}" the same way the oracle does`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      const fixture = buildRankingFixture()
      const expected = jobFacetCounts(fixture, query, new Set(), now)

      expect(actual.facets).toEqual(expected)
    })
  }
})
