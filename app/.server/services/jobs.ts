import { and, eq, sql } from 'drizzle-orm'

import { jobFacetCounts, type JobFacetCounts } from '../../domain/filter'
import type { PublicJob } from '../../domain/job'
import { normaliseJobQuery, type JobQuery } from '../../domain/query'
import { rankJobs } from '../../domain/search'
import type { Database } from '../db/client'
import { companies, jobs, savedJobs } from '../db/schema'
import { jobScope, orderExpression } from './job-query'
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

export function createJobsService(db: Database): JobsService {
  async function savedIdsFor(viewerId?: string): Promise<ReadonlySet<string>> {
    if (viewerId === undefined) return new Set()
    const rows = await db
      .select({ jobId: savedJobs.jobId })
      .from(savedJobs)
      .where(eq(savedJobs.userId, viewerId))
    return new Set(rows.map(({ jobId }) => jobId))
  }

  async function activeJobs(now: Date) {
    const rows = await db
      .select({ job: jobs, company: companies })
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .where(eq(jobs.status, 'published'))

    return rows
      .filter(({ job }) => job.expiresAt === null || job.expiresAt > now.getTime())
      .map(({ job, company }) => mapJob(job, company))
  }

  return {
    async list(input = {}) {
      const now = input.now ?? new Date()
      const at = now.getTime()
      const query = normaliseJobQuery(input.query ?? {})
      const page = Math.max(1, Math.floor(input.page ?? 1))
      const pageSize = Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))
      const scope = jobScope(query, at, input.viewerId, null)

      const [totals, rows] = await Promise.all([
        db.all<{ total: number }>(sql`SELECT COUNT(*) AS total ${scope}`),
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
      ])

      const total = totals[0]?.total ?? 0

      // Facets still run on the in-memory catalogue. Task 13 replaces this.
      const catalogue = await activeJobs(now)
      const savedIds = await savedIdsFor(input.viewerId)

      return {
        jobs: rows.map((row) => ({ ...mapSearchRow(row), saved: row.is_saved === 1 })),
        facets: jobFacetCounts(catalogue, query, savedIds, now),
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
