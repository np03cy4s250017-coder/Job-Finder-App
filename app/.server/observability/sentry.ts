import { randomUUID } from 'node:crypto'

import { getRuntimeEnv } from '../env'
import { logger, type LogFields } from './logger'

// Controller ruling (Task 15): do NOT `npm install @sentry/node`. The spec's
// Global Constraints forbid adding a runtime dependency without justifying
// its cost against a 512 MB instance, and this same spec deliberately picks
// `aws4fetch` over the AWS SDK and plain `fetch` over the Resend SDK for
// exactly that reason. Modern `@sentry/node` is OpenTelemetry-based and would
// become the heaviest thing in this dependency tree — tens of megabytes plus
// auto-instrumentation overhead — to send a handful of events a month against
// a 5,000/month free tier. Everything else in Phase 1 held the "no new
// runtime dependencies" line; this file posts a hand-built envelope to
// Sentry's ingest endpoint with the platform's own `fetch` instead.

export interface ReportContext {
  readonly requestId?: string
  readonly route?: string
}

interface ParsedDsn {
  readonly ingestUrl: string
  readonly authHeader: string
}

interface ReportDeps {
  /** Defaults to `getRuntimeEnv().sentryDsn`. Injectable for tests only. */
  readonly dsn?: string
  /** Defaults to `getRuntimeEnv().nodeEnv`. Injectable for tests only. */
  readonly environment?: string
  /** Defaults to the global `fetch`. Injectable for tests only. */
  readonly fetchImpl?: typeof fetch
  /** Defaults to the app `logger`. Injectable for tests only. */
  readonly log?: { readonly warn: (msg: string, fields?: LogFields) => void }
}

/**
 * Parses a Sentry DSN of the form `https://{publicKey}@{host}/{projectId}`
 * into the ingest URL and auth header needed to POST an envelope by hand.
 * Returns undefined for anything that doesn't match — a missing key, a
 * missing project id, or a string that isn't even a URL.
 */
export function parseDsn(dsn: string): ParsedDsn | undefined {
  let url: URL
  try {
    url = new URL(dsn)
  } catch {
    return undefined
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined

  const publicKey = url.username
  const host = url.host
  const projectId = url.pathname.replace(/^\/+|\/+$/g, '')

  if (publicKey === '' || host === '' || projectId === '' || projectId.includes('/')) {
    return undefined
  }

  return {
    ingestUrl: `https://${host}/api/${projectId}/envelope/`,
    authHeader: `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=devjobs/1.0`,
  }
}

interface StackFrame {
  readonly function?: string
  readonly filename: string
  readonly lineno: number
  readonly colno: number
}

// Matches a Node/V8 stack trace line, e.g.
// "    at Object.<anonymous> (/app/file.ts:10:15)" or "    at /app/file.ts:10:15".
const STACK_LINE = /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/

function parseStackFrames(stack: string | undefined): readonly StackFrame[] {
  if (stack === undefined) return []

  const frames: StackFrame[] = []
  // The first line is "ErrorName: message", not a frame.
  for (const line of stack.split('\n').slice(1)) {
    const match = STACK_LINE.exec(line)
    if (match === null) continue
    const [, fn, filename, lineno, colno] = match
    frames.push({
      ...(fn === undefined || fn === '' ? {} : { function: fn }),
      filename: filename!,
      lineno: Number(lineno),
      colno: Number(colno),
    })
  }

  // V8 stacks list the most recent call first; Sentry wants the crash site
  // last (oldest to newest), so reverse.
  return frames.reverse()
}

function buildEnvelope(error: Error, context: ReportContext | undefined, environment: string): string {
  const eventId = randomUUID().replace(/-/g, '')
  const timestamp = new Date().toISOString()

  const envelopeHeader = { event_id: eventId, sent_at: timestamp }
  const itemHeader = { type: 'event' }
  // Deliberately narrow, chosen by hand rather than turned off with a flag:
  // the error, its stack, the request id, the route and the environment.
  // Never the request method/url/headers/cookies/body, and never a user
  // object — those are exactly the fields `sendDefaultPii` would have sent,
  // and there is no SDK here to opt out of sending them, so we simply never
  // build them into the payload in the first place.
  const event = {
    event_id: eventId,
    timestamp,
    platform: 'node',
    level: 'error',
    environment,
    exception: {
      values: [
        {
          type: error.name,
          value: error.message,
          stacktrace: { frames: parseStackFrames(error.stack) },
        },
      ],
    },
    tags: {
      ...(context?.requestId === undefined ? {} : { requestId: context.requestId }),
      ...(context?.route === undefined ? {} : { route: context.route }),
    },
  }

  return [JSON.stringify(envelopeHeader), JSON.stringify(itemHeader), JSON.stringify(event)].join('\n')
}

/**
 * Reports an unhandled server error to Sentry over plain HTTP. Disabled
 * unless a DSN is configured — with no `SENTRY_DSN`, this returns
 * immediately and production boot never depends on it.
 *
 * Thrown `Response` objects (redirects, 403, 404, 429, ...) are control
 * flow, not failures, and are never reported — that would burn the free
 * tier's 5,000 events/month on ordinary traffic within a day.
 *
 * This never blocks or fails the caller: the POST is fire-and-forget, and
 * every transport failure (network error, non-2xx response, a malformed
 * configured DSN) is caught and logged through the app `logger` at warn
 * level rather than thrown. A Sentry outage must never turn into a
 * user-facing 500.
 */
export function reportError(error: unknown, context?: ReportContext, deps: ReportDeps = {}): void {
  if (error instanceof Response) return

  const dsn = deps.dsn ?? getRuntimeEnv().sentryDsn
  if (dsn === undefined) return

  const log = deps.log ?? logger
  const parsed = parseDsn(dsn)
  if (parsed === undefined) {
    log.warn('SENTRY_DSN is configured but could not be parsed; dropping this error report')
    return
  }

  const environment = deps.environment ?? getRuntimeEnv().nodeEnv
  const fetchImpl = deps.fetchImpl ?? fetch
  const normalisedError = error instanceof Error ? error : new Error(String(error))
  const body = buildEnvelope(normalisedError, context, environment)

  fetchImpl(parsed.ingestUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': parsed.authHeader,
    },
    body,
  })
    .then((response) => {
      if (!response.ok) {
        log.warn('Sentry ingest rejected the error report', { status: response.status })
      }
    })
    .catch((transportError: unknown) => {
      log.warn('Failed to report error to Sentry', { err: transportError })
    })
}
