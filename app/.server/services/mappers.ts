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
