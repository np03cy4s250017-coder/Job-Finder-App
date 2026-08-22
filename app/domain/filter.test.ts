import { describe, expect, it } from 'vitest'

import { applyJobFilters, jobFacetCounts } from './filter'
import type { Job } from './job'
import { DEFAULT_JOB_QUERY } from './query'

const now = new Date('2026-08-21T00:00:00Z')

function job(id: string, overrides: Partial<Job>): Job {
  return {
    id,
    slug: id,
    companyId: `company-${id}`,
    company: id,
    companyLogoUrl: null,
    companyVerified: false,
    title: 'Engineer',
    location: 'Nepal',
    workMode: 'On-site',
    type: 'Full-time',
    level: 'Mid',
    salaryMinNpr: 100_000,
    salaryMaxNpr: 140_000,
    currency: 'NPR',
    postedDate: '2026-08-20',
    expiresDate: null,
    tags: ['TypeScript'],
    summary: 'Build software.',
    description: 'Build reliable products.',
    responsibilities: [],
    requirements: [],
    benefits: [],
    status: 'published',
    featured: false,
    ...overrides,
  }
}

const jobs = [
  job('remote-senior', { workMode: 'Remote', level: 'Senior', salaryMinNpr: 180_000 }),
  job('office-senior', { type: 'Contract', level: 'Senior', salaryMinNpr: 200_000 }),
  job('remote-junior', { workMode: 'Remote', level: 'Junior', salaryMinNpr: 60_000 }),
  job('negotiable-intern', {
    type: 'Internship',
    level: 'Intern',
    salaryMinNpr: null,
    salaryMaxNpr: null,
  }),
] as const

describe('applyJobFilters', () => {
  it('combines structured filters and excludes negotiable salaries from a minimum', () => {
    const filtered = applyJobFilters(jobs, {
      ...DEFAULT_JOB_QUERY,
      level: 'Senior',
      remoteOnly: true,
      minSalary: 150_000,
    })

    expect(filtered.map(({ id }) => id)).toEqual(['remote-senior'])
    expect(applyJobFilters(jobs, { ...DEFAULT_JOB_QUERY, minSalary: 1 })).not.toContain(jobs[3])
  })
})

describe('jobFacetCounts', () => {
  it('removes only the counted facet while respecting sibling filters', () => {
    const counts = jobFacetCounts(
      jobs,
      { ...DEFAULT_JOB_QUERY, level: 'Senior', type: 'Full-time' },
      new Set(['remote-senior']),
      now,
    )

    expect(counts.type['Full-time']).toBe(1)
    expect(counts.type.Contract).toBe(1)
    expect(counts.level.Junior).toBe(1)
    expect(counts.saved).toBe(1)
    expect(counts.workMode.Remote).toBe(1)
  })
})
