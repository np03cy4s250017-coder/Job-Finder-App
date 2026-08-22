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
  readonly client: Client
  readonly db: Database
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
  const db = drizzle(client, { schema })

  return {
    client,
    db,
    close: () => client.close(),
  }
}
