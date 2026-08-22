export * from './client'
export * from './migrate'
export * from './schema'
export * from './seed'

import type { DatabaseHandle } from './client'
import { ftsIsConsistent, reindexJobs } from './fts'
import { migrateDatabase } from './migrate'
import { seedDatabase, type SeedMode, type SeedResult } from './seed'
import { logger } from '../observability/logger'

export interface InitializeDatabaseOptions {
  readonly seed?: SeedMode
}

export async function initializeDatabase(
  handle: DatabaseHandle,
  options: InitializeDatabaseOptions = {},
): Promise<{ readonly migrations: readonly string[]; readonly seed: SeedResult }> {
  await handle.ready
  const migrations = await migrateDatabase(handle)
  const seed = await seedDatabase(handle.db, options.seed ?? 'when-empty')

  // Self-healing first boot: an existing production database has jobs but no
  // index until migration 0002 runs, and a fresh test database has just been
  // seeded. Both are covered by the same check, which is cheap enough to run
  // on every boot.
  if (!(await ftsIsConsistent(handle.db))) {
    const indexed = await reindexJobs(handle.db)
    logger.info('rebuilt job search index', { indexed })
  }

  return { migrations, seed }
}
