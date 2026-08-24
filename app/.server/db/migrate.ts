import type { InStatement } from '@libsql/client'

import type { DatabaseHandle } from './client'

interface Migration {
  readonly id: string
  readonly statements: readonly string[]
}

const MIGRATIONS: readonly Migration[] = [
  {
    id: '0001_initial',
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY NOT NULL,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('candidate', 'employer', 'admin')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id)`,
      `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at)`,
      `CREATE TABLE IF NOT EXISTS candidate_profiles (
        user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        headline TEXT,
        location TEXT,
        remote_preference INTEGER NOT NULL DEFAULT 0,
        salary_min_npr INTEGER,
        bio TEXT,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS companies (
        id TEXT PRIMARY KEY NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        website_url TEXT,
        logo_url TEXT,
        location TEXT NOT NULL,
        verified INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS company_members (
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('owner', 'recruiter')),
        created_at INTEGER NOT NULL,
        PRIMARY KEY (company_id, user_id)
      )`,
      `CREATE INDEX IF NOT EXISTS company_members_user_id_idx ON company_members(user_id)`,
      `CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        description TEXT NOT NULL,
        responsibilities TEXT NOT NULL,
        requirements TEXT NOT NULL,
        benefits TEXT NOT NULL,
        location TEXT NOT NULL,
        work_mode TEXT NOT NULL CHECK (work_mode IN ('On-site', 'Hybrid', 'Remote')),
        type TEXT NOT NULL CHECK (type IN ('Full-time', 'Part-time', 'Contract', 'Internship')),
        level TEXT NOT NULL CHECK (level IN ('Intern', 'Junior', 'Mid', 'Senior')),
        salary_min_npr INTEGER,
        salary_max_npr INTEGER,
        currency TEXT NOT NULL DEFAULT 'NPR',
        tags TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
        featured INTEGER NOT NULL DEFAULT 0,
        posted_at INTEGER,
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        CHECK (salary_min_npr IS NULL OR salary_min_npr >= 0),
        CHECK (salary_max_npr IS NULL OR salary_max_npr >= 0),
        CHECK (salary_min_npr IS NULL OR salary_max_npr IS NULL OR salary_min_npr <= salary_max_npr)
      )`,
      `CREATE INDEX IF NOT EXISTS jobs_company_status_idx ON jobs(company_id, status)`,
      `CREATE INDEX IF NOT EXISTS jobs_public_idx ON jobs(status, posted_at DESC, id)`,
      `CREATE TABLE IF NOT EXISTS saved_jobs (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        saved_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, job_id)
      )`,
      `CREATE INDEX IF NOT EXISTS saved_jobs_user_saved_idx ON saved_jobs(user_id, saved_at DESC)`,
      `CREATE TABLE IF NOT EXISTS applications (
        id TEXT PRIMARY KEY NOT NULL,
        candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
        status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewing', 'shortlisted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')),
        cover_letter TEXT NOT NULL,
        resume_url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        UNIQUE (candidate_id, job_id)
      )`,
      `CREATE INDEX IF NOT EXISTS applications_candidate_updated_idx ON applications(candidate_id, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS applications_job_status_idx ON applications(job_id, status, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS application_events (
        id TEXT PRIMARY KEY NOT NULL,
        application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        from_status TEXT,
        to_status TEXT NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS application_events_application_idx ON application_events(application_id, created_at)`,
    ],
  },
  {
    id: '0002_jobs_fts',
    statements: [
      `CREATE VIRTUAL TABLE IF NOT EXISTS jobs_fts USING fts5(
        job_id UNINDEXED,
        title,
        tags,
        company,
        location,
        summary,
        description,
        tokenize = 'unicode61 remove_diacritics 2',
        prefix = '2 3'
      )`,
      `CREATE INDEX IF NOT EXISTS jobs_facet_idx
        ON jobs(status, expires_at, type, level, work_mode, salary_min_npr)`,
    ],
  },
]

export async function migrateDatabase(handle: DatabaseHandle): Promise<readonly string[]> {
  await handle.client.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY NOT NULL,
    applied_at INTEGER NOT NULL
  )`)

  const applied: string[] = []
  for (const migration of MIGRATIONS) {
    const existing = await handle.client.execute({
      sql: 'SELECT id FROM schema_migrations WHERE id = ? LIMIT 1',
      args: [migration.id],
    })
    if (existing.rows.length > 0) continue

    await handle.client.migrate([
      ...migration.statements.map((statement) => statement as InStatement),
      {
        sql: 'INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)',
        args: [migration.id, Date.now()],
      },
    ])
    applied.push(migration.id)
  }

  return applied
}
