import { jobSchema, type Job } from '../../domain/job'
import type { ApplicationStatus } from '../../domain/application'
import type { ApplicationRow, JobRow } from '../db/schema'

interface CompanyProjection {
  readonly id: string
  readonly name: string
  readonly logoUrl: string | null
  readonly verified: boolean
}

function isoDate(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

export function mapJob(row: JobRow, company: CompanyProjection): Job {
  return jobSchema.parse({
    id: row.id,
    slug: row.slug,
    companyId: company.id,
    company: company.name,
    companyLogoUrl: company.logoUrl,
    companyVerified: company.verified,
    title: row.title,
    location: row.location,
    workMode: row.workMode,
    type: row.type,
    level: row.level,
    salaryMinNpr: row.salaryMinNpr,
    salaryMaxNpr: row.salaryMaxNpr,
    currency: row.currency,
    postedDate: isoDate(row.postedAt ?? row.createdAt),
    expiresDate: row.expiresAt === null ? null : isoDate(row.expiresAt),
    tags: row.tags,
    summary: row.summary,
    description: row.description,
    responsibilities: row.responsibilities,
    requirements: row.requirements,
    benefits: row.benefits,
    status: row.status,
    featured: row.featured,
  })
}

/**
 * Raw SQL returns the database's snake_case column names, unlike a Drizzle
 * select. This adapts one search row back onto mapJob so there is exactly one
 * place that knows the Job shape.
 */
export function mapSearchRow(row: Record<string, unknown>): Job {
  return mapJob(
    {
      id: String(row.id),
      slug: String(row.slug),
      companyId: String(row.company_id),
      title: String(row.title),
      summary: String(row.summary),
      description: String(row.description),
      responsibilities: JSON.parse(String(row.responsibilities)) as readonly string[],
      requirements: JSON.parse(String(row.requirements)) as readonly string[],
      benefits: JSON.parse(String(row.benefits)) as readonly string[],
      location: String(row.location),
      workMode: row.work_mode as JobRow['workMode'],
      type: row.type as JobRow['type'],
      level: row.level as JobRow['level'],
      salaryMinNpr: row.salary_min_npr === null ? null : Number(row.salary_min_npr),
      salaryMaxNpr: row.salary_max_npr === null ? null : Number(row.salary_max_npr),
      currency: String(row.currency),
      tags: JSON.parse(String(row.tags)) as readonly string[],
      status: row.status as JobRow['status'],
      featured: row.featured === 1,
      postedAt: row.posted_at === null ? null : Number(row.posted_at),
      expiresAt: row.expires_at === null ? null : Number(row.expires_at),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      version: Number(row.version),
    },
    {
      id: String(row.c_id),
      name: String(row.c_name),
      logoUrl: row.c_logo_url === null ? null : String(row.c_logo_url),
      verified: row.c_verified === 1,
    },
  )
}

export interface ApplicationRecord {
  readonly id: string
  readonly candidateId: string
  readonly jobId: string
  readonly status: ApplicationStatus
  readonly coverLetter: string
  readonly resumeUrl: string | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly version: number
}

export function mapApplication(row: ApplicationRow): ApplicationRecord {
  return {
    id: row.id,
    candidateId: row.candidateId,
    jobId: row.jobId,
    status: row.status,
    coverLetter: row.coverLetter,
    resumeUrl: row.resumeUrl,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    version: row.version,
  }
}
