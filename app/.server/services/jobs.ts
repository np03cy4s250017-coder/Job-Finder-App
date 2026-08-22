import { and, eq } from 'drizzle-orm'

import { applyJobFilters, jobFacetCounts, type JobFacetCounts } from '../../domain/filter'
import type { PublicJob } from '../../domain/job'
import { normaliseJobQuery, type JobQuery } from '../../domain/query'
import { rankJobs } from '../../domain/search'
import type { Database } from '../db/client'
import { companies, jobs, savedJobs } from '../db/schema'
import { mapJob } from './mappers'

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
      const query = normaliseJobQuery(input.query ?? {})
      const page = Math.max(1, Math.floor(input.page ?? 1))
      const pageSize = Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))
      const [catalogue, savedIds] = await Promise.all([
        activeJobs(now),
        savedIdsFor(input.viewerId),
      ])
      const filtered = applyJobFilters(catalogue, query, savedIds)
      const ranked = rankJobs(filtered, query, now)
      const total = ranked.length
      const start = (page - 1) * pageSize
      const resultJobs = ranked.slice(start, start + pageSize).map(({ job }) => ({
        ...job,
        saved: savedIds.has(job.id),
      }))

      return {
        jobs: resultJobs,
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
