import { describe, expect, it } from 'vitest'

import type { Job } from './job'
import { DEFAULT_JOB_QUERY } from './query'
import { rankJobs, toFtsMatchExpression } from './search'

const now = new Date('2026-08-21T00:00:00Z')

function job(id: string, overrides: Partial<Job>): Job {
  return {
    id,
    slug: id,
    companyId: `company-${id}`,
    company: 'Koshi Labs',
    companyLogoUrl: null,
    companyVerified: false,
    title: 'Platform Engineer',
    location: 'Kathmandu, Nepal',
    workMode: 'Hybrid',
    type: 'Full-time',
    level: 'Mid',
    salaryMinNpr: 100_000,
    salaryMaxNpr: 140_000,
    currency: 'NPR',
    postedDate: '2026-08-20',
    expiresDate: null,
    tags: ['TypeScript'],
    summary: 'Build reliable software.',
    description: 'Work with a product engineering team.',
    responsibilities: [],
    requirements: [],
    benefits: [],
    status: 'published',
    featured: false,
    ...overrides,
  }
}

describe('rankJobs', () => {
  it('ranks an exact title above a tag above a description match', () => {
    const jobs = [
      job('description', { description: 'Build Go services.' }),
      job('tag', { tags: ['Go'] }),
      job('title', { title: 'Go' }),
    ]

    const ranked = rankJobs(jobs, { ...DEFAULT_JOB_QUERY, q: 'go' }, now)

    expect(ranked.map(({ job: match }) => match.id)).toEqual(['title', 'tag', 'description'])
  })

  it('uses recency to break equal text scores', () => {
    const ranked = rankJobs(
      [
        job('old', { title: 'React Engineer', postedDate: '2026-06-01' }),
        job('new', { title: 'React Engineer', postedDate: '2026-08-20' }),
      ],
      { ...DEFAULT_JOB_QUERY, q: 'react' },
      now,
    )

    expect(ranked.map(({ job: match }) => match.id)).toEqual(['new', 'old'])
  })

  it('matches terms on word boundaries and does not mutate the input', () => {
    const jobs = [
      job('django', { title: 'Django Developer' }),
      job('go', { title: 'Go Developer' }),
    ]
    const originalOrder = jobs.map(({ id }) => id)

    const ranked = rankJobs(jobs, { ...DEFAULT_JOB_QUERY, q: 'go' }, now)

    expect(ranked.map(({ job: match }) => match.id)).toEqual(['go'])
    expect(jobs.map(({ id }) => id)).toEqual(originalOrder)
  })
})

describe('toFtsMatchExpression', () => {
  it('quotes each term and makes it a prefix match', () => {
    expect(toFtsMatchExpression('react senior')).toBe('"react"* OR "senior"*')
  })

  it('collapses whitespace and lowercases', () => {
    expect(toFtsMatchExpression('  React   SENIOR ')).toBe('"react"* OR "senior"*')
  })

  it('returns null when nothing searchable survives', () => {
    expect(toFtsMatchExpression('')).toBeNull()
    expect(toFtsMatchExpression('   ')).toBeNull()
    expect(toFtsMatchExpression('"')).toBeNull()
    expect(toFtsMatchExpression('!!! ***')).toBeNull()
  })

  it('strips punctuation rather than letting it reach the parser', () => {
    expect(toFtsMatchExpression('c++')).toBe('"c"*')
    expect(toFtsMatchExpression('node.js')).toBe('"node"* OR "js"*')
  })

  it('treats FTS operators as ordinary terms', () => {
    // FTS operator words typed as ordinary search terms do not escape the
    // quoting -- each is still individually quoted and joined like any other
    // term, never interpreted as a real FTS5 operator.
    expect(toFtsMatchExpression('react OR vue')).toBe('"react"* OR "or"* OR "vue"*')
    expect(toFtsMatchExpression('a NEAR b')).toBe('"a"* OR "near"* OR "b"*')
  })

  it('cannot be used to inject a quote', () => {
    const expression = toFtsMatchExpression('react" OR title:"admin')
    expect(expression).not.toBeNull()
    // Every double quote in the output is one we added, in pairs.
    expect((expression ?? '').split('"').length % 2).toBe(1)
  })

  it('caps term count and term length', () => {
    const many = toFtsMatchExpression(Array.from({ length: 20 }, (_, i) => `t${i}`).join(' '))
    expect((many ?? '').split(' OR ')).toHaveLength(10)

    const long = toFtsMatchExpression('a'.repeat(80))
    expect(long).toBe(`"${'a'.repeat(32)}"*`)
  })

  it('deduplicates repeated terms', () => {
    expect(toFtsMatchExpression('react react')).toBe('"react"*')
  })
})
