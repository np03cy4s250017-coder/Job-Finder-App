import { eq, sql } from 'drizzle-orm'

import type { Database } from './client'
import { companies, jobs } from './schema'

/**
 * A database handle that can run writes: either the top-level `Database`, or
 * the transaction object Drizzle hands a `db.transaction(...)` callback.
 *
 * Task 11 calls `indexJob(tx, ...)` from inside `db.transaction(...)` so the
 * index write shares the job write's transaction; Drizzle's transaction
 * callback receives a `SQLiteTransaction`, not a `LibSQLDatabase`, so these
 * writers must accept both.
 */
export type DbWriter = Database | Parameters<Parameters<Database['transaction']>[0]>[0]

export interface IndexableJob {
  readonly id: string
  readonly title: string
  readonly tags: readonly string[]
  readonly companyName: string
  readonly location: string
  readonly summary: string
  readonly description: string
}

export async function indexJob(db: DbWriter, job: IndexableJob): Promise<void> {
  await db.run(sql`DELETE FROM jobs_fts WHERE job_id = ${job.id}`)
  await db.run(sql`
    INSERT INTO jobs_fts (job_id, title, tags, company, location, summary, description)
    VALUES (
      ${job.id},
      ${job.title},
      ${job.tags.join(' ')},
      ${job.companyName},
      ${job.location},
      ${job.summary},
      ${job.description}
    )
  `)
}

export async function removeJobFromIndex(db: DbWriter, jobId: string): Promise<void> {
  await db.run(sql`DELETE FROM jobs_fts WHERE job_id = ${jobId}`)
}

async function indexable(db: DbWriter, where?: ReturnType<typeof eq>): Promise<readonly IndexableJob[]> {
  const base = db
    .select({ job: jobs, companyName: companies.name })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
  const rows = await (where === undefined ? base : base.where(where))

  return rows.map(({ job, companyName }) => ({
    id: job.id,
    title: job.title,
    tags: job.tags,
    companyName,
    location: job.location,
    summary: job.summary,
    description: job.description,
  }))
}

/** Re-index one company's jobs. Call this whenever a company is renamed. */
export async function reindexCompanyJobs(db: DbWriter, companyId: string): Promise<number> {
  const rows = await indexable(db, eq(jobs.companyId, companyId))
  for (const job of rows) await indexJob(db, job)
  return rows.length
}

export async function reindexJobs(db: DbWriter): Promise<number> {
  await db.run(sql`DELETE FROM jobs_fts`)
  const rows = await indexable(db)
  for (const job of rows) await indexJob(db, job)
  return rows.length
}

/**
 * Cheap drift check for the nightly maintenance job: the index is maintained in
 * application code, so an out-of-band write can desynchronise it.
 */
export async function ftsIsConsistent(db: Database): Promise<boolean> {
  const [indexed] = await db.all<{ total: number }>(sql`SELECT COUNT(*) AS total FROM jobs_fts`)
  const [stored] = await db.all<{ total: number }>(sql`SELECT COUNT(*) AS total FROM jobs`)
  return indexed?.total === stored?.total
}
