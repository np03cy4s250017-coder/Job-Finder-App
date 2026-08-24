import { createAuthService, type AuthService } from './auth'
import { createDatabase, initializeDatabase, type DatabaseHandle } from './db'
import { getRuntimeEnv } from './env'
import { logger } from './observability/logger'
import {
  createCandidateApplicationService,
  createEmployerService,
  createJobsService,
  createSavedJobsService,
  type CandidateApplicationService,
  type EmployerService,
  type JobsService,
  type SavedJobsService,
} from './services'

export interface RuntimeServices {
  readonly database: DatabaseHandle
  readonly auth: AuthService
  readonly jobs: JobsService
  readonly savedJobs: SavedJobsService
  readonly applications: CandidateApplicationService
  readonly employer: EmployerService
}

let runtimePromise: Promise<RuntimeServices> | undefined

async function createRuntime(): Promise<RuntimeServices> {
  const env = getRuntimeEnv()
  const database = createDatabase({
    url: env.databaseUrl,
    authToken: env.databaseAuthToken,
  })

  try {
    await initializeDatabase(database, { seed: env.seedDemo ? 'when-empty' : 'never' })
  } catch (error) {
    database.close()
    throw error
  }

  return {
    database,
    auth: createAuthService(database.db),
    jobs: createJobsService(database.db),
    savedJobs: createSavedJobsService(database.db),
    applications: createCandidateApplicationService(database.db),
    employer: createEmployerService(database.db),
  }
}

export function getRuntimeServices(): Promise<RuntimeServices> {
  runtimePromise ??= createRuntime()
  return runtimePromise
}

export async function databaseIsReady(): Promise<boolean> {
  try {
    const runtime = await getRuntimeServices()
    await runtime.database.client.execute('SELECT 1')
    return true
  } catch (error) {
    logger.error('readiness check failed', { err: error })
    return false
  }
}
