import { sql, type SQL } from 'drizzle-orm'

import type { JobQuery } from '../../domain/query'
import { toFtsMatchExpression } from '../../domain/search'

export type FacetDimension = 'type' | 'level' | 'workMode'

/**
 * The shared FROM ... WHERE ... fragment behind both the result query and the
 * facet counts.
 *
 * `release` names a dimension to leave unfiltered, which is what makes facet
 * counts honest: the count for "Contract" is the number of jobs you would see
 * if you switched the type filter to Contract while keeping every other filter.
 *
 * `companyJoin` controls whether the FROM clause joins `companies c`. Every
 * job has exactly one company (`jobs.company_id` is NOT NULL and ON DELETE
 * RESTRICT), so the join never changes which jobs match or how many rows come
 * back -- it only makes company columns (`c.*`) available. Callers that never
 * select `c.*` (the count query, the facet union) should pass `false` so they
 * are not paying for a join whose output they discard.
 */
export function jobScope(
  query: JobQuery,
  now: number,
  viewerId: string | undefined,
  release: FacetDimension | null,
  companyJoin = true,
): SQL {
  const match = toFtsMatchExpression(query.q)

  const conditions: SQL[] = [
    sql`j.status = 'published'`,
    sql`(j.expires_at IS NULL OR j.expires_at > ${now})`,
  ]

  if (match !== null) conditions.push(sql`jobs_fts MATCH ${match}`)
  if (release !== 'type' && query.type !== 'all') conditions.push(sql`j.type = ${query.type}`)
  if (release !== 'level' && query.level !== 'all') conditions.push(sql`j.level = ${query.level}`)
  if (release !== 'workMode') {
    if (query.workMode !== 'all') conditions.push(sql`j.work_mode = ${query.workMode}`)
    if (query.remoteOnly) conditions.push(sql`j.work_mode = 'Remote'`)
  }
  if (query.minSalary !== null) {
    conditions.push(sql`j.salary_min_npr IS NOT NULL AND j.salary_min_npr >= ${query.minSalary}`)
  }
  if (query.savedOnly) {
    conditions.push(
      viewerId === undefined
        ? sql`0`
        : sql`EXISTS (SELECT 1 FROM saved_jobs sv WHERE sv.job_id = j.id AND sv.user_id = ${viewerId})`,
    )
  }

  const from =
    match === null
      ? companyJoin
        ? sql`FROM jobs j JOIN companies c ON c.id = j.company_id`
        : sql`FROM jobs j`
      : companyJoin
        ? sql`FROM jobs_fts JOIN jobs j ON j.id = jobs_fts.job_id JOIN companies c ON c.id = j.company_id`
        : sql`FROM jobs_fts JOIN jobs j ON j.id = jobs_fts.job_id`

  return sql`${from} WHERE ${sql.join(conditions, sql` AND `)}`
}

/**
 * The UTC calendar day of `posted_at` (falling back to `created_at` for a
 * draft), floored to its day boundary in milliseconds.
 *
 * `Job.postedDate` in the domain model is a DATE, not a timestamp: `mapJob`
 * builds it by truncating with `isoDate()`, and both `recencyBoost` and the
 * tie-break in `rankJobs` (app/domain/search.ts) operate on that truncated
 * string, not on the raw millisecond timestamp. Every SQL expression that
 * feeds ranking or ordering must floor to the same day boundary, or a
 * same-day posting at a different time of day would rank differently here
 * than the JavaScript oracle does. Integer division by a day in milliseconds
 * floors towards zero, which is a true floor for these always-positive epoch
 * timestamps; CAST to INTEGER guards against the driver binding a parameter
 * as REAL and silently falling back to floating-point division.
 */
const postedDay = sql`((CAST(COALESCE(j.posted_at, j.created_at) AS INTEGER) / 86400000) * 86400000)`

/**
 * Relevance = BM25 over the weighted columns, lifted positive, scaled by the
 * same recency curve the JavaScript ranker used: 1 + 0.3 * max(0, 1 - days/60).
 *
 * Column order must match the CREATE VIRTUAL TABLE in migration 0002:
 * job_id (unindexed, weight 0), title, tags, company, location, summary, description.
 */
export function relevanceExpression(query: JobQuery, now: number): SQL {
  if (toFtsMatchExpression(query.q) === null) return sql`0.0`
  // The inner max(0.0, now - postedDay) mirrors recencyBoost's
  // `Math.max(0, daysSincePosted)`: without it, a future-dated post (a
  // negative day count) pushes the ratio above 1.0 and the multiplier above
  // 1.3x, uncapped. The outer max(0.0, ...) mirrors recencyBoost's second
  // clamp, keeping a post older than the 60-day window at a 1.0x floor
  // instead of going negative.
  return sql`
    (-bm25(jobs_fts, 0.0, 10.0, 5.0, 3.0, 2.0, 1.5, 1.0))
    * (1.0 + 0.3 * max(0.0, 1.0 - (max(0.0, (${now} - ${postedDay})) / 86400000.0) / 60.0))
  `
}

export function orderExpression(query: JobQuery, now: number): SQL {
  // Ties on the day, then id -- exactly `rankJobs`'s fallback comparator,
  // which compares `postedDate` (a day-granularity string) before `id`.
  // Ordering by the raw millisecond timestamp instead would rank two
  // same-day postings by time of day, which the oracle never does.
  const posted = sql`${postedDay} DESC, j.id ASC`
  if (query.sort === 'newest') return posted
  if (query.sort === 'salary') {
    return sql`COALESCE(j.salary_max_npr, j.salary_min_npr, -1) DESC, ${posted}`
  }
  return sql`${relevanceExpression(query, now)} DESC, ${posted}`
}
