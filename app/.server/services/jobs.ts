import { and, eq, sql, type SQL } from 'drizzle-orm'

import type { JobFacetCounts } from '../../domain/filter'
import { JOB_LEVELS, JOB_TYPES, WORK_MODES, type PublicJob } from '../../domain/job'
import { normaliseJobQuery, type JobQuery } from '../../domain/query'
import { rankJobs } from '../../domain/search'
import type { Database } from '../db/client'
import { companies, jobs, savedJobs } from '../db/schema'
import { jobScope, orderExpression, type FacetDimension } from './job-query'
import { mapJob, mapSearchRow } from './mappers'

export interface ListJobsInput {
  readonly query?: Partial<JobQuery>
  readonly viewerId?: string
  readonly page?: number
  readonly pageSize?: number
  readonly now?: Date
}

export interface JobListResult {
  readonly jobs: readonly PublicJob[]
  readonly facets: JobFacetCounts
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly totalPages: number
}

export interface PublicCompanyProfile {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly description: string
  readonly websiteUrl: string | null
  readonly logoUrl: string | null
  readonly location: string
  readonly verified: boolean
}

export interface CompanyJobsResult {
  readonly company: PublicCompanyProfile
  readonly jobs: readonly PublicJob[]
}

export interface JobsService {
  list(input?: ListJobsInput): Promise<JobListResult>
  getBySlug(slug: string, viewerId?: string, now?: Date): Promise<PublicJob | null>
  getCompany(companyId: string, viewerId?: string, now?: Date): Promise<CompanyJobsResult | null>
}

const FACET_DIMENSIONS: readonly { readonly dim: FacetDimension; readonly column: SQL }[] = [
  { dim: 'type', column: sql`j.type` },
  { dim: 'level', column: sql`j.level` },
  { dim: 'workMode', column: sql`j.work_mode` },
]

async function facetsFor(
  db: Database,
  query: JobQuery,
  at: number,
  viewerId: string | undefined,
): Promise<JobFacetCounts> {
  // One round trip for all three dimensions. Against a network-attached
  // database the round trip costs more than the counting does. None of these
  // branches select c.*, so jobScope is asked to skip the companies join.
  const unioned = sql.join(
    FACET_DIMENSIONS.map(
      ({ dim, column }) => sql`
        SELECT ${dim} AS dim, ${column} AS value, COUNT(*) AS n
        ${jobScope(query, at, viewerId, dim, false)}
        GROUP BY ${column}
      `,
    ),
    sql` UNION ALL `,
  )

  const [rows, savedRows] = await Promise.all([
    db.all<{ dim: string; value: string; n: number }>(unioned),
    viewerId === undefined
      ? Promise.resolve([{ total: 0 }])
      : db.all<{ total: number }>(
          sql`SELECT COUNT(*) AS total ${jobScope({ ...query, savedOnly: true }, at, viewerId, null, false)}`,
        ),
  ])

  const bucket = <T extends string>(dim: string, values: readonly T[]): Record<T, number> =>
    Object.fromEntries(
      values.map((value) => [
        value,
        rows.find((row) => row.dim === dim && row.value === value)?.n ?? 0,
      ]),
    ) as Record<T, number>

  return {
    type: bucket('type', JOB_TYPES),
    level: bucket('level', JOB_LEVELS),
    workMode: bucket('workMode', WORK_MODES),
    saved: savedRows[0]?.total ?? 0,
  }
}

export function createJobsService(db: Database): JobsService {
  async function savedIdsFor(viewerId?: string): Promise<ReadonlySet<string>> {
    if (viewerId === undefined) return new Set()
    const rows = await db
      .select({ jobId: savedJobs.jobId })
      .from(savedJobs)
      .where(eq(savedJobs.userId, viewerId))
    return new Set(rows.map(({ jobId }) => jobId))
  }

  return {
    async list(input = {}) {
      const now = input.now ?? new Date()
      const at = now.getTime()
      const query = normaliseJobQuery(input.query ?? {})
      const page = Math.max(1, Math.floor(input.page ?? 1))
      const pageSize = Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))
      const scope = jobScope(query, at, input.viewerId, null)
      const countScope = jobScope(query, at, input.viewerId, null, false)

      const [totals, rows, facets] = await Promise.all([
        db.all<{ total: number }>(sql`SELECT COUNT(*) AS total ${countScope}`),
        db.all<Record<string, unknown>>(sql`
          SELECT j.*, c.id AS c_id, c.name AS c_name, c.logo_url AS c_logo_url,
                 c.verified AS c_verified,
                 CASE WHEN ${input.viewerId === undefined
                   ? sql`0`
                   : sql`EXISTS (SELECT 1 FROM saved_jobs sv
                                 WHERE sv.job_id = j.id AND sv.user_id = ${input.viewerId})`}
                   THEN 1 ELSE 0 END AS is_saved
          ${scope}
          ORDER BY ${orderExpression(query, at)}
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
        `),
        facetsFor(db, query, at, input.viewerId),
      ])

      const total = totals[0]?.total ?? 0

      return {
        jobs: rows.map((row) => ({ ...mapSearchRow(row), saved: row.is_saved === 1 })),
        facets,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      }
    },

    async getBySlug(slug, viewerId, now = new Date()) {
      const rows = await db
        .select({ job: jobs, company: companies })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .where(and(eq(jobs.slug, slug), eq(jobs.status, 'published')))
        .limit(1)
      const row = rows[0]
      if (row === undefined || (row.job.expiresAt !== null && row.job.expiresAt <= now.getTime())) {
        return null
      }
      const savedIds = await savedIdsFor(viewerId)
      return { ...mapJob(row.job, row.company), saved: savedIds.has(row.job.id) }
    },

    async getCompany(companyId, viewerId, now = new Date()) {
      const companyRows = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1)
      const company = companyRows[0]
      if (company === undefined) return null

      const [jobRows, savedIds] = await Promise.all([
        db
          .select({ job: jobs, company: companies })
          .from(jobs)
          .innerJoin(companies, eq(companies.id, jobs.companyId))
          .where(and(eq(jobs.companyId, companyId), eq(jobs.status, 'published'))),
        savedIdsFor(viewerId),
      ])
      const catalogue = jobRows
        .filter(({ job }) => job.expiresAt === null || job.expiresAt > now.getTime())
        .map(({ job, company: employer }) => mapJob(job, employer))
      const ranked = rankJobs(catalogue, normaliseJobQuery({}), now)

      return {
        company: {
          id: company.id,
          slug: company.slug,
          name: company.name,
          description: company.description,
          websiteUrl: company.websiteUrl,
          logoUrl: company.logoUrl,
          location: company.location,
          verified: company.verified,
        },
        jobs: ranked.map(({ job }) => ({ ...job, saved: savedIds.has(job.id) })),
      }
    },
  }
}
