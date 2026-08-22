import { and, desc, eq } from 'drizzle-orm'

import type { PublicJob } from '../../domain/job'
import type { Database } from '../db/client'
import { companies, jobs, savedJobs } from '../db/schema'
import { requireCandidate } from './access'
import { ServiceError } from './errors'
import { mapJob } from './mappers'

export interface SavedJobsService {
  list(candidateId: string): Promise<readonly PublicJob[]>
  save(candidateId: string, jobId: string, now?: Date): Promise<void>
  remove(candidateId: string, jobId: string): Promise<void>
  isSaved(candidateId: string, jobId: string): Promise<boolean>
}

export function createSavedJobsService(db: Database): SavedJobsService {
  return {
    async list(candidateId) {
      await requireCandidate(db, candidateId)
      const rows = await db
        .select({ job: jobs, company: companies })
        .from(savedJobs)
        .innerJoin(jobs, eq(jobs.id, savedJobs.jobId))
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .where(eq(savedJobs.userId, candidateId))
        .orderBy(desc(savedJobs.savedAt))
      return rows.map(({ job, company }) => ({ ...mapJob(job, company), saved: true }))
    },

    async save(candidateId, jobId, now = new Date()) {
      await requireCandidate(db, candidateId)
      const available = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.id, jobId), eq(jobs.status, 'published')))
        .limit(1)
      if (available.length === 0) throw new ServiceError('not_found', 'Job was not found.')
      await db
        .insert(savedJobs)
        .values({ userId: candidateId, jobId, savedAt: now.getTime() })
        .onConflictDoNothing()
    },

    async remove(candidateId, jobId) {
      await requireCandidate(db, candidateId)
      await db
        .delete(savedJobs)
        .where(and(eq(savedJobs.userId, candidateId), eq(savedJobs.jobId, jobId)))
    },

    async isSaved(candidateId, jobId) {
      const rows = await db
        .select({ jobId: savedJobs.jobId })
        .from(savedJobs)
        .where(and(eq(savedJobs.userId, candidateId), eq(savedJobs.jobId, jobId)))
        .limit(1)
      return rows.length > 0
    },
  }
}
