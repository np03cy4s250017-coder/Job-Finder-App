import type { Job } from './job'

export interface JobQuery {
  readonly q: string
  readonly type: Job['type'] | 'all'
  readonly level: Job['level'] | 'all'
  readonly workMode: Job['workMode'] | 'all'
  readonly remoteOnly: boolean
  readonly savedOnly: boolean
  readonly minSalary: number | null
  readonly sort: 'relevance' | 'newest' | 'salary'
}

export const DEFAULT_JOB_QUERY: JobQuery = Object.freeze({
  q: '',
  type: 'all',
  level: 'all',
  workMode: 'all',
  remoteOnly: false,
  savedOnly: false,
  minSalary: null,
  sort: 'relevance',
})

export function normaliseJobQuery(query: Partial<JobQuery>): JobQuery {
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : ''
  const minSalary =
    typeof query.minSalary === 'number' &&
    Number.isSafeInteger(query.minSalary) &&
    query.minSalary > 0
      ? query.minSalary
      : null

  return {
    ...DEFAULT_JOB_QUERY,
    ...query,
    q,
    minSalary,
  }
}
