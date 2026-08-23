import { describe, expect, it } from 'vitest'

import { parseDsn, reportError } from './sentry'

const VALID_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/4507'

interface RecordedCall {
  readonly url: string
  readonly init: RequestInit
}

function recordingFetch(calls: RecordedCall[], respond: () => Response = () => new Response(null, { status: 200 })) {
  return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    calls.push({ url: String(input), init })
    return respond()
  }
}

function recordingLog() {
  const calls: Array<{ msg: string; fields: unknown }> = []
  return {
    calls,
    log: { warn: (msg: string, fields?: unknown) => calls.push({ msg, fields }) },
  }
}

describe('parseDsn', () => {
  it('derives the ingest URL and auth header from a valid DSN', () => {
    expect(parseDsn(VALID_DSN)).toEqual({
      ingestUrl: 'https://o0.ingest.sentry.io/api/4507/envelope/',
      authHeader: 'Sentry sentry_version=7, sentry_key=examplePublicKey, sentry_client=devjobs/1.0',
    })
  })

  it('returns undefined for a DSN missing the public key', () => {
    expect(parseDsn('https://o0.ingest.sentry.io/4507')).toBeUndefined()
  })

  it('returns undefined for a DSN missing the project id', () => {
    expect(parseDsn('https://examplePublicKey@o0.ingest.sentry.io/')).toBeUndefined()
    expect(parseDsn('https://examplePublicKey@o0.ingest.sentry.io')).toBeUndefined()
  })

  it('returns undefined for a string that is not a URL at all', () => {
    expect(parseDsn('not-a-url')).toBeUndefined()
    expect(parseDsn('')).toBeUndefined()
  })

  it('returns undefined for a non-http(s) scheme', () => {
    expect(parseDsn('ftp://examplePublicKey@o0.ingest.sentry.io/4507')).toBeUndefined()
  })
})

describe('reportError', () => {
  it('does nothing when no DSN is configured (the default, absent case)', () => {
    const calls: RecordedCall[] = []

    reportError(new Error('boom'), undefined, { fetchImpl: recordingFetch(calls) })

    expect(calls).toHaveLength(0)
  })

  it('never sends a thrown Response, even when fully configured', () => {
    const calls: RecordedCall[] = []

    reportError(new Response(null, { status: 404 }), { requestId: 'req-1' }, {
      dsn: VALID_DSN,
      environment: 'production',
      fetchImpl: recordingFetch(calls),
    })

    expect(calls).toHaveLength(0)
  })

  it('warns and does not throw when the configured DSN is malformed', () => {
    const calls: RecordedCall[] = []
    const { log, calls: warnCalls } = recordingLog()

    expect(() =>
      reportError(new Error('boom'), undefined, {
        dsn: 'not-a-valid-dsn',
        environment: 'production',
        fetchImpl: recordingFetch(calls),
        log,
      }),
    ).not.toThrow()

    expect(calls).toHaveLength(0)
    expect(warnCalls).toHaveLength(1)
  })

  it('posts a well-formed three-line envelope for a real error', () => {
    const calls: RecordedCall[] = []

    reportError(new TypeError('boom'), { requestId: 'req-123', route: '/jobs' }, {
      dsn: VALID_DSN,
      environment: 'production',
      fetchImpl: recordingFetch(calls),
    })

    expect(calls).toHaveLength(1)
    const { url, init } = calls[0]!

    expect(url).toBe('https://o0.ingest.sentry.io/api/4507/envelope/')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['X-Sentry-Auth']).toBe(
      'Sentry sentry_version=7, sentry_key=examplePublicKey, sentry_client=devjobs/1.0',
    )

    const lines = String(init.body).split('\n')
    expect(lines).toHaveLength(3)
    const [envelopeHeader, itemHeader, event] = lines.map((line) => JSON.parse(line))

    expect(envelopeHeader.event_id).toMatch(/^[0-9a-f]{32}$/)
    expect(itemHeader).toEqual({ type: 'event' })

    expect(event.event_id).toBe(envelopeHeader.event_id)
    expect(event.platform).toBe('node')
    expect(event.level).toBe('error')
    expect(event.environment).toBe('production')
    expect(event.exception.values).toHaveLength(1)
    expect(event.exception.values[0].type).toBe('TypeError')
    expect(event.exception.values[0].value).toBe('boom')
    expect(Array.isArray(event.exception.values[0].stacktrace.frames)).toBe(true)
    expect(event.tags).toEqual({ requestId: 'req-123', route: '/jobs' })
  })

  it('never includes PII-bearing fields, even if the caller attaches them to the error', () => {
    const calls: RecordedCall[] = []
    const err = new Error('sign-in failed') as Error & { email?: string; user?: unknown }
    err.email = 'someone@example.com'
    err.user = { email: 'someone@example.com', password: 'hunter2', resumeUrl: 'https://x/cv.pdf' }

    reportError(err, { requestId: 'req-1', route: '/sign-in' }, {
      dsn: VALID_DSN,
      environment: 'production',
      fetchImpl: recordingFetch(calls),
    })

    const body = String(calls[0]!.init.body)
    expect(body).not.toContain('someone@example.com')
    expect(body).not.toContain('hunter2')
    expect(body).not.toContain('cv.pdf')
    expect(body).not.toMatch(/"email"|"password"|"resumeUrl"|"user"|"cookie"|"authorization"/i)
  })

  it('never sends the request method, url, headers or body', () => {
    const calls: RecordedCall[] = []

    reportError(new Error('boom'), { requestId: 'req-1', route: '/jobs?query=secret' }, {
      dsn: VALID_DSN,
      environment: 'production',
      fetchImpl: recordingFetch(calls),
    })

    const body = String(calls[0]!.init.body)
    expect(body).not.toMatch(/"headers"|"cookies"|"request"/i)
  })

  it('swallows a transport failure and logs a warning instead of throwing', async () => {
    const { log, calls: warnCalls } = recordingLog()
    const fetchImpl = async (): Promise<Response> => {
      throw new Error('network down')
    }

    expect(() =>
      reportError(new Error('boom'), { requestId: 'req-1' }, {
        dsn: VALID_DSN,
        environment: 'production',
        fetchImpl,
        log,
      }),
    ).not.toThrow()

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(warnCalls).toHaveLength(1)
    expect(warnCalls[0]!.msg.toLowerCase()).toContain('sentry')
  })

  it('warns when Sentry rejects the event instead of throwing', async () => {
    const { log, calls: warnCalls } = recordingLog()
    const fetchImpl = recordingFetch([], () => new Response(null, { status: 401 }))

    reportError(new Error('boom'), { requestId: 'req-1' }, {
      dsn: VALID_DSN,
      environment: 'production',
      fetchImpl,
      log,
    })

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(warnCalls).toHaveLength(1)
  })
})
