import { describe, expect, it } from 'vitest'

import { jobSchema } from './job'

const validJob = {
  id: 'job-1',
  slug: 'senior-react-engineer',
  companyId: 'company-1',
  company: 'Everest Systems',
  companyLogoUrl: null,
  companyVerified: true,
  title: 'Senior React Engineer',
  location: 'Lalitpur, Nepal',
  workMode: 'Remote',
  type: 'Full-time',
  level: 'Senior',
  salaryMinNpr: 190_000,
  salaryMaxNpr: 260_000,
  currency: 'NPR',
  postedDate: '2026-08-19',
  expiresDate: '2026-09-19',
  tags: ['React', 'TypeScript'],
  summary: 'Lead a product engineering team.',
  description: 'Build accessible workflow software for growing companies.',
  responsibilities: ['Lead technical delivery.'],
  requirements: ['Production React experience.'],
  benefits: ['Flexible remote work.'],
  status: 'published',
  featured: false,
} as const

describe('jobSchema', () => {
  it('accepts a complete public job record', () => {
    expect(jobSchema.parse(validJob)).toEqual(validJob)
  })

  it('rejects an inverted salary range', () => {
    const result = jobSchema.safeParse({
      ...validJob,
      salaryMinNpr: 300_000,
      salaryMaxNpr: 200_000,
    })

    expect(result.success).toBe(false)
  })
})
