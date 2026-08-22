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
 */
export function jobScope(
  query: JobQuery,
  now: number,
  viewerId: string | undefined,
  release: FacetDimension | null,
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

  // Every job has exactly one company (jobs.company_id is NOT NULL and
  // ON DELETE RESTRICT), so this join never changes which jobs match or how
  // many rows come back -- it just makes company columns (c.*) available to
  // callers that need them, such as the results query in jobs.ts.
  const from =
    match === null
      ? sql`FROM jobs j JOIN companies c ON c.id = j.company_id`
      : sql`FROM jobs_fts JOIN jobs j ON j.id = jobs_fts.job_id JOIN companies c ON c.id = j.company_id`

  return sql`${from} WHERE ${sql.join(conditions, sql` AND `)}`
}

/**
 * Relevance = BM25 over the weighted columns, lifted positive, scaled by the
 * same recency curve the JavaScript ranker used: 1 + 0.3 * max(0, 1 - days/60).
 *
 * Column order must match the CREATE VIRTUAL TABLE in migration 0002:
 * job_id (unindexed, weight 0), title, tags, company, location, summary, description.
 */
export function relevanceExpression(query: JobQuery, now: number): SQL {
  if (toFtsMatchExpression(query.q) === null) return sql`0.0`
  return sql`
    (-bm25(jobs_fts, 0.0, 10.0, 5.0, 3.0, 2.0, 1.5, 1.0))
    * (1.0 + 0.3 * max(0.0, 1.0 - ((${now} - COALESCE(j.posted_at, j.created_at)) / 86400000.0) / 60.0))
  `
}

export function orderExpression(query: JobQuery, now: number): SQL {
  const posted = sql`COALESCE(j.posted_at, j.created_at) DESC, j.id ASC`
  if (query.sort === 'newest') return posted
  if (query.sort === 'salary') {
    return sql`COALESCE(j.salary_max_npr, j.salary_min_npr, -1) DESC, ${posted}`
  }
  return sql`${relevanceExpression(query, now)} DESC, ${posted}`
}
