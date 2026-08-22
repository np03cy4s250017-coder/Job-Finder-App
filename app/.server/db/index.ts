export * from './client'
export * from './migrate'
export * from './schema'
export * from './seed'

import type { DatabaseHandle } from './client'
import { migrateDatabase } from './migrate'
import { seedDatabase, type SeedMode, type SeedResult } from './seed'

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
  return { migrations, seed }
}
