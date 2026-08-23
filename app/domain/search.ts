import type { Job } from './job'
import type { JobQuery } from './query'

export const SEARCH_WEIGHTS = Object.freeze({
  titleExact: 10,
  titlePrefix: 6,
  titleWord: 4,
  tagExact: 5,
  company: 3,
  location: 2,
  description: 1,
})

export interface ScoredJob {
  readonly job: Job
  readonly score: number
}

const DAY_MS = 86_400_000

const normalise = (value: string): string => value.trim().toLocaleLowerCase('en')

const MAX_TERMS = 10
const MAX_TERM_LENGTH = 32

/**
 * Build a safe FTS5 MATCH expression from untrusted input.
 *
 * FTS5's MATCH argument is a query language, not a string: an unbalanced quote
 * or a bare `*` is a syntax error that surfaces as a 500, and `OR` / `NEAR` /
 * `column:` would let a visitor rewrite the query. Every term here is reduced
 * to alphanumerics, so nothing the user types can reach the parser as syntax.
 *
 * Returns null when nothing searchable survives; callers treat that as "no text
 * filter", not as "no results".
 */
export function toFtsMatchExpression(query: string): string | null {
  const terms = [
    ...new Set(
      normalise(query)
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .map((term) => term.slice(0, MAX_TERM_LENGTH)),
    ),
  ].slice(0, MAX_TERMS)

  if (terms.length === 0) return null
  // Joined with OR, not AND: Nepal's job market is a few hundred live
  // postings, not millions, so requiring every term to be present risks an
  // empty page for an entirely reasonable multi-word query -- the worst
  // outcome a job seeker can hit. BM25 (relevanceExpression in
  // job-query.ts) still ranks a job matching more terms above one matching
  // fewer, so relevance is carried by ranking, not by pruning the result set.
  return terms.map((term) => `"${term}"*`).join(' OR ')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasWord(value: string, term: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}(?=$|[^a-z0-9])`, 'i').test(value)
}

export function searchTerms(query: string): readonly string[] {
  return [...new Set(normalise(query).split(/\s+/).filter(Boolean))]
}

/**
 * Superseded by the SQL ranking in app/.server/services/job-query.ts.
 *
 * Kept as the differential-test oracle for ranking-parity.test.ts. Delete in
 * phase 5, once the SQL path has carried production traffic.
 */
export function textScore(job: Job, terms: readonly string[]): number {
  const title = normalise(job.title)
  const company = normalise(job.company)
  const location = normalise(job.location)
  const description = normalise(`${job.summary} ${job.description}`)
  const tags = job.tags.map(normalise)

  return terms.reduce((total, term) => {
    const weights = [
      title === term ? SEARCH_WEIGHTS.titleExact : 0,
      title.startsWith(term) ? SEARCH_WEIGHTS.titlePrefix : 0,
      hasWord(title, term) ? SEARCH_WEIGHTS.titleWord : 0,
      tags.includes(term) ? SEARCH_WEIGHTS.tagExact : 0,
      hasWord(company, term) ? SEARCH_WEIGHTS.company : 0,
      hasWord(location, term) ? SEARCH_WEIGHTS.location : 0,
      hasWord(description, term) ? SEARCH_WEIGHTS.description : 0,
    ]
    return total + Math.max(...weights)
  }, 0)
}

function recencyBoost(postedDate: string, now: Date): number {
  const posted = new Date(`${postedDate}T00:00:00Z`).getTime()
  const daysSincePosted = Math.max(0, (now.getTime() - posted) / DAY_MS)
  return 1 + 0.3 * Math.max(0, 1 - daysSincePosted / 60)
}

function comparableSalary(job: Job): number {
  return job.salaryMaxNpr ?? job.salaryMinNpr ?? -1
}

export function rankJobs(
  jobs: readonly Job[],
  query: JobQuery,
  now: Date = new Date(),
): readonly ScoredJob[] {
  const terms = searchTerms(query.q)
  const scored = jobs
    .map((job) => {
      const base = textScore(job, terms)
      return { job, score: terms.length === 0 ? 0 : base * recencyBoost(job.postedDate, now) }
    })
    .filter(({ score }) => terms.length === 0 || score > 0)

  return scored.sort((a, b) => {
    if (query.sort === 'salary') {
      const salaryDifference = comparableSalary(b.job) - comparableSalary(a.job)
      if (salaryDifference !== 0) return salaryDifference
    }

    if (query.sort === 'relevance') {
      const scoreDifference = b.score - a.score
      if (scoreDifference !== 0) return scoreDifference
    }

    const dateDifference = b.job.postedDate.localeCompare(a.job.postedDate)
    return dateDifference !== 0 ? dateDifference : a.job.id.localeCompare(b.job.id)
  })
}
