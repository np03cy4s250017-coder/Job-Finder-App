import { createClient, type Client } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as schema from './schema'

export type Database = LibSQLDatabase<typeof schema>

export interface DatabaseOptions {
  readonly url?: string
  readonly authToken?: string
}

export interface DatabaseHandle {
  readonly url: string
  readonly client: Client
  readonly db: Database
  /** Resolves once `PRAGMA foreign_keys = ON` has been applied to `client`. */
  readonly ready: Promise<unknown>
  close(): void
}

function ensureLocalDatabaseDirectory(url: string): void {
  if (!url.startsWith('file:') || url.includes(':memory:')) return
  const rawPath = url.slice('file:'.length).split('?')[0] ?? ''
  const path = rawPath.startsWith('/') ? fileURLToPath(url) : resolve(process.cwd(), rawPath)
  mkdirSync(dirname(path), { recursive: true })
}

export function createDatabase(options: DatabaseOptions = {}): DatabaseHandle {
  const url = options.url ?? process.env.DATABASE_URL ?? 'file:./data/devjobs.db'
  const authToken = options.authToken ?? process.env.DATABASE_AUTH_TOKEN
  ensureLocalDatabaseDirectory(url)
  const client = createClient({
    url,
    ...(authToken === undefined || authToken === '' ? {} : { authToken }),
  })

  // PRAGMA foreign_keys is per-connection in SQLite/libSQL and defaults to
  // off. Setting it once during migration (as migrate.ts used to) is not
  // enough: nothing guarantees every later statement runs on that same
  // physical connection, so referential integrity could silently be
  // disabled for ordinary request traffic while it stays enabled for the
  // migration step alone. Setting it here, at construction, ties it to the
  // connection this handle actually hands out.
  //
  // Verified: a local `file:` connection (the only kind exercised by this
  // repo's test suite and dev environment) reuses one physical connection
  // for the handle's lifetime, so this pragma sticks for every statement —
  // see the "referential integrity" tests in database.test.ts, which open a
  // second handle over the same file to model a fresh pooled connection and
  // assert that a restricted delete throws.
  // NOT verified: this environment has no Turso credentials, so whether a
  // remote libSQL/HTTP connection honours a construction-time pragma for the
  // lifetime of a request could not be checked here.
  //
  // There is no in-process hedge available for that case. Reasserting the
  // pragma at the start of each transaction does NOT work: SQLite specifies
  // PRAGMA foreign_keys as a no-op inside a transaction, so such a statement
  // would silently do nothing while reading as a safety net. Remote
  // enforcement is an open deployment gate — check it against a real Turso
  // database before launch.
  const ready = client.execute('PRAGMA foreign_keys = ON')

  const db = drizzle(client, { schema })

  return {
    url,
    client,
    db,
    ready,
    close: () => client.close(),
  }
}
