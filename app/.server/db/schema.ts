import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

import type { ApplicationStatus } from '../../domain/application'
import type { JobLevel, JobStatus, JobType, WorkMode } from '../../domain/job'

export type UserRole = 'candidate' | 'employer' | 'admin'
export type CompanyMemberRole = 'owner' | 'recruiter'

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').$type<UserRole>().notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(table.email),
    check('users_role_check', sql`${table.role} IN ('candidate', 'employer', 'admin')`),
  ],
)

export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const candidateProfiles = sqliteTable('candidate_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  headline: text('headline'),
  location: text('location'),
  remotePreference: integer('remote_preference', { mode: 'boolean' }).notNull().default(false),
  salaryMinNpr: integer('salary_min_npr'),
  bio: text('bio'),
  updatedAt: integer('updated_at').notNull(),
})

export const companies = sqliteTable(
  'companies',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    websiteUrl: text('website_url'),
    logoUrl: text('logo_url'),
    location: text('location').notNull(),
    verified: integer('verified', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('companies_slug_unique').on(table.slug)],
)

export const companyMembers = sqliteTable(
  'company_members',
  {
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<CompanyMemberRole>().notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.userId] }),
    index('company_members_user_id_idx').on(table.userId),
    check('company_members_role_check', sql`${table.role} IN ('owner', 'recruiter')`),
  ],
)

export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    description: text('description').notNull(),
    responsibilities: text('responsibilities', { mode: 'json' })
      .$type<readonly string[]>()
      .notNull(),
    requirements: text('requirements', { mode: 'json' }).$type<readonly string[]>().notNull(),
    benefits: text('benefits', { mode: 'json' }).$type<readonly string[]>().notNull(),
    location: text('location').notNull(),
    workMode: text('work_mode').$type<WorkMode>().notNull(),
    type: text('type').$type<JobType>().notNull(),
    level: text('level').$type<JobLevel>().notNull(),
    salaryMinNpr: integer('salary_min_npr'),
    salaryMaxNpr: integer('salary_max_npr'),
    currency: text('currency').notNull().default('NPR'),
    tags: text('tags', { mode: 'json' }).$type<readonly string[]>().notNull(),
    status: text('status').$type<JobStatus>().notNull().default('draft'),
    featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
    postedAt: integer('posted_at'),
    expiresAt: integer('expires_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('jobs_slug_unique').on(table.slug),
    index('jobs_company_status_idx').on(table.companyId, table.status),
    index('jobs_public_idx').on(table.status, table.postedAt, table.id),
    check('jobs_status_check', sql`${table.status} IN ('draft', 'published', 'closed')`),
    check('jobs_salary_nonnegative_check', sql`
      (${table.salaryMinNpr} IS NULL OR ${table.salaryMinNpr} >= 0)
      AND (${table.salaryMaxNpr} IS NULL OR ${table.salaryMaxNpr} >= 0)
    `),
    check('jobs_salary_range_check', sql`
      ${table.salaryMinNpr} IS NULL
      OR ${table.salaryMaxNpr} IS NULL
      OR ${table.salaryMinNpr} <= ${table.salaryMaxNpr}
    `),
  ],
)

export const savedJobs = sqliteTable(
  'saved_jobs',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    savedAt: integer('saved_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.jobId] }),
    index('saved_jobs_user_saved_idx').on(table.userId, table.savedAt),
  ],
)

export const applications = sqliteTable(
  'applications',
  {
    id: text('id').primaryKey(),
    candidateId: text('candidate_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    jobId: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'restrict' }),
    status: text('status').$type<ApplicationStatus>().notNull().default('submitted'),
    coverLetter: text('cover_letter').notNull(),
    resumeUrl: text('resume_url'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    uniqueIndex('applications_candidate_job_unique').on(table.candidateId, table.jobId),
    index('applications_candidate_updated_idx').on(table.candidateId, table.updatedAt),
    index('applications_job_status_idx').on(table.jobId, table.status, table.updatedAt),
    check(
      'applications_status_check',
      sql`${table.status} IN ('submitted', 'reviewing', 'shortlisted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')`,
    ),
  ],
)

export const applicationEvents = sqliteTable(
  'application_events',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fromStatus: text('from_status').$type<ApplicationStatus>(),
    toStatus: text('to_status').$type<ApplicationStatus>().notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('application_events_application_idx').on(table.applicationId, table.createdAt)],
)

export type UserRow = typeof users.$inferSelect
export type JobRow = typeof jobs.$inferSelect
export type ApplicationRow = typeof applications.$inferSelect
