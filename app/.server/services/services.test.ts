import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { DEFAULT_JOB_QUERY } from '../../domain/query'
import { DEMO_ACCOUNTS, initializeDatabase } from '../db'
import { createTestDatabase } from '../db/testing'
import { createCandidateApplicationService } from './applications'
import { createEmployerService } from './employer'
import { ServiceError } from './errors'
import { createJobsService } from './jobs'
import { createSavedJobsService } from './saved-jobs'

const handle = createTestDatabase()
const now = new Date('2026-08-21T12:00:00Z')

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'when-empty' })
})

afterAll(() => handle.cleanup())

describe('public jobs and saves', () => {
  it('preserves weighted word-boundary search and honest sibling facets', async () => {
    const service = createJobsService(handle.db)
    const result = await service.list({
      query: { ...DEFAULT_JOB_QUERY, q: 'go', remoteOnly: true },
      now,
    })

    expect(result.jobs.map(({ id }) => id)).toEqual(['job-koshi-go'])
    expect(result.facets.level.Mid).toBeGreaterThan(0)
    expect(result.facets.type.Contract).toBe(0)
  })

  it('loads a company profile from company data with all of its active jobs', async () => {
    const service = createJobsService(handle.db)
    const result = await service.getCompany(DEMO_ACCOUNTS.companyId, undefined, now)

    expect(result?.company).toMatchObject({
      id: DEMO_ACCOUNTS.companyId,
      name: 'Everest Systems',
      location: 'Lalitpur, Nepal',
      verified: true,
    })
    expect(result?.jobs.map(({ companyId }) => companyId)).toEqual([DEMO_ACCOUNTS.companyId])
  })

  it('saves a job idempotently for a candidate', async () => {
    const service = createSavedJobsService(handle.db)
    await service.save(DEMO_ACCOUNTS.candidate.id, 'job-everest-react', now)
    await service.save(DEMO_ACCOUNTS.candidate.id, 'job-everest-react', now)

    expect(await service.isSaved(DEMO_ACCOUNTS.candidate.id, 'job-everest-react')).toBe(true)
    expect(await service.list(DEMO_ACCOUNTS.candidate.id)).toHaveLength(1)
  })

  it('counts saved jobs and active applications without loading their rows', async () => {
    const saved = createSavedJobsService(handle.db)
    const candidate = createCandidateApplicationService(handle.db)

    expect(await saved.countFor(DEMO_ACCOUNTS.candidate.id)).toBe(
      (await saved.list(DEMO_ACCOUNTS.candidate.id)).length,
    )

    const active = await candidate.countActiveFor(DEMO_ACCOUNTS.candidate.id)
    const listed = (await candidate.list(DEMO_ACCOUNTS.candidate.id)).filter(
      ({ status }) => !['hired', 'rejected', 'withdrawn'].includes(status),
    ).length
    expect(active).toBe(listed)
  })
})

describe('candidate and employer workflow', () => {
  it('creates one application and lets the owning employer progress it', async () => {
    const candidate = createCandidateApplicationService(handle.db)
    const employer = createEmployerService(handle.db)
    const application = await candidate.apply(
      DEMO_ACCOUNTS.candidate.id,
      {
        jobId: 'job-everest-react',
        coverLetter: 'I have led accessible React products and would value the opportunity to contribute.',
      },
      now,
    )

    await expect(
      candidate.apply(
        DEMO_ACCOUNTS.candidate.id,
        {
          jobId: 'job-everest-react',
          coverLetter: 'This second application must be rejected as a duplicate submission.',
        },
        now,
      ),
    ).rejects.toMatchObject({ code: 'conflict' } satisfies Partial<ServiceError>)

    const progressed = await employer.transitionApplication(
      DEMO_ACCOUNTS.employer.id,
      application.id,
      'reviewing',
      'Initial review started.',
      now,
    )
    expect(progressed.status).toBe('reviewing')
    expect(await employer.listApplicants(DEMO_ACCOUNTS.employer.id, 'job-everest-react')).toHaveLength(1)

    const detail = await candidate.get(DEMO_ACCOUNTS.candidate.id, application.id)
    expect(detail.events.map(({ status }) => status)).toEqual(['reviewing', 'submitted'])

    const workspaceCompanies = await employer.listCompanies(DEMO_ACCOUNTS.employer.id)
    expect(workspaceCompanies).toEqual([
      expect.objectContaining({ id: DEMO_ACCOUNTS.companyId, role: 'owner' }),
    ])
    const pipeline = await employer.listApplicantsAcrossOwnedJobs(DEMO_ACCOUNTS.employer.id)
    expect(pipeline).toEqual([
      expect.objectContaining({
        id: application.id,
        job: expect.objectContaining({ id: 'job-everest-react' }),
      }),
    ])
  })

  it('enforces company membership for publishing and supports the draft lifecycle', async () => {
    const employer = createEmployerService(handle.db)
    await expect(
      employer.listJobs(DEMO_ACCOUNTS.candidate.id, DEMO_ACCOUNTS.companyId),
    ).rejects.toMatchObject({ code: 'forbidden' } satisfies Partial<ServiceError>)

    const draft = await employer.createJob(
      DEMO_ACCOUNTS.employer.id,
      DEMO_ACCOUNTS.companyId,
      {
        title: 'Staff Platform Engineer',
        summary: 'Lead platform reliability and developer experience across product teams.',
        description: 'Build shared delivery systems and service foundations for multiple product teams while coaching engineers on reliable operations.',
        responsibilities: ['Set platform direction.', 'Ship shared delivery capabilities.'],
        requirements: ['Production platform engineering experience.'],
        benefits: ['Remote-first work.'],
        location: 'Lalitpur, Nepal',
        workMode: 'Remote',
        type: 'Full-time',
        level: 'Senior',
        salaryMinNpr: 250_000,
        salaryMaxNpr: 330_000,
        tags: ['Platform', 'Kubernetes'],
        featured: false,
      },
      now,
    )
    expect(draft.status).toBe('draft')

    const published = await employer.publishJob(DEMO_ACCOUNTS.employer.id, draft.id, now)
    expect(published.status).toBe('published')
    expect(published.postedDate).toBe('2026-08-21')
  })
})
