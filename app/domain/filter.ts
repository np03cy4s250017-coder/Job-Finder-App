import {
  JOB_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  type Job,
  type JobLevel,
  type JobType,
  type WorkMode,
} from './job'
import type { JobQuery } from './query'
import { rankJobs } from './search'

export function applyJobFilters(
  jobs: readonly Job[],
  query: JobQuery,
  savedIds: ReadonlySet<string> = new Set(),
): readonly Job[] {
  return jobs.filter((job) => {
    if (query.type !== 'all' && job.type !== query.type) return false
    if (query.level !== 'all' && job.level !== query.level) return false
    if (query.workMode !== 'all' && job.workMode !== query.workMode) return false
    if (query.remoteOnly && job.workMode !== 'Remote') return false
    if (query.savedOnly && !savedIds.has(job.id)) return false
    if (query.minSalary !== null) {
      if (job.salaryMinNpr === null || job.salaryMinNpr < query.minSalary) return false
    }
    return true
  })
}

export interface JobFacetCounts {
  readonly type: Readonly<Record<JobType, number>>
  readonly level: Readonly<Record<JobLevel, number>>
  readonly workMode: Readonly<Record<WorkMode, number>>
  readonly remote: number
  readonly saved: number
}

export function jobFacetCounts(
  jobs: readonly Job[],
  query: JobQuery,
  savedIds: ReadonlySet<string> = new Set(),
  now: Date = new Date(),
): JobFacetCounts {
  const count = (candidate: JobQuery): number =>
    rankJobs(applyJobFilters(jobs, candidate, savedIds), candidate, now).length

  const type = Object.fromEntries(
    JOB_TYPES.map((value) => [value, count({ ...query, type: value })]),
  ) as Record<JobType, number>
  const level = Object.fromEntries(
    JOB_LEVELS.map((value) => [value, count({ ...query, level: value })]),
  ) as Record<JobLevel, number>
  const workMode = Object.fromEntries(
    WORK_MODES.map((value) => [value, count({ ...query, workMode: value, remoteOnly: false })]),
  ) as Record<WorkMode, number>

  return {
    type,
    level,
    workMode,
    remote: count({ ...query, workMode: 'all', remoteOnly: true }),
    saved: count({ ...query, savedOnly: true }),
  }
}
