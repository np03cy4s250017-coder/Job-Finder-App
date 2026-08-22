import { mkdirSync, rmSync } from 'node:fs'
import { resolve, sep } from 'node:path'

const workspace = resolve(process.cwd())
const dataDirectory = resolve(workspace, '.data')
const databasePath = resolve(dataDirectory, 'playwright.db')

if (!databasePath.startsWith(`${dataDirectory}${sep}`)) {
  throw new Error('Refusing to reset an E2E database outside the workspace data directory.')
}

mkdirSync(dataDirectory, { recursive: true })
for (const suffix of ['', '-shm', '-wal']) {
  rmSync(`${databasePath}${suffix}`, { force: true })
}
