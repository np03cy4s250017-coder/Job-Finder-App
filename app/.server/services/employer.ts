import { randomUUID } from 'node:crypto'

import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'

import {
  assertApplicationTransition,
  applicationStatusSchema,
  type ApplicationStatus,
} from '../../domain/application'
import {
  JOB_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  type Job,
} from '../../domain/job'
import type { Database } from '../db/client'
import { indexJob } from '../db/fts'
import {
  applicationEvents,
  applications,
  companies,
  companyMembers,
  jobs,
  users,
  type ApplicationRow,
} from '../db/schema'
import { requireCompanyMember } from './access'
import { ServiceError } from './errors'
import { mapApplication, mapJob, type ApplicationRecord } from './mappers'

const jobFieldsBaseSchema = z.object({
    title: z.string().trim().min(3).max(160),
    summary: z.string().trim().min(20).max(320),
    description: z.string().trim().min(50).max(20_000),
    responsibilities: z.array(z.string().trim().min(3).max(500)).max(20),
    requirements: z.array(z.string().trim().min(3).max(500)).max(20),
    benefits: z.array(z.string().trim().min(3).max(500)).max(20),
    location: z.string().trim().min(2).max(160),
    workMode: z.enum(WORK_MODES),
    type: z.enum(JOB_TYPES),
    level: z.enum(JOB_LEVELS),
    salaryMinNpr: z.number().int().nonnegative().nullable(),
    salaryMaxNpr: z.number().int().nonnegative().nullable(),
    tags: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
    featured: z.boolean().default(false),
  })

const jobFieldsSchema = jobFieldsBaseSchema.refine(
    (job) =>
      job.salaryMinNpr === null ||
      job.salaryMaxNpr === null ||
      job.salaryMinNpr <= job.salaryMaxNpr,
    { path: ['salaryMaxNpr'], message: 'Maximum salary must be at least the minimum salary.' },
  )

export const createEmployerJobSchema = jobFieldsSchema
export const updateEmployerJobSchema = jobFieldsBaseSchema.partial()

export interface EmployerApplicant extends ApplicationRecord {
  readonly candidate: {
    readonly id: string
    readonly name: string
    readonly email: string
  }
}

export interface EmployerCompany {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly description: string
  readonly logoUrl: string | null
  readonly location: string
  readonly verified: boolean
  readonly role: 'owner' | 'recruiter'
}

export interface EmployerApplicantSummary extends EmployerApplicant {
  readonly job: {
    readonly id: string
    readonly slug: string
    readonly title: string
    readonly companyId: string
  }
}

export interface EmployerService {
  listCompanies(actorId: string): Promise<readonly EmployerCompany[]>
  listJobs(actorId: string, companyId: string): Promise<readonly Job[]>
  createJob(
    actorId: string,
    companyId: string,
    input: z.input<typeof createEmployerJobSchema>,
    now?: Date,
  ): Promise<Job>
  updateJob(
    actorId: string,
    jobId: string,
    input: z.input<typeof updateEmployerJobSchema>,
    now?: Date,
  ): Promise<Job>
  publishJob(actorId: string, jobId: string, now?: Date): Promise<Job>
  closeJob(actorId: string, jobId: string, now?: Date): Promise<Job>
  listApplicants(actorId: string, jobId: string): Promise<readonly EmployerApplicant[]>
  listApplicantsAcrossOwnedJobs(actorId: string): Promise<readonly EmployerApplicantSummary[]>
  transitionApplication(
    actorId: string,
    applicationId: string,
    status: ApplicationStatus,
    note?: string,
    now?: Date,
  ): Promise<ApplicationRecord>
}

function slugify(value: string): string {
  const base = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120)
  return `${base || 'job'}-${randomUUID().slice(0, 8)}`
}

export function createEmployerService(db: Database): EmployerService {
  async function ownedJob(actorId: string, jobId: string) {
    const rows = await db
      .select({ job: jobs, company: companies })
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .where(eq(jobs.id, jobId))
      .limit(1)
    const row = rows[0]
    if (row === undefined) throw new ServiceError('not_found', 'Job was not found.')
    await requireCompanyMember(db, actorId, row.job.companyId)
    return row
  }

  async function updateStatus(
    actorId: string,
    jobId: string,
    target: 'published' | 'closed',
    now: Date,
  ): Promise<Job> {
    const current = await ownedJob(actorId, jobId)
    if (target === 'published' && current.job.status !== 'draft') {
      throw new ServiceError('invalid_state', 'Only draft jobs can be published.')
    }
    if (target === 'closed' && current.job.status !== 'published') {
      throw new ServiceError('invalid_state', 'Only published jobs can be closed.')
    }
    // No index write here: this only changes status, postedAt, expiresAt and
    // version, none of which are indexed columns.
    const timestamp = now.getTime()
    const nextVersion = current.job.version + 1
    const updated = await db
      .update(jobs)
      .set({
        status: target,
        postedAt: target === 'published' ? timestamp : current.job.postedAt,
        expiresAt: target === 'published' ? timestamp + 45 * 24 * 60 * 60 * 1_000 : current.job.expiresAt,
        updatedAt: timestamp,
        version: nextVersion,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.version, current.job.version)))
    if (updated.rowsAffected !== 1) {
      throw new ServiceError('conflict', 'The job changed. Reload and try again.')
    }
    return mapJob(
      {
        ...current.job,
        status: target,
        postedAt: target === 'published' ? timestamp : current.job.postedAt,
        expiresAt: target === 'published' ? timestamp + 45 * 24 * 60 * 60 * 1_000 : current.job.expiresAt,
        updatedAt: timestamp,
        version: nextVersion,
      },
      current.company,
    )
  }

  return {
    async listCompanies(actorId) {
      const rows = await db
        .select({ company: companies, role: companyMembers.role })
        .from(companyMembers)
        .innerJoin(companies, eq(companies.id, companyMembers.companyId))
        .where(eq(companyMembers.userId, actorId))
        .orderBy(companies.name)
      return rows.map(({ company, role }) => ({
        id: company.id,
        slug: company.slug,
        name: company.name,
        description: company.description,
        logoUrl: company.logoUrl,
        location: company.location,
        verified: company.verified,
        role,
      }))
    },

    async listJobs(actorId, companyId) {
      await requireCompanyMember(db, actorId, companyId)
      const rows = await db
        .select({ job: jobs, company: companies })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .where(eq(jobs.companyId, companyId))
        .orderBy(desc(jobs.updatedAt))
      return rows.map(({ job, company }) => mapJob(job, company))
    },

    async createJob(actorId, companyId, input, now = new Date()) {
      await requireCompanyMember(db, actorId, companyId)
      const parsed = createEmployerJobSchema.parse(input)
      const companyRows = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1)
      const company = companyRows[0]
      if (company === undefined) throw new ServiceError('not_found', 'Company was not found.')
      const timestamp = now.getTime()
      const row = {
        id: randomUUID(),
        slug: slugify(`${parsed.title}-${company.name}`),
        companyId,
        ...parsed,
        currency: 'NPR',
        status: 'draft' as const,
        postedAt: null,
        expiresAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }
      await db.transaction(async (tx) => {
        await tx.insert(jobs).values(row)
        await indexJob(tx, {
          id: row.id,
          title: row.title,
          tags: row.tags,
          companyName: company.name,
          location: row.location,
          summary: row.summary,
          description: row.description,
        })
      })
      return mapJob(row, company)
    },

    async updateJob(actorId, jobId, input, now = new Date()) {
      const current = await ownedJob(actorId, jobId)
      if (current.job.status === 'closed') {
        throw new ServiceError('invalid_state', 'Closed jobs cannot be edited.')
      }
      const patch = updateEmployerJobSchema.parse(input)
      const merged = createEmployerJobSchema.parse({ ...current.job, ...patch })
      const timestamp = now.getTime()
      const version = current.job.version + 1
      await db.transaction(async (tx) => {
        const updated = await tx
          .update(jobs)
          .set({ ...merged, updatedAt: timestamp, version })
          .where(and(eq(jobs.id, jobId), eq(jobs.version, current.job.version)))
        if (updated.rowsAffected !== 1) {
          throw new ServiceError('conflict', 'The job changed. Reload and try again.')
        }
        await indexJob(tx, {
          id: jobId,
          title: merged.title,
          tags: merged.tags,
          companyName: current.company.name,
          location: merged.location,
          summary: merged.summary,
          description: merged.description,
        })
      })
      return mapJob({ ...current.job, ...merged, updatedAt: timestamp, version }, current.company)
    },

    publishJob(actorId, jobId, now = new Date()) {
      return updateStatus(actorId, jobId, 'published', now)
    },

    closeJob(actorId, jobId, now = new Date()) {
      return updateStatus(actorId, jobId, 'closed', now)
    },

    async listApplicants(actorId, jobId) {
      await ownedJob(actorId, jobId)
      const rows = await db
        .select({ application: applications, candidate: users })
        .from(applications)
        .innerJoin(users, eq(users.id, applications.candidateId))
        .where(eq(applications.jobId, jobId))
        .orderBy(desc(applications.updatedAt))
      return rows.map(({ application, candidate }) => ({
        ...mapApplication(application),
        candidate: { id: candidate.id, name: candidate.name, email: candidate.email },
      }))
    },

    async listApplicantsAcrossOwnedJobs(actorId) {
      const memberships = await db
        .select({ companyId: companyMembers.companyId })
        .from(companyMembers)
        .where(eq(companyMembers.userId, actorId))
      const companyIds = memberships.map(({ companyId }) => companyId)
      if (companyIds.length === 0) {
        throw new ServiceError('forbidden', 'You do not have access to an employer workspace.')
      }

      const rows = await db
        .select({ application: applications, candidate: users, job: jobs })
        .from(applications)
        .innerJoin(users, eq(users.id, applications.candidateId))
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(inArray(jobs.companyId, companyIds))
        .orderBy(desc(applications.updatedAt))
      return rows.map(({ application, candidate, job }) => ({
        ...mapApplication(application),
        candidate: { id: candidate.id, name: candidate.name, email: candidate.email },
        job: { id: job.id, slug: job.slug, title: job.title, companyId: job.companyId },
      }))
    },

    async transitionApplication(actorId, applicationId, status, note, now = new Date()) {
      const target = applicationStatusSchema.parse(status)
      const rows = await db
        .select({ application: applications, job: jobs })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .where(eq(applications.id, applicationId))
        .limit(1)
      const current = rows[0]
      if (current === undefined) throw new ServiceError('not_found', 'Application was not found.')
      await requireCompanyMember(db, actorId, current.job.companyId)
      assertApplicationTransition(current.application.status, target, 'employer')

      const timestamp = now.getTime()
      const next: ApplicationRow = {
        ...current.application,
        status: target,
        updatedAt: timestamp,
        version: current.application.version + 1,
      }
      await db.transaction(async (tx) => {
        const updated = await tx
          .update(applications)
          .set({ status: target, updatedAt: timestamp, version: next.version })
          .where(
            and(
              eq(applications.id, applicationId),
              eq(applications.version, current.application.version),
            ),
          )
        if (updated.rowsAffected !== 1) {
          throw new ServiceError('conflict', 'The application changed. Reload and try again.')
        }
        await tx.insert(applicationEvents).values({
          id: randomUUID(),
          applicationId,
          actorId,
          fromStatus: current.application.status,
          toStatus: target,
          note: note?.trim().slice(0, 2_000) || null,
          createdAt: timestamp,
        })
      })
      return mapApplication(next)
    },
  }
}
