import { randomUUID } from 'node:crypto'

import { and, count, desc, eq, notInArray } from 'drizzle-orm'
import { z } from 'zod'

import { assertApplicationTransition, type ApplicationStatus } from '../../domain/application'
import type { Job } from '../../domain/job'
import { parsePublicResumeUrl } from '../../domain/resume'
import type { Database } from '../db/client'
import {
  applicationEvents,
  applications,
  companies,
  jobs,
  type ApplicationRow,
} from '../db/schema'
import { requireCandidate } from './access'
import { ServiceError } from './errors'
import { mapApplication, mapJob, type ApplicationRecord } from './mappers'

export const applicationInputSchema = z.object({
  jobId: z.string().min(1),
  coverLetter: z.string().trim().min(20).max(5_000),
  resumeUrl: z
    .string()
    .max(2_000)
    .nullable()
    .optional()
    .refine((value) => parsePublicResumeUrl(value).error === undefined, 'Use a public HTTPS resume URL.'),
})

export interface CandidateApplication extends ApplicationRecord {
  readonly job: Job
}

export interface ApplicationEventRecord {
  readonly id: string
  readonly fromStatus: ApplicationStatus | null
  readonly status: ApplicationStatus
  readonly note: string | null
  readonly occurredAt: string
}

export interface CandidateApplicationDetail extends CandidateApplication {
  readonly events: readonly ApplicationEventRecord[]
}

export interface CandidateApplicationService {
  apply(
    candidateId: string,
    input: z.input<typeof applicationInputSchema>,
    now?: Date,
  ): Promise<CandidateApplication>
  list(candidateId: string): Promise<readonly CandidateApplication[]>
  get(candidateId: string, applicationId: string): Promise<CandidateApplicationDetail>
  withdraw(candidateId: string, applicationId: string, now?: Date): Promise<ApplicationRecord>
  countActiveFor(candidateId: string): Promise<number>
}

const CLOSED_STATUSES = ['hired', 'rejected', 'withdrawn'] as const

export function createCandidateApplicationService(db: Database): CandidateApplicationService {
  async function hydrate(row: ApplicationRow): Promise<CandidateApplication> {
    const matches = await db
      .select({ job: jobs, company: companies })
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .where(eq(jobs.id, row.jobId))
      .limit(1)
    const match = matches[0]
    if (match === undefined) throw new ServiceError('not_found', 'The application job no longer exists.')
    return { ...mapApplication(row), job: mapJob(match.job, match.company) }
  }

  return {
    async apply(candidateId, input, now = new Date()) {
      await requireCandidate(db, candidateId)
      const parsed = applicationInputSchema.parse(input)
      const resumeUrl = parsePublicResumeUrl(parsed.resumeUrl).value
      const jobRows = await db.select().from(jobs).where(eq(jobs.id, parsed.jobId)).limit(1)
      const job = jobRows[0]
      if (
        job === undefined ||
        job.status !== 'published' ||
        (job.expiresAt !== null && job.expiresAt <= now.getTime())
      ) {
        throw new ServiceError('not_found', 'This job is no longer accepting applications.')
      }

      const duplicate = await db
        .select({ id: applications.id })
        .from(applications)
        .where(and(eq(applications.candidateId, candidateId), eq(applications.jobId, job.id)))
        .limit(1)
      if (duplicate.length > 0) {
        throw new ServiceError('conflict', 'You have already applied to this job.')
      }

      const timestamp = now.getTime()
      const application: ApplicationRow = {
        id: randomUUID(),
        candidateId,
        jobId: job.id,
        status: 'submitted',
        coverLetter: parsed.coverLetter,
        resumeUrl,
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }

      try {
        await db.transaction(async (tx) => {
          await tx.insert(applications).values(application)
          await tx.insert(applicationEvents).values({
            id: randomUUID(),
            applicationId: application.id,
            actorId: candidateId,
            fromStatus: null,
            toStatus: 'submitted',
            note: null,
            createdAt: timestamp,
          })
        })
      } catch (error) {
        const raced = await db
          .select({ id: applications.id })
          .from(applications)
          .where(and(eq(applications.candidateId, candidateId), eq(applications.jobId, job.id)))
          .limit(1)
        if (raced.length > 0) {
          throw new ServiceError('conflict', 'You have already applied to this job.', { cause: error })
        }
        throw error
      }

      return hydrate(application)
    },

    async list(candidateId) {
      await requireCandidate(db, candidateId)
      const rows = await db
        .select({ application: applications, job: jobs, company: companies })
        .from(applications)
        .innerJoin(jobs, eq(jobs.id, applications.jobId))
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .where(eq(applications.candidateId, candidateId))
        .orderBy(desc(applications.updatedAt))
      return rows.map(({ application, job, company }) => ({
        ...mapApplication(application),
        job: mapJob(job, company),
      }))
    },

    async get(candidateId, applicationId) {
      await requireCandidate(db, candidateId)
      const rows = await db
        .select()
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.candidateId, candidateId)))
        .limit(1)
      const application = rows[0]
      if (application === undefined) throw new ServiceError('not_found', 'Application was not found.')

      const [hydrated, events] = await Promise.all([
        hydrate(application),
        db
          .select()
          .from(applicationEvents)
          .where(eq(applicationEvents.applicationId, applicationId))
          .orderBy(desc(applicationEvents.createdAt)),
      ])
      return {
        ...hydrated,
        events: events.map((event) => ({
          id: event.id,
          fromStatus: event.fromStatus,
          status: event.toStatus,
          note: event.note,
          occurredAt: new Date(event.createdAt).toISOString(),
        })),
      }
    },

    async withdraw(candidateId, applicationId, now = new Date()) {
      await requireCandidate(db, candidateId)
      const rows = await db
        .select()
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.candidateId, candidateId)))
        .limit(1)
      const current = rows[0]
      if (current === undefined) throw new ServiceError('not_found', 'Application was not found.')
      assertApplicationTransition(current.status, 'withdrawn', 'candidate')

      const timestamp = now.getTime()
      const next: ApplicationRow = {
        ...current,
        status: 'withdrawn',
        updatedAt: timestamp,
        version: current.version + 1,
      }
      await db.transaction(async (tx) => {
        const updated = await tx
          .update(applications)
          .set({ status: next.status, updatedAt: timestamp, version: next.version })
          .where(and(eq(applications.id, current.id), eq(applications.version, current.version)))
        if (updated.rowsAffected !== 1) {
          throw new ServiceError('conflict', 'The application changed. Reload and try again.')
        }
        await tx.insert(applicationEvents).values({
          id: randomUUID(),
          applicationId: current.id,
          actorId: candidateId,
          fromStatus: current.status,
          toStatus: 'withdrawn',
          note: null,
          createdAt: timestamp,
        })
      })
      return mapApplication(next)
    },

    // No requireCandidate here: this is a read-only count scoped to the
    // caller's own id by the WHERE clause below, and the root loader already
    // knows the viewer's role. Adding a role round trip to every page view
    // would undo the point of counting instead of listing.
    async countActiveFor(candidateId) {
      const rows = await db
        .select({ total: count() })
        .from(applications)
        .where(
          and(
            eq(applications.candidateId, candidateId),
            notInArray(applications.status, [...CLOSED_STATUSES]),
          ),
        )
      return rows[0]?.total ?? 0
    },
  }
}
