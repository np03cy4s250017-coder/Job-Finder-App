import {
  JOB_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  normaliseJobQuery,
  type JobQuery,
} from '../domain'

const SORTS = ['relevance', 'newest', 'salary'] as const
const TYPES = ['all', ...JOB_TYPES] as const
const LEVELS = ['all', ...JOB_LEVELS] as const
const MODES = ['all', ...WORK_MODES] as const

function oneOf<T extends string>(
  value: string | null,
  values: readonly T[],
  fallback: T,
): T {
  return value !== null && values.includes(value as T) ? (value as T) : fallback
}

function enabled(value: string | null): boolean {
  return value === '1' || value === 'true'
}

function positiveInteger(value: string | null, maximum: number): number | null {
  if (value === null || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null
}

export function parseJobSearchParams(searchParams: URLSearchParams): {
  readonly query: JobQuery
  readonly page: number
} {
  return {
    query: normaliseJobQuery({
      q: (searchParams.get('q') ?? '').replace(/\s+/g, ' '),
      type: oneOf(searchParams.get('type'), TYPES, 'all'),
      level: oneOf(searchParams.get('level'), LEVELS, 'all'),
      workMode: oneOf(searchParams.get('workMode'), MODES, 'all'),
      remoteOnly: enabled(searchParams.get('remoteOnly')),
      savedOnly: enabled(searchParams.get('savedOnly')),
      minSalary: positiveInteger(searchParams.get('minSalary'), 100_000_000),
      sort: oneOf(searchParams.get('sort'), SORTS, 'relevance'),
    }),
    page: positiveInteger(searchParams.get('page'), 10_000) ?? 1,
  }
}

export function jobSearchParams(query: JobQuery, page = 1): URLSearchParams {
  const searchParams = new URLSearchParams()
  if (query.q) searchParams.set('q', query.q)
  if (query.type !== 'all') searchParams.set('type', query.type)
  if (query.level !== 'all') searchParams.set('level', query.level)
  if (query.workMode !== 'all') searchParams.set('workMode', query.workMode)
  if (query.remoteOnly) searchParams.set('remoteOnly', '1')
  if (query.savedOnly) searchParams.set('savedOnly', '1')
  if (query.minSalary !== null) searchParams.set('minSalary', String(query.minSalary))
  if (query.sort !== 'relevance') searchParams.set('sort', query.sort)
  if (page > 1) searchParams.set('page', String(page))
  return searchParams
}

export function jobsHref(query: JobQuery, page = 1): string {
  const search = jobSearchParams(query, page).toString()
  return search ? `/jobs?${search}` : '/jobs'
}
