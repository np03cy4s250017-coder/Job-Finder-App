import { z } from 'zod'

export const JOB_TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const
export const JOB_LEVELS = ['Intern', 'Junior', 'Mid', 'Senior'] as const
export const WORK_MODES = ['On-site', 'Hybrid', 'Remote'] as const
export const JOB_STATUSES = ['draft', 'published', 'closed'] as const

export const jobSchema = z
  .object({
    id: z.string().min(1),
    slug: z.string().min(1).max(160),
    companyId: z.string().min(1),
    company: z.string().min(1).max(160),
    companyLogoUrl: z.string().url().nullable(),
    companyVerified: z.boolean(),
    title: z.string().min(1).max(160),
    location: z.string().min(1).max(160),
    workMode: z.enum(WORK_MODES),
    type: z.enum(JOB_TYPES),
    level: z.enum(JOB_LEVELS),
    salaryMinNpr: z.number().int().nonnegative().nullable(),
    salaryMaxNpr: z.number().int().nonnegative().nullable(),
    currency: z.literal('NPR'),
    postedDate: z.iso.date(),
    expiresDate: z.iso.date().nullable(),
    tags: z.array(z.string().min(1).max(64)).max(20).readonly(),
    summary: z.string().min(1).max(320),
    description: z.string().min(1).max(20_000),
    responsibilities: z.array(z.string().min(1).max(500)).max(20).readonly(),
    requirements: z.array(z.string().min(1).max(500)).max(20).readonly(),
    benefits: z.array(z.string().min(1).max(500)).max(20).readonly(),
    status: z.enum(JOB_STATUSES),
    featured: z.boolean(),
  })
  .refine(
    (job) =>
      job.salaryMinNpr === null ||
      job.salaryMaxNpr === null ||
      job.salaryMinNpr <= job.salaryMaxNpr,
    { message: 'salaryMinNpr must not exceed salaryMaxNpr', path: ['salaryMaxNpr'] },
  )

export const publicJobSchema = jobSchema.extend({
  saved: z.boolean(),
})

export type Job = z.infer<typeof jobSchema>
export type PublicJob = z.infer<typeof publicJobSchema>
export type JobType = Job['type']
export type JobLevel = Job['level']
export type WorkMode = Job['workMode']
export type JobStatus = Job['status']

export function isRemoteJob(job: Pick<Job, 'workMode'>): boolean {
  return job.workMode === 'Remote'
}
