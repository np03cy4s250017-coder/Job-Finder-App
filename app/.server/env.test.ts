import { describe, expect, it } from 'vitest'

import { parseRuntimeEnv } from './env'

describe('runtime environment', () => {
  it('uses a local database and explicit demo seed in development', () => {
    const env = parseRuntimeEnv({ NODE_ENV: 'development', SEED_DEMO: 'true' })

    expect(env.databaseUrl).toBe('file:.data/devjobs.db')
    expect(env.seedDemo).toBe(true)
    expect(env.sessionSecret.length).toBeGreaterThanOrEqual(32)
  })

  it('requires a strong session secret in production', () => {
    expect(() => parseRuntimeEnv({ NODE_ENV: 'production' })).toThrow('SESSION_SECRET')
    expect(() => parseRuntimeEnv({ NODE_ENV: 'production', SESSION_SECRET: 'short' })).toThrow(
      'SESSION_SECRET',
    )
  })

  it('parses remote libSQL configuration without exposing it to the client', () => {
    const env = parseRuntimeEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
      DATABASE_AUTH_TOKEN: 'private-token',
      SESSION_SECRET: 'a-secure-session-secret-with-at-least-32-characters',
      SEED_DEMO: 'false',
      APP_URL: 'https://jobs.example.com',
    })

    expect(env.databaseAuthToken).toBe('private-token')
    expect(env.seedDemo).toBe(false)
  })

  it('requires persistent production configuration and forbids demo accounts', () => {
    const secret = 'a-secure-session-secret-with-at-least-32-characters'

    expect(() => parseRuntimeEnv({ NODE_ENV: 'production', SESSION_SECRET: secret })).toThrow(
      'DATABASE_URL',
    )
    expect(() => parseRuntimeEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: secret,
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
    })).toThrow('APP_URL')
    expect(() => parseRuntimeEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: secret,
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
      APP_URL: 'http://jobs.example.com',
    })).toThrow('HTTPS')
    expect(() => parseRuntimeEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: secret,
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
      APP_URL: 'https://jobs.example.com',
      SEED_DEMO: 'true',
    })).toThrow('SEED_DEMO')
  })

  it('leaves Sentry reporting disabled by default and enables it only when a DSN is set', () => {
    const secret = 'a-secure-session-secret-with-at-least-32-characters'

    const withoutDsn = parseRuntimeEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: secret,
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
      APP_URL: 'https://jobs.example.com',
    })
    expect(withoutDsn.sentryDsn).toBeUndefined()

    const withDsn = parseRuntimeEnv({
      NODE_ENV: 'production',
      SESSION_SECRET: secret,
      DATABASE_URL: 'libsql://devjobs.example.turso.io',
      APP_URL: 'https://jobs.example.com',
      SENTRY_DSN: 'https://key@o0.ingest.sentry.io/1',
    })
    expect(withDsn.sentryDsn).toBe('https://key@o0.ingest.sentry.io/1')
  })
})
