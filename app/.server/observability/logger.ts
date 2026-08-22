import { currentRequestId } from './context'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type LogFields = Readonly<Record<string, unknown>>

/**
 * Keys that must never reach a log line, at any depth.
 *
 * Render's log stream is not an audit trail and is not access controlled the
 * way the database is. User ids are uuids and resolve only against the
 * database, so they are safe; everything here identifies a person directly or
 * grants access.
 */
// Lowercased because the lookup below compares against `key.toLowerCase()`.
const FORBIDDEN = new Set([
  'email',
  'password',
  'passwordhash',
  'coverletter',
  'resumeurl',
  'resumekey',
  'token',
  'tokenhash',
  'csrf',
  'cookie',
  'authorization',
])

const MAX_DEPTH = 4

function scrub(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return '[depth]'
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack }
  }
  if (Array.isArray(value)) return value.map((entry) => scrub(entry, depth + 1))
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (FORBIDDEN.has(key.toLowerCase())) continue
      out[key] = scrub(entry, depth + 1)
    }
    return out
  }
  return value
}

export function serialiseLogLine(
  level: LogLevel,
  msg: string,
  fields: LogFields = {},
  at: Date = new Date(),
): string {
  const scrubbed = scrub(fields, 0) as Record<string, unknown>
  const requestId = currentRequestId()
  const envelope = {
    ts: at.toISOString(),
    level,
    msg,
    ...(requestId === undefined ? {} : { requestId }),
    ...scrubbed,
  }

  try {
    return JSON.stringify(envelope)
  } catch {
    return JSON.stringify({ ts: at.toISOString(), level, msg, logError: 'unserialisable fields' })
  }
}

function emit(level: LogLevel, msg: string, fields?: LogFields): void {
  const line = serialiseLogLine(level, msg, fields)
  if (level === 'error' || level === 'warn') process.stderr.write(`${line}\n`)
  else process.stdout.write(`${line}\n`)
}

export const logger = {
  debug: (msg: string, fields?: LogFields) => emit('debug', msg, fields),
  info: (msg: string, fields?: LogFields) => emit('info', msg, fields),
  warn: (msg: string, fields?: LogFields) => emit('warn', msg, fields),
  error: (msg: string, fields?: LogFields) => emit('error', msg, fields),
}
