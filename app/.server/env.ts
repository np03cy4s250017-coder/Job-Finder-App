import { randomBytes } from 'node:crypto'

import { z } from 'zod'

export interface RuntimeEnv {
  readonly nodeEnv: 'development' | 'test' | 'production'
  readonly databaseUrl: string
  readonly databaseAuthToken: string | undefined
  readonly sessionSecret: string
  readonly seedDemo: boolean
  readonly appUrl: string
  readonly sentryDsn: string | undefined
}

const developmentSecret = randomBytes(32).toString('hex')

const sourceSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_AUTH_TOKEN: z.string().min(1).optional(),
  SESSION_SECRET: z.string().optional(),
  SEED_DEMO: z.enum(['true', 'false']).optional(),
  APP_URL: z.url().optional(),
  // Optional in every environment, including production: a missing DSN
  // disables error reporting (see .server/observability/sentry.ts) rather
  // than failing boot.
  SENTRY_DSN: z.string().optional(),
})

export function parseRuntimeEnv(source: Record<string, string | undefined>): RuntimeEnv {
  const parsed = sourceSchema.parse(source)

  const sessionSecret = parsed.SESSION_SECRET ?? developmentSecret

  if (parsed.NODE_ENV === 'production') {
    if (parsed.SESSION_SECRET === undefined) {
      throw new Error('SESSION_SECRET is required in production.')
    }
    if (sessionSecret.length < 32) {
      throw new Error('SESSION_SECRET must contain at least 32 characters in production.')
    }
    if (parsed.DATABASE_URL === undefined) {
      throw new Error('DATABASE_URL is required in production.')
    }
    if (parsed.APP_URL === undefined) {
      throw new Error('APP_URL is required in production.')
    }
    if (new URL(parsed.APP_URL).protocol !== 'https:') {
      throw new Error('APP_URL must use HTTPS in production.')
    }
    if (parsed.SEED_DEMO === 'true') {
      throw new Error('SEED_DEMO must be false in production.')
    }
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    databaseUrl: parsed.DATABASE_URL ?? 'file:.data/devjobs.db',
    databaseAuthToken: parsed.DATABASE_AUTH_TOKEN,
    sessionSecret,
    seedDemo: parsed.SEED_DEMO === undefined ? parsed.NODE_ENV !== 'production' : parsed.SEED_DEMO === 'true',
    appUrl: parsed.APP_URL ?? 'http://localhost:5173',
    sentryDsn: parsed.SENTRY_DSN,
  }
}

let cached: RuntimeEnv | undefined

export function getRuntimeEnv(): RuntimeEnv {
  cached ??= parseRuntimeEnv(process.env)
  return cached
}
