import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { createDatabase, type DatabaseHandle } from './client'

export interface TestDatabase extends DatabaseHandle {
  cleanup(): void
}

export function createTestDatabase(): TestDatabase {
  const path = join(tmpdir(), `devjobs-${randomUUID()}.db`)
  const handle = createDatabase({ url: pathToFileURL(path).href })
  return {
    ...handle,
    cleanup() {
      handle.close()
      for (const suffix of ['', '-shm', '-wal']) {
        try {
          rmSync(`${path}${suffix}`, { force: true })
        } catch {
          // libSQL can release a transaction handle after the test process exits on Windows.
        }
      }
    },
  }
}
