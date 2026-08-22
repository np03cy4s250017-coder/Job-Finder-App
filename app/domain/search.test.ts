import { describe, expect, it } from 'vitest'

import type { Job } from './job'
import { DEFAULT_JOB_QUERY } from './query'
import { rankJobs } from './search'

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
