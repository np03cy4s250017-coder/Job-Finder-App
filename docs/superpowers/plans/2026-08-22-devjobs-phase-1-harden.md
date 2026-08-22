# DevJobs Phase 1 (Harden) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the eight defects that stand between DevJobs and a service that can carry real users, without adding a single product feature.

**Architecture:** Search moves out of JavaScript and into SQLite FTS5, keeping the existing weighted ranking and honest-facet semantics but expressing them as BM25 column weights and grouped SQL counts. Everything else is hardening in place: per-connection foreign key enforcement, a bounded in-process rate limiter checked before Argon2, a nonce-based CSP set in the server entry rather than a route module, production-only session cookie names, structured logging, and two `COUNT(*)`s where two full list queries used to run.

**Tech Stack:** React Router 8 (Framework Mode), React 19, TypeScript 6, Drizzle ORM, libSQL/Turso, SQLite FTS5, Zod 4, Vitest 4, Playwright, oxlint.

**Spec:** `docs/superpowers/specs/2026-08-22-devjobs-production-design.md` — read Phase 1 (sections 1.1 through 1.8) before starting. Every task below cites the spec section it implements.

## Global Constraints

- Node `>=22.22.0`. Do not raise the floor.
- **No new runtime dependency** in this phase. Every task below is implementable with what is already in `package.json`. Adding one requires justifying its cost against a 512 MB instance.
- Module boundaries from `docs/architecture.md` are binding: `app/domain/` imports nothing but standard language APIs — no React, no React Router, no Drizzle, no `node:` server modules. `app/components/` never opens a database connection.
- Migration IDs are immutable after release and forward-only. Add `0002_jobs_fts`; never edit `0001_initial`.
- Never log an email address, password, cover letter, resume URL, or session token. Log user ids.
- Commit format: `<type>: <description>` with types `feat, fix, refactor, docs, test, chore, perf, ci`.
- Work on a branch: `git checkout -b feat/phase-1-harden`.
- After every task: `npm run lint && npm run typecheck && npm test` must be green before committing.

## Task order and why

Tasks 1–5 are small, independent, and touch foundations that later tasks build on. Task 1 goes first because if foreign keys are not enforced, every later test that relies on referential integrity is testing a lie. Task 2 goes second because tasks 6–8 want to log. Tasks 9–14 are the search migration and are ordered so that the application stays green and deployable after each one — in particular Task 12 deliberately leaves the slow facet path in place, and Task 13 removes it.

---

### Task 1: Enforce foreign keys on every connection

Implements spec §1.8.

**Files:**
- Modify: `app/.server/db/client.ts`
- Modify: `app/.server/db/migrate.ts:128`
- Test: `app/.server/db/database.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `createDatabase(options)` unchanged in signature, but the returned handle now has `PRAGMA foreign_keys = ON` applied at construction. Later tasks may rely on FK violations actually throwing.

**Background:** `PRAGMA foreign_keys` is per-connection in SQLite and defaults to off. `migrate.ts:128` sets it once, during migration. Against a local file that happens to stick because the client holds one connection — which is why the current suite passes. Against Turso the client speaks HTTP and does not.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/db/database.test.ts`:

```ts
import { eq } from 'drizzle-orm'

import { applicationEvents, applications, companies, jobs } from './schema'

describe('referential integrity', () => {
  it('rejects a restricted delete on a connection that did not run migrations', async () => {
    const handle = createTestDatabase()
    await initializeDatabase(handle, { seed: 'when-empty' })

    // A second handle over the same file models a fresh pooled connection,
    // which is what every request gets against a remote libSQL server.
    const fresh = createDatabase({ url: handle.url })
    try {
      await expect(
        fresh.db.delete(companies).where(eq(companies.id, DEMO_ACCOUNTS.companyId)),
      ).rejects.toThrow(/FOREIGN KEY/i)
    } finally {
      fresh.close()
      handle.cleanup()
    }
  })

  it('cascades a delete through to dependent rows', async () => {
    const handle = createTestDatabase()
    await initializeDatabase(handle, { seed: 'when-empty' })
    const fresh = createDatabase({ url: handle.url })
    try {
      await fresh.db.delete(jobs).where(eq(jobs.id, 'job-everest-react'))
      const saved = await fresh.db.select().from(applications).where(eq(applications.jobId, 'job-everest-react'))
      expect(saved).toHaveLength(0)
    } finally {
      fresh.close()
      handle.cleanup()
    }
  })
})
```

`createTestDatabase` does not currently expose the URL it built. Add it:

```ts
// app/.server/db/testing.ts
export interface TestDatabase extends DatabaseHandle {
  readonly url: string
  cleanup(): void
}
```

and return `url: pathToFileURL(path).href` alongside the spread handle.

`DatabaseHandle` in `client.ts` also gains `readonly url: string`, returned from `createDatabase`.

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/db/database.test.ts`
Expected: the restricted-delete test FAILS — the delete resolves instead of throwing, because the fresh connection never enabled the pragma.

- [ ] **Step 3: Move the pragma into connection construction**

In `app/.server/db/client.ts`, after `const client = createClient(...)`:

```ts
  // PRAGMA foreign_keys is per connection and defaults to off. Setting it once
  // during migration is not enough: a remote libSQL client does not reuse a
  // single connection, so every statement could otherwise run with referential
  // integrity disabled in production and enabled in local development.
  const ready = client.execute('PRAGMA foreign_keys = ON')
```

Await it before returning by making `createDatabase` return the handle only once the pragma has resolved. The simplest change that keeps every existing caller working is to keep `createDatabase` synchronous and expose the promise:

```ts
export interface DatabaseHandle {
  readonly url: string
  readonly client: Client
  readonly db: Database
  readonly ready: Promise<unknown>
  close(): void
}
```

`initializeDatabase` and `getRuntimeServices` `await handle.ready` before their first statement.

- [ ] **Step 4: Verify against the remote driver shape**

This is the step that matters, and it has two possible outcomes. Run against a real Turso database:

```bash
DATABASE_URL='libsql://<your-db>.turso.io' DATABASE_AUTH_TOKEN='<token>' \
  npx vitest run app/.server/db/database.test.ts
```

- If both tests pass, libSQL is honouring the pragma per connection. Record that in a comment in `client.ts` with the date and the libSQL client version, and move on.
- If the restricted delete still resolves, the pragma is not surviving. Fall back to issuing `PRAGMA foreign_keys = ON` as the first statement inside every `db.transaction()` by wrapping the transaction helper, and add an explicit existence check in `access.ts` for the relationships that matter. Do not leave it unresolved — an unenforced `ON DELETE RESTRICT` is worse than no constraint, because the schema documents a guarantee that does not hold.

- [ ] **Step 5: Remove the now-redundant pragma from migrate.ts**

Delete line 128 of `app/.server/db/migrate.ts`. The connection already has it.

- [ ] **Step 6: Run the full suite**

Run: `npm run lint && npm run typecheck && npm test`
Expected: all green, 42+ tests.

- [ ] **Step 7: Commit**

```bash
git add app/.server/db/
git commit -m "fix: enforce foreign keys on every connection, not only during migration"
```

---

### Task 2: Structured logging with request correlation

Implements spec §1.5.

**Files:**
- Create: `app/.server/observability/logger.ts`
- Create: `app/.server/observability/logger.test.ts`
- Create: `app/.server/observability/context.ts`
- Modify: `app/.server/runtime.ts:55-62`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `serialiseLogLine(level: LogLevel, msg: string, fields: LogFields, at: Date): string`
  - `logger.debug/info/warn/error(msg: string, fields?: LogFields): void`
  - `withRequestId<T>(requestId: string, run: () => T): T`
  - `currentRequestId(): string | undefined`

- [ ] **Step 1: Write the failing test**

Create `app/.server/observability/logger.test.ts`:

```ts
import { describe, expect, it } from 'vitest'

import { serialiseLogLine } from './logger'

const at = new Date('2026-08-22T09:30:00.000Z')

describe('serialiseLogLine', () => {
  it('emits one JSON object per line with the standard envelope', () => {
    const line = serialiseLogLine('info', 'job published', { jobId: 'job-1' }, at)

    expect(JSON.parse(line)).toEqual({
      ts: '2026-08-22T09:30:00.000Z',
      level: 'info',
      msg: 'job published',
      jobId: 'job-1',
    })
    expect(line).not.toContain('\n')
  })

  // This is the test that keeps the no-PII rule true. The pressure to add an
  // email "just for debugging" is constant; this makes it fail loudly.
  it('drops personal data even when a caller passes it explicitly', () => {
    const line = serialiseLogLine(
      'error',
      'sign-in failed',
      {
        userId: 'user-1',
        email: 'someone@example.com',
        password: 'hunter2',
        coverLetter: 'Dear hiring manager',
        resumeUrl: 'https://example.com/cv.pdf',
        token: 'abc',
        nested: { email: 'also@example.com', keep: 1 },
      },
      at,
    )
    const parsed: Record<string, unknown> = JSON.parse(line)

    expect(parsed.userId).toBe('user-1')
    expect(parsed).not.toHaveProperty('email')
    expect(parsed).not.toHaveProperty('password')
    expect(parsed).not.toHaveProperty('coverLetter')
    expect(parsed).not.toHaveProperty('resumeUrl')
    expect(parsed).not.toHaveProperty('token')
    expect(parsed.nested).toEqual({ keep: 1 })
  })

  it('serialises an Error into name, message and stack without losing the envelope', () => {
    const line = serialiseLogLine('error', 'boom', { err: new TypeError('bad') }, at)
    const parsed: { err: { name: string; message: string; stack: string } } = JSON.parse(line)

    expect(parsed.err.name).toBe('TypeError')
    expect(parsed.err.message).toBe('bad')
    expect(typeof parsed.err.stack).toBe('string')
  })

  it('survives a value that cannot be serialised', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic

    expect(() => serialiseLogLine('warn', 'cyclic', { cyclic }, at)).not.toThrow()
  })
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/observability/logger.test.ts`
Expected: FAIL — `Failed to resolve import "./logger"`.

- [ ] **Step 3: Write the logger**

Create `app/.server/observability/logger.ts`:

```ts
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
const FORBIDDEN = new Set([
  'email',
  'password',
  'passwordHash',
  'coverLetter',
  'resumeUrl',
  'resumeKey',
  'token',
  'tokenHash',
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
```

Note `scrub` handles the cyclic case because `JSON.stringify` is wrapped, and the `Error` branch runs before the object branch so a thrown error keeps its stack.

- [ ] **Step 4: Write the request context**

Create `app/.server/observability/context.ts`:

```ts
import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage<string>()

export function withRequestId<T>(requestId: string, run: () => T): T {
  return storage.run(requestId, run)
}

export function currentRequestId(): string | undefined {
  return storage.getStore()
}
```

This keeps service signatures clean — no `requestId` parameter threaded through every call.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run app/.server/observability/logger.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 6: Stop swallowing the readiness error**

`app/.server/runtime.ts:55-62` currently discards the reason the database is unreachable. Replace the catch:

```ts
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
```

- [ ] **Step 7: Run the full suite and commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/.server/observability/ app/.server/runtime.ts
git commit -m "feat: add structured logging with request correlation and PII scrubbing"
```

---

### Task 3: Pin the session cookie name in production

Implements spec §1.4.

**Files:**
- Modify: `app/.server/auth/sessions.ts:107-144`
- Modify: `app/.server/request-auth.ts:14-19,41-43`
- Modify: `app/routes/logout.tsx:19,28`
- Test: `app/.server/request-auth.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `readSessionToken(cookieHeader: string | null, options?: { readonly secure?: boolean }): string | null`
  - `clearSessionCookies(options?: { readonly secure?: boolean }): readonly string[]` — replaces `clearSessionCookie`, returns one value per cookie name
  - `clearedSessionCookieHeaders(request: Request): readonly string[]` — replaces `clearedSessionCookieHeader`

**Background:** `readSessionToken` accepts `devjobs_session` or `__Host-devjobs_session`, returning whichever appears first in the header. Browsers send more specific paths first, so anyone controlling a sibling subdomain can set `devjobs_session=<their own valid token>; Path=/jobs` and the victim silently works inside the attacker's account. The `__Host-` prefix exists to prevent exactly this; accepting the bare name in production discards it.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/request-auth.test.ts`:

```ts
import { clearSessionCookies, readSessionToken } from './auth'

const attacker = 'A'.repeat(43)
const genuine = 'B'.repeat(43)

describe('readSessionToken cookie precedence', () => {
  it('ignores an unprefixed cookie in secure mode even when it comes first', () => {
    const header = `devjobs_session=${attacker}; __Host-devjobs_session=${genuine}`

    expect(readSessionToken(header, { secure: true })).toBe(genuine)
  })

  it('returns null in secure mode when only the unprefixed cookie is present', () => {
    expect(readSessionToken(`devjobs_session=${attacker}`, { secure: true })).toBeNull()
  })

  it('still accepts the unprefixed cookie in development, where __Host- is impossible', () => {
    expect(readSessionToken(`devjobs_session=${genuine}`, { secure: false })).toBe(genuine)
  })
})

describe('clearSessionCookies', () => {
  it('clears both names so an injected cookie cannot survive sign-out', () => {
    const cleared = clearSessionCookies({ secure: true })

    expect(cleared).toHaveLength(2)
    expect(cleared.some((value) => value.startsWith('__Host-devjobs_session='))).toBe(true)
    expect(cleared.some((value) => value.startsWith('devjobs_session='))).toBe(true)
    expect(cleared.every((value) => value.includes('Max-Age=0'))).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/request-auth.test.ts`
Expected: FAIL — the first case returns the attacker token; `clearSessionCookies` is not exported.

- [ ] **Step 3: Implement**

Replace `readSessionToken` in `app/.server/auth/sessions.ts`:

```ts
export function readSessionToken(
  cookieHeader: string | null,
  options: { readonly secure?: boolean } = {},
): string | null {
  if (cookieHeader === null) return null
  const secure = options.secure ?? process.env.NODE_ENV === 'production'

  // Over HTTPS only the __Host- prefixed cookie is trusted. The prefix is what
  // stops a sibling subdomain from writing a session cookie for this origin;
  // accepting the bare name as a fallback would hand that guarantee back.
  const accepted: readonly string[] = secure
    ? [SECURE_SESSION_COOKIE_NAME]
    : [SESSION_COOKIE_NAME, SECURE_SESSION_COOKIE_NAME]

  for (const cookie of cookieHeader.split(';')) {
    const [name, ...value] = cookie.trim().split('=')
    if (name !== undefined && accepted.includes(name)) return value.join('=') || null
  }
  return null
}
```

Replace `clearSessionCookie` with:

```ts
export function clearSessionCookies(
  options: { readonly secure?: boolean } = {},
): readonly string[] {
  const secure = options.secure ?? process.env.NODE_ENV === 'production'
  // Both names are cleared unconditionally. It costs one header and it closes
  // the case where an injected unprefixed cookie would outlive sign-out.
  return [SESSION_COOKIE_NAME, SECURE_SESSION_COOKIE_NAME].map((name) =>
    [
      `${name}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
      ...(secure ? ['Secure'] : []),
    ].join('; '),
  )
}
```

- [ ] **Step 4: Update the callers**

`app/.server/request-auth.ts`:

```ts
export async function getViewer(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request.headers.get('Cookie'), {
    secure: requestUsesSecureCookies(request),
  })
  if (token === null) return null
  const { auth } = await getRuntimeServices()
  return auth.authenticateToken(token)
}

export function clearedSessionCookieHeaders(request: Request): readonly string[] {
  return clearSessionCookies({ secure: requestUsesSecureCookies(request) })
}
```

`app/routes/logout.tsx` — line 19 gains the option, and the redirect appends one header per cookie:

```ts
  const token = readSessionToken(request.headers.get('Cookie'), {
    secure: requestUsesSecureCookies(request),
  })
  ...
  const headers = new Headers()
  for (const cookie of clearedSessionCookieHeaders(request)) headers.append('Set-Cookie', cookie)
  return redirect('/jobs', { status: 303, headers })
```

`requestUsesSecureCookies` is exported from `app/.server/security/cookies.ts`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run app/.server/request-auth.test.ts`
Expected: PASS.

- [ ] **Step 6: Run the whole suite and the E2E pass**

Run: `npm run lint && npm run typecheck && npm test && npm run test:e2e:reset && npm run test:e2e`
Expected: green. E2E runs over HTTP so it exercises the development branch; that is intentional coverage of the fallback.

- [ ] **Step 7: Commit**

```bash
git add app/.server/auth/sessions.ts app/.server/request-auth.ts app/routes/logout.tsx app/.server/request-auth.test.ts
git commit -m "fix: accept only the __Host- session cookie over HTTPS and clear both names on sign-out"
```

**Deployment note for the release that carries this:** every existing session is invalidated once. That is free today and a support incident after launch, which is why it is in phase 1.

---

### Task 4: Correct the concurrent session cap

Implements spec §1.7.

**Files:**
- Modify: `app/.server/auth/sessions.ts:146-161`
- Modify: `app/.server/auth/service.ts:130-134`
- Test: `app/.server/auth/service.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `limitConcurrentSessions(db: Database, userId: string, keep: number, now?: Date): Promise<void>` — now takes a clock and is called *after* session creation.

**Background:** three defects. It is called before `createSession`, so the effective cap is five rather than four. It counts already-expired rows toward the cap. It issues one `DELETE` per removed row, which is N network round trips against Turso.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/auth/service.test.ts`:

```ts
import { sessions } from '../db/schema'
import { eq } from 'drizzle-orm'

it('keeps at most four live sessions per user, counting the one just created', async () => {
  const auth = createAuthService(handle.db)
  await auth.registerCandidate({
    email: 'cap@devjobs.local',
    name: 'Cap Tester',
    password: 'Candidate!2026',
  })

  for (let attempt = 0; attempt < 6; attempt += 1) {
    await auth.login({ email: 'cap@devjobs.local', password: 'Candidate!2026' })
  }

  const rows = await handle.db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(users.email, 'cap@devjobs.local'))

  expect(rows).toHaveLength(4)
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/auth/service.test.ts`
Expected: FAIL — receives 5, expected 4.

- [ ] **Step 3: Implement**

Replace `limitConcurrentSessions` in `app/.server/auth/sessions.ts`:

```ts
import { and, eq, gt, inArray, lt } from 'drizzle-orm'

export async function limitConcurrentSessions(
  db: Database,
  userId: string,
  keep: number,
  now: Date = new Date(),
): Promise<void> {
  const live = await db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now.getTime())))
    .orderBy(sessions.lastSeenAt)

  const stale = live.slice(0, Math.max(0, live.length - keep)).map(({ tokenHash }) => tokenHash)
  if (stale.length === 0) return

  // One statement, not one per row: each round trip to a remote libSQL server
  // costs more than the delete itself.
  await db.delete(sessions).where(inArray(sessions.tokenHash, stale))
}
```

- [ ] **Step 4: Call it after creation, not before**

In `app/.server/auth/service.ts`, replace lines 130-134:

```ts
      const session = await createSession(db, user.id, {
        now: now(),
        ttlMs: options.sessionTtlMs,
      })
      // After creation, so the new session counts toward the cap rather than
      // pushing the total to keep + 1.
      await limitConcurrentSessions(db, user.id, 4, now())
      return { user: publicUser(user), session }
```

- [ ] **Step 5: Run the test**

Run: `npx vitest run app/.server/auth/service.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/.server/auth/
git commit -m "fix: cap live sessions at four, ignore expired rows, delete in one statement"
```

---

### Task 5: Count badges instead of listing them

Implements spec §1.6.

**Files:**
- Modify: `app/.server/services/saved-jobs.ts`
- Modify: `app/.server/services/applications.ts`
- Modify: `app/root.tsx:29-42`
- Test: `app/.server/services/services.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `SavedJobsService.countFor(candidateId: string): Promise<number>`
  - `CandidateApplicationService.countActiveFor(candidateId: string): Promise<number>`

**Background:** the root loader runs on every request. For a signed-in candidate it calls `savedJobs.list()` and `applications.list()` — and the latter joins jobs and companies and returns whole rows — to render two integers in the navigation.

- [ ] **Step 1: Write the failing test**

Append to the `public jobs and saves` describe block in `app/.server/services/services.test.ts`:

```ts
  it('counts saved jobs and active applications without loading their rows', async () => {
    const saved = createSavedJobsService(handle.db)
    const candidate = createCandidateApplicationService(handle.db)

    expect(await saved.countFor(DEMO_ACCOUNTS.candidate.id)).toBe(
      (await saved.list(DEMO_ACCOUNTS.candidate.id)).length,
    )

    const active = await candidate.countActiveFor(DEMO_ACCOUNTS.candidate.id)
    const listed = (await candidate.list(DEMO_ACCOUNTS.candidate.id)).filter(
      ({ status }) => !['hired', 'rejected', 'withdrawn'].includes(status),
    ).length
    expect(active).toBe(listed)
  })
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/services/services.test.ts`
Expected: FAIL — `saved.countFor is not a function`.

- [ ] **Step 3: Implement the counts**

Add to `SavedJobsService` in `app/.server/services/saved-jobs.ts`:

```ts
import { and, count, desc, eq } from 'drizzle-orm'

    async countFor(candidateId) {
      const rows = await db
        .select({ total: count() })
        .from(savedJobs)
        .where(eq(savedJobs.userId, candidateId))
      return rows[0]?.total ?? 0
    },
```

Add to `CandidateApplicationService` in `app/.server/services/applications.ts`:

```ts
import { and, count, desc, eq, notInArray } from 'drizzle-orm'

const CLOSED_STATUSES = ['hired', 'rejected', 'withdrawn'] as const

    async countActiveFor(candidateId) {
      const rows = await db
        .select({ total: count() })
        .from(applications)
        .where(
          and(
            eq(applications.candidateId, candidateId),
            notInArray(applications.status, CLOSED_STATUSES),
          ),
        )
      return rows[0]?.total ?? 0
    },
```

Neither calls `requireCandidate`. They are read-only counts scoped to the caller's own id by the `WHERE` clause, and the root loader already knows the viewer's role — adding a role round trip to every page view would undo the saving. Note that in a comment.

- [ ] **Step 4: Use them in the root loader**

Replace `app/root.tsx:29-42`:

```ts
  let savedCount = 0
  let applicationCount = 0

  if (viewer?.role === 'candidate') {
    const { savedJobs, applications } = await getRuntimeServices()
    ;[savedCount, applicationCount] = await Promise.all([
      savedJobs.countFor(viewer.id),
      applications.countActiveFor(viewer.id),
    ])
  }
```

- [ ] **Step 5: Run the tests and commit**

```bash
npx vitest run app/.server/services/services.test.ts
npm run lint && npm run typecheck && npm test
git add app/.server/services/ app/root.tsx
git commit -m "perf: count nav badges with COUNT(*) instead of two full list queries"
```

---

### Task 6: Bounded sliding-window rate limiter

Implements spec §1.2, first half.

**Files:**
- Create: `app/.server/security/rate-limit.ts`
- Create: `app/.server/security/rate-limit.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `createRateLimiter(options: { readonly maxKeys?: number }): RateLimiter`
  - `RateLimiter.check(bucket: BucketName, identifier: string, now?: Date): RateLimitVerdict`
  - `type RateLimitVerdict = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number }`
  - `BUCKETS: Readonly<Record<BucketName, { readonly limit: number; readonly windowMs: number }>>`
  - `type BucketName = 'signin' | 'signin-ip' | 'register' | 'apply' | 'save-job' | 'global'`

**Background:** nothing is throttled today. This matters more than usual because Argon2id runs at 19 MiB (`app/.server/auth/password.ts:10`), so about a hundred concurrent sign-in attempts is roughly two gigabytes of hashing memory on a 512 MB instance.

This is in-process. On one instance that is correct; it does not survive a restart and will not work on two. Both facts belong in a comment at the top of the file, along with the upgrade path (a Turso counter table, or Upstash's free Redis tier).

- [ ] **Step 1: Write the failing test**

Create `app/.server/security/rate-limit.test.ts`:

```ts
import { describe, expect, it } from 'vitest'

import { createRateLimiter } from './rate-limit'

const base = new Date('2026-08-22T10:00:00Z')
const at = (offsetMs: number): Date => new Date(base.getTime() + offsetMs)

describe('createRateLimiter', () => {
  it('allows exactly the bucket limit and rejects the next attempt', () => {
    const limiter = createRateLimiter({})

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check('signin', 'ip:1|a@b.c', at(attempt * 1_000)).allowed).toBe(true)
    }

    const rejected = limiter.check('signin', 'ip:1|a@b.c', at(5_000))
    expect(rejected.allowed).toBe(false)
    if (!rejected.allowed) expect(rejected.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('reports how long the caller must wait, rounded up to whole seconds', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    const rejected = limiter.check('signin', 'k', at(60_000))
    expect(rejected.allowed).toBe(false)
    // 15 minute window, five attempts at t=0, so the window frees at t=900s.
    if (!rejected.allowed) expect(rejected.retryAfterSeconds).toBe(840)
  })

  it('frees the window once the oldest attempt falls outside it', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    expect(limiter.check('signin', 'k', at(15 * 60_000 + 1)).allowed).toBe(true)
  })

  it('keeps buckets independent', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    expect(limiter.check('register', 'k', at(0)).allowed).toBe(true)
  })

  // Without this bound the limiter is itself a memory-exhaustion vector: the
  // key space is client-controlled.
  it('evicts the least recently used key rather than growing without limit', () => {
    const limiter = createRateLimiter({ maxKeys: 2 })

    limiter.check('signin', 'a', at(0))
    limiter.check('signin', 'b', at(1_000))
    limiter.check('signin', 'c', at(2_000))

    expect(limiter.size()).toBe(2)
    // 'a' was evicted, so it starts a fresh window.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check('signin', 'a', at(3_000)).allowed).toBe(true)
    }
  })
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/security/rate-limit.test.ts`
Expected: FAIL — `Failed to resolve import "./rate-limit"`.

- [ ] **Step 3: Implement**

Create `app/.server/security/rate-limit.ts`:

```ts
/**
 * In-process sliding-window rate limiting.
 *
 * This is correct for a single instance and costs nothing. It does not survive
 * a restart, and it will not work once a second instance exists — each process
 * would enforce its own share of the limit. The upgrade path is a counter table
 * in libSQL or a shared Redis; do not scale out before taking it.
 */

export type BucketName = 'signin' | 'signin-ip' | 'register' | 'apply' | 'save-job' | 'global'

export const BUCKETS: Readonly<Record<BucketName, { readonly limit: number; readonly windowMs: number }>> =
  Object.freeze({
    signin: { limit: 5, windowMs: 15 * 60_000 },
    'signin-ip': { limit: 20, windowMs: 15 * 60_000 },
    register: { limit: 3, windowMs: 60 * 60_000 },
    apply: { limit: 10, windowMs: 60 * 60_000 },
    'save-job': { limit: 60, windowMs: 60_000 },
    global: { limit: 300, windowMs: 60_000 },
  })

export type RateLimitVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number }

export interface RateLimiter {
  check(bucket: BucketName, identifier: string, now?: Date): RateLimitVerdict
  size(): number
}

const DEFAULT_MAX_KEYS = 20_000

export function createRateLimiter(options: { readonly maxKeys?: number } = {}): RateLimiter {
  const maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS
  // Map preserves insertion order, so re-inserting on touch gives LRU for free.
  const windows = new Map<string, number[]>()

  return {
    check(bucket, identifier, now = new Date()) {
      const { limit, windowMs } = BUCKETS[bucket]
      const at = now.getTime()
      const key = `${bucket}:${identifier}`
      const cutoff = at - windowMs

      const previous = windows.get(key) ?? []
      const recent = previous.filter((stamp) => stamp > cutoff)

      if (recent.length >= limit) {
        windows.delete(key)
        windows.set(key, recent)
        const oldest = recent[0] ?? at
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - at) / 1_000)),
        }
      }

      recent.push(at)
      windows.delete(key)
      windows.set(key, recent)

      while (windows.size > maxKeys) {
        const oldestKey = windows.keys().next().value
        if (oldestKey === undefined) break
        windows.delete(oldestKey)
      }

      return { allowed: true }
    },

    size: () => windows.size,
  }
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run app/.server/security/rate-limit.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/.server/security/rate-limit.ts app/.server/security/rate-limit.test.ts
git commit -m "feat: add bounded in-process sliding-window rate limiter"
```

---

### Task 7: Wire the limiter into the mutating routes

Implements spec §1.2, second half.

**Files:**
- Create: `app/.server/security/request-limit.ts`
- Create: `app/.server/security/request-limit.test.ts`
- Modify: `app/routes/sign-in.tsx:25-55`
- Modify: `app/routes/register.tsx` (its `action`)
- Modify: `app/routes/apply.tsx` (its `action`)
- Modify: `app/routes/save-job.ts:23-56`

**Interfaces:**
- Consumes: `createRateLimiter`, `BucketName`, `RateLimitVerdict` from Task 6; `logger` from Task 2.
- Produces:
  - `clientIp(request: Request): string`
  - `enforceRateLimit(request: Request, bucket: BucketName, identifier?: string): void` — throws a `Response` with status 429 when the limit is exceeded.

- [ ] **Step 1: Write the failing test**

Create `app/.server/security/request-limit.test.ts`:

```ts
import { describe, expect, it } from 'vitest'

import { clientIp } from './request-limit'

describe('clientIp', () => {
  it('takes the first entry of X-Forwarded-For, which the platform proxy sets', () => {
    const request = new Request('https://devjobs.test/sign-in', {
      headers: { 'X-Forwarded-For': '203.0.113.5, 10.0.0.1, 10.0.0.2' },
    })

    expect(clientIp(request)).toBe('203.0.113.5')
  })

  it('falls back to a constant when the header is absent, rather than to a per-request value', () => {
    const request = new Request('https://devjobs.test/sign-in')

    // A unique fallback per request would make every attacker their own bucket
    // and disable the limiter entirely.
    expect(clientIp(request)).toBe('unknown')
  })
})
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx vitest run app/.server/security/request-limit.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Create `app/.server/security/request-limit.ts`:

```ts
import { logger } from '../observability/logger'
import { createRateLimiter, type BucketName } from './rate-limit'

const limiter = createRateLimiter({})

/**
 * X-Forwarded-For is attacker-controlled in general. It is trusted here only
 * because Render's proxy sets it and strips any inbound value. If this is ever
 * deployed behind a different proxy, or none, revisit this function first.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('X-Forwarded-For')
  const first = forwarded?.split(',')[0]?.trim()
  return first !== undefined && first !== '' ? first : 'unknown'
}

export function enforceRateLimit(
  request: Request,
  bucket: BucketName,
  identifier: string = clientIp(request),
): void {
  const verdict = limiter.check(bucket, identifier)
  if (verdict.allowed) return

  logger.warn('rate limit exceeded', { bucket, route: new URL(request.url).pathname })
  throw new Response('Too many requests. Please wait and try again.', {
    status: 429,
    headers: { 'Retry-After': String(verdict.retryAfterSeconds) },
  })
}
```

The identifier never contains an email address in plain text where it could be logged — `logger.warn` above deliberately logs the bucket and route, not the identifier.

- [ ] **Step 4: Guard sign-in before the Argon2 call**

In `app/routes/sign-in.tsx`, inside `action`, immediately after `requireValidCsrf` and **before** `getRuntimeServices()`:

```ts
  const email = typeof formData.get('email') === 'string'
    ? String(formData.get('email')).trim().toLocaleLowerCase('en-US')
    : ''
  enforceRateLimit(request, 'signin-ip')
  enforceRateLimit(request, 'signin', `${clientIp(request)}|${email}`)
```

Placement is the whole point: after the limit is hit, `auth.login` must never run, or the Argon2 memory cost is still paid.

- [ ] **Step 5: Guard the other three routes**

`app/routes/register.tsx`, after CSRF validation:

```ts
  enforceRateLimit(request, 'register')
```

`app/routes/apply.tsx`, after CSRF validation and after the viewer is known:

```ts
  enforceRateLimit(request, 'apply', viewer.id)
```

`app/routes/save-job.ts:31`, after the `viewer === null` redirect and the role check:

```ts
  enforceRateLimit(request, 'save-job', viewer.id)
```

- [ ] **Step 6: Add an end-to-end proof**

Create `e2e/rate-limit.spec.ts`:

```ts
import { expect, test } from '@playwright/test'

test('the sixth sign-in attempt is rejected before any password is checked', async ({ request }) => {
  const attempt = async () =>
    request.post('/sign-in', {
      form: { email: 'nobody@devjobs.local', password: 'WrongPassword!1', csrf: 'x' },
      maxRedirects: 0,
      failOnStatusCode: false,
    })

  const statuses: number[] = []
  for (let index = 0; index < 6; index += 1) statuses.push((await attempt()).status())

  expect(statuses.at(-1)).toBe(429)
})
```

The first five return 403 because the CSRF token is invalid, which is fine — the assertion is that the sixth is refused by the limiter rather than reaching the credential path.

- [ ] **Step 7: Run everything and commit**

```bash
npm run lint && npm run typecheck && npm test
npm run test:e2e:reset && npm run test:e2e
git add app/.server/security/request-limit.ts app/.server/security/request-limit.test.ts app/routes/ e2e/rate-limit.spec.ts
git commit -m "feat: rate limit sign-in, registration, applications and saves"
```

---

### Task 8: A real Content Security Policy, set in the server entry

Implements spec §1.3.

**Files:**
- Create: `app/entry.server.tsx` (via `npx react-router reveal`)
- Create: `app/nonce.ts`
- Modify: `app/root.tsx:61-72,87-107`
- Test: `e2e/security-headers.spec.ts`

**Interfaces:**
- Consumes: `withRequestId` from Task 2.
- Produces: `NonceContext` (a React context carrying the per-request nonce) and `useNonce(): string`.

**Background:** `root.tsx:63` sets `object-src`, `base-uri`, `frame-ancestors` and `form-action` — every directive except the ones that stop cross-site scripting. There is no `default-src`, no `script-src`, no `img-src`, while `companyLogoUrl` is employer-controlled and rendered. There is also no `Strict-Transport-Security`.

Beyond the missing directives there is a structural problem: `headers()` is exported only from the root route. React Router walks up to the nearest ancestor that exports `headers`, so it works today, but the first child route that exports its own silently drops the policy from that page with no test failing. Moving the headers to the server entry makes them unskippable.

- [ ] **Step 1: Write the failing test**

Create `e2e/security-headers.spec.ts`:

```ts
import { expect, test } from '@playwright/test'

const REQUIRED = [
  "default-src 'self'",
  "script-src 'self' 'nonce-",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
]

// Error and 404 responses are included deliberately: they are exactly the paths
// where header logic gets skipped.
for (const path of ['/jobs', '/sign-in', '/definitely-not-a-real-page']) {
  test(`sends a complete CSP on ${path}`, async ({ request }) => {
    const response = await request.get(path, { failOnStatusCode: false })
    const csp = response.headers()['content-security-policy'] ?? ''

    for (const directive of REQUIRED) expect(csp).toContain(directive)
    expect(response.headers()['strict-transport-security']).toBeTruthy()
  })
}

test('hydrates with no CSP violation in the console', async ({ page }) => {
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })

  await page.goto('/jobs')
  await page.waitForLoadState('networkidle')

  expect(violations).toEqual([])
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test:e2e:reset && npx playwright test e2e/security-headers.spec.ts`
Expected: FAIL — no `default-src`, no `script-src`, no HSTS.

- [ ] **Step 3: Reveal the server entry**

Run: `npx react-router reveal`

This generates `app/entry.server.tsx` and `app/entry.client.tsx` from React Router's defaults. Read the generated `entry.server.tsx` before editing — its exact shape depends on the installed version, and the edits below describe what to change rather than the whole file.

- [ ] **Step 4: Create the nonce context**

Create `app/nonce.ts`:

```ts
import { createContext, useContext } from 'react'

// Empty string on the client: the markup already carries the nonce the server
// issued, and React does not need to re-emit it during hydration.
const NonceContext = createContext<string>('')

export const NonceProvider = NonceContext.Provider

export function useNonce(): string {
  return useContext(NonceContext)
}
```

- [ ] **Step 5: Generate the nonce and set the headers in the entry**

In `app/entry.server.tsx`:

```tsx
import { randomBytes, randomUUID } from 'node:crypto'

import { NonceProvider } from './nonce'
import { withRequestId } from './.server/observability/context'

function securityHeaders(nonce: string): Record<string, string> {
  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
      "style-src 'self'",
      // Deliberately loose for one phase only: company logos are still
      // arbitrary URLs. Phase 4 moves them to R2 and this tightens to
      // "'self' https://<r2-domain>".
      "img-src 'self' https: data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; '),
    // No `preload` yet — that is difficult to reverse and should wait until
    // the production domain is settled.
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }
}
```

In the request handler the reveal generated, before rendering:

```tsx
  const nonce = randomBytes(16).toString('base64')
  for (const [name, value] of Object.entries(securityHeaders(nonce))) {
    responseHeaders.set(name, value)
  }
```

Wrap the rendered tree so the nonce reaches `Layout`, and pass it to the stream so React Router's own inline hydration script carries it:

```tsx
  renderToPipeableStream(
    <NonceProvider value={nonce}>
      <ServerRouter context={routerContext} url={request.url} />
    </NonceProvider>,
    { nonce, onShellReady() { /* as generated */ } },
  )
```

Wrap the whole handler body in `withRequestId(randomUUID(), () => { ... })` so every log line from this request is correlated.

Apply the same header block to whatever error-response path the generated entry contains, and to `handleError` if present. The 404 assertion in Step 1 covers this.

- [ ] **Step 6: Use the nonce in the document**

In `app/root.tsx`, `Layout`:

```tsx
export function Layout({ children }: { readonly children: ReactNode }) {
  const nonce = useNonce()
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#116466" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  )
}
```

Delete the `headers` export from `app/root.tsx` entirely — the entry owns security headers now. Keep the loader's `Cache-Control` and `Vary`, which are per-response and belong there.

- [ ] **Step 7: Run it**

```bash
npm run build
npm run test:e2e:reset && npx playwright test e2e/security-headers.spec.ts
```
Expected: PASS. If hydration breaks with a CSP error in the console, the nonce is not reaching `<Scripts>`; check that `NonceProvider` wraps `ServerRouter` and not the other way round.

- [ ] **Step 8: Run the full E2E suite and commit**

```bash
npm run lint && npm run typecheck && npm test
npm run test:e2e
git add app/entry.server.tsx app/entry.client.tsx app/nonce.ts app/root.tsx e2e/security-headers.spec.ts
git commit -m "feat: enforce a nonce-based CSP and HSTS from the server entry"
```

---

### Task 9: Build a safe FTS5 MATCH expression

Implements spec §1.1, sanitisation.

**Files:**
- Modify: `app/domain/search.ts`
- Test: `app/domain/search.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `toFtsMatchExpression(query: string): string | null`

**Background:** FTS5's query language has operators — `AND OR NOT NEAR " * ( ) :` — so raw input like `c++` or a lone double quote raises a *syntax error*, not a bad result. Every later search task depends on this function, and it is pure, so it is tested first and hardest.

`app/domain/search.ts` is a domain module: no imports outside standard language APIs.

- [ ] **Step 1: Write the failing test**

Append to `app/domain/search.test.ts`:

```ts
import { toFtsMatchExpression } from './search'

describe('toFtsMatchExpression', () => {
  it('quotes each term and makes it a prefix match', () => {
    expect(toFtsMatchExpression('react senior')).toBe('"react"* AND "senior"*')
  })

  it('collapses whitespace and lowercases', () => {
    expect(toFtsMatchExpression('  React   SENIOR ')).toBe('"react"* AND "senior"*')
  })

  it('returns null when nothing searchable survives', () => {
    expect(toFtsMatchExpression('')).toBeNull()
    expect(toFtsMatchExpression('   ')).toBeNull()
    expect(toFtsMatchExpression('"')).toBeNull()
    expect(toFtsMatchExpression('!!! ***')).toBeNull()
  })

  it('strips punctuation rather than letting it reach the parser', () => {
    expect(toFtsMatchExpression('c++')).toBe('"c"*')
    expect(toFtsMatchExpression('node.js')).toBe('"node"* AND "js"*')
  })

  it('treats FTS operators as ordinary terms', () => {
    // Without this, a user searching for "react or vue" would get an OR query.
    expect(toFtsMatchExpression('react OR vue')).toBe('"react"* AND "or"* AND "vue"*')
    expect(toFtsMatchExpression('a NEAR b')).toBe('"a"* AND "near"* AND "b"*')
  })

  it('cannot be used to inject a quote', () => {
    const expression = toFtsMatchExpression('react" OR title:"admin')
    expect(expression).not.toBeNull()
    // Every double quote in the output is one we added, in pairs.
    expect((expression ?? '').split('"').length % 2).toBe(1)
  })

  it('caps term count and term length', () => {
    const many = toFtsMatchExpression(Array.from({ length: 20 }, (_, i) => `t${i}`).join(' '))
    expect((many ?? '').split(' AND ')).toHaveLength(10)

    const long = toFtsMatchExpression('a'.repeat(80))
    expect(long).toBe(`"${'a'.repeat(32)}"*`)
  })

  it('deduplicates repeated terms', () => {
    expect(toFtsMatchExpression('react react')).toBe('"react"*')
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run app/domain/search.test.ts`
Expected: FAIL — `toFtsMatchExpression is not a function`.

- [ ] **Step 3: Implement**

Add to `app/domain/search.ts`:

```ts
const MAX_TERMS = 10
const MAX_TERM_LENGTH = 32

/**
 * Build a safe FTS5 MATCH expression from untrusted input.
 *
 * FTS5's MATCH argument is a query language, not a string: an unbalanced quote
 * or a bare `*` is a syntax error that surfaces as a 500, and `OR` / `NEAR` /
 * `column:` would let a visitor rewrite the query. Every term here is reduced
 * to alphanumerics, so nothing the user types can reach the parser as syntax.
 *
 * Returns null when nothing searchable survives; callers treat that as "no text
 * filter", not as "no results".
 */
export function toFtsMatchExpression(query: string): string | null {
  const terms = [
    ...new Set(
      normalise(query)
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .map((term) => term.slice(0, MAX_TERM_LENGTH)),
    ),
  ].slice(0, MAX_TERMS)

  if (terms.length === 0) return null
  return terms.map((term) => `"${term}"*`).join(' AND ')
}
```

`normalise` already exists in this file (`search.ts:21`) and lowercases and trims.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run app/domain/search.test.ts`
Expected: PASS, including the existing `rankJobs` tests.

- [ ] **Step 5: Commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/domain/search.ts app/domain/search.test.ts
git commit -m "feat: build a safe FTS5 match expression from untrusted search input"
```

---

### Task 10: FTS5 table, schema binding, and index maintenance

Implements spec §1.1, index.

**Files:**
- Modify: `app/.server/db/migrate.ts` (append migration `0002_jobs_fts`)
- Modify: `app/.server/db/schema.ts` (declare the virtual table for querying)
- Create: `app/.server/db/fts.ts`
- Create: `app/.server/db/fts.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `jobsFts` — Drizzle table binding for `jobs_fts`
  - `indexJob(db: Database, job: IndexableJob): Promise<void>`
  - `removeJobFromIndex(db: Database, jobId: string): Promise<void>`
  - `reindexCompanyJobs(db: Database, companyId: string): Promise<number>`
  - `reindexJobs(db: Database): Promise<number>`
  - `ftsIsConsistent(db: Database): Promise<boolean>`
  - `interface IndexableJob { readonly id: string; readonly title: string; readonly tags: readonly string[]; readonly companyName: string; readonly location: string; readonly summary: string; readonly description: string }`

**Design note:** the index is maintained in the service layer, inside the same transaction as the job write — not in SQL triggers. `tags` is a JSON array column, and flattening it in a trigger means nested `replace()` calls doing string surgery on JSON, which breaks silently. The cost of that choice is that an out-of-band write desynchronises the index, which is what `ftsIsConsistent` and `reindexJobs` are for.

- [ ] **Step 1: Write the failing test**

Create `app/.server/db/fts.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'

import { initializeDatabase } from './index'
import { jobs } from './schema'
import { createTestDatabase } from './testing'
import { ftsIsConsistent, indexJob, reindexJobs, removeJobFromIndex } from './fts'

const handle = createTestDatabase()

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'when-empty' })
})

afterAll(() => handle.cleanup())

async function matches(expression: string): Promise<readonly string[]> {
  const rows = await handle.db.all<{ job_id: string }>(
    sql`SELECT job_id FROM jobs_fts WHERE jobs_fts MATCH ${expression} ORDER BY job_id`,
  )
  return rows.map((row) => row.job_id)
}

describe('jobs_fts', () => {
  it('indexes every seeded job exactly once', async () => {
    const [{ total }] = await handle.db.all<{ total: number }>(
      sql`SELECT COUNT(*) AS total FROM jobs_fts`,
    )
    const [{ expected }] = await handle.db.all<{ expected: number }>(
      sql`SELECT COUNT(*) AS expected FROM jobs`,
    )

    expect(total).toBe(expected)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })

  it('finds a job by a tag and by a word in its title', async () => {
    expect(await matches('"react"*')).toContain('job-everest-react')
  })

  it('replaces rather than duplicates when the same job is indexed twice', async () => {
    const job = {
      id: 'fts-dupe',
      title: 'Kathmandu Rust Engineer',
      tags: ['Rust', 'Systems'],
      companyName: 'Everest Systems',
      location: 'Kathmandu, Nepal',
      summary: 'Write systems software.',
      description: 'Build low level services.',
    }
    await indexJob(handle.db, job)
    await indexJob(handle.db, { ...job, title: 'Pokhara Rust Engineer' })

    const rows = await handle.db.all<{ title: string }>(
      sql`SELECT title FROM jobs_fts WHERE job_id = 'fts-dupe'`,
    )
    expect(rows).toEqual([{ title: 'Pokhara Rust Engineer' }])
  })

  it('removes a job from the index', async () => {
    await removeJobFromIndex(handle.db, 'fts-dupe')
    expect(await matches('"pokhara"*')).not.toContain('fts-dupe')
  })

  it('rebuilds from scratch idempotently', async () => {
    const first = await reindexJobs(handle.db)
    const second = await reindexJobs(handle.db)

    expect(first).toBe(second)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })

  it('detects a desynchronised index', async () => {
    await handle.db.run(sql`DELETE FROM jobs_fts WHERE job_id = 'job-everest-react'`)
    expect(await ftsIsConsistent(handle.db)).toBe(false)
    await reindexJobs(handle.db)
    expect(await ftsIsConsistent(handle.db)).toBe(true)
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run app/.server/db/fts.test.ts`
Expected: FAIL — `no such table: jobs_fts`.

- [ ] **Step 3: Add the migration**

Append to `MIGRATIONS` in `app/.server/db/migrate.ts`, after `0001_initial`:

```ts
  {
    id: '0002_jobs_fts',
    statements: [
      `CREATE VIRTUAL TABLE IF NOT EXISTS jobs_fts USING fts5(
        job_id UNINDEXED,
        title,
        tags,
        company,
        location,
        summary,
        description,
        tokenize = 'unicode61 remove_diacritics 2',
        prefix = '2 3'
      )`,
      `CREATE INDEX IF NOT EXISTS jobs_facet_idx
        ON jobs(status, expires_at, type, level, work_mode, salary_min_npr)`,
    ],
  },
```

A standalone FTS5 table is used rather than an external-content one: `jobs.id` is a TEXT uuid, external content wants an integer rowid, and the coupling buys nothing at this data size.

- [ ] **Step 4: Declare the virtual table for querying**

Append to `app/.server/db/schema.ts`:

```ts
/**
 * Query binding for the FTS5 virtual table created in migrate.ts (0002).
 *
 * Drizzle cannot create a virtual table, and drizzle-kit is not used in this
 * project — migrations are hand written. This declaration exists only so joins
 * and selects against jobs_fts are typed. MATCH and bm25() still need raw sql.
 */
export const jobsFts = sqliteTable('jobs_fts', {
  jobId: text('job_id').notNull(),
  title: text('title').notNull(),
  tags: text('tags').notNull(),
  company: text('company').notNull(),
  location: text('location').notNull(),
  summary: text('summary').notNull(),
  description: text('description').notNull(),
})
```

- [ ] **Step 5: Write the index module**

Create `app/.server/db/fts.ts`:

```ts
import { eq, sql } from 'drizzle-orm'

import type { Database } from './client'
import { companies, jobs } from './schema'

export interface IndexableJob {
  readonly id: string
  readonly title: string
  readonly tags: readonly string[]
  readonly companyName: string
  readonly location: string
  readonly summary: string
  readonly description: string
}

export async function indexJob(db: Database, job: IndexableJob): Promise<void> {
  await db.run(sql`DELETE FROM jobs_fts WHERE job_id = ${job.id}`)
  await db.run(sql`
    INSERT INTO jobs_fts (job_id, title, tags, company, location, summary, description)
    VALUES (
      ${job.id},
      ${job.title},
      ${job.tags.join(' ')},
      ${job.companyName},
      ${job.location},
      ${job.summary},
      ${job.description}
    )
  `)
}

export async function removeJobFromIndex(db: Database, jobId: string): Promise<void> {
  await db.run(sql`DELETE FROM jobs_fts WHERE job_id = ${jobId}`)
}

async function indexable(db: Database, where?: ReturnType<typeof eq>): Promise<readonly IndexableJob[]> {
  const base = db
    .select({ job: jobs, companyName: companies.name })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
  const rows = await (where === undefined ? base : base.where(where))

  return rows.map(({ job, companyName }) => ({
    id: job.id,
    title: job.title,
    tags: job.tags,
    companyName,
    location: job.location,
    summary: job.summary,
    description: job.description,
  }))
}

/** Re-index one company's jobs. Call this whenever a company is renamed. */
export async function reindexCompanyJobs(db: Database, companyId: string): Promise<number> {
  const rows = await indexable(db, eq(jobs.companyId, companyId))
  for (const job of rows) await indexJob(db, job)
  return rows.length
}

export async function reindexJobs(db: Database): Promise<number> {
  await db.run(sql`DELETE FROM jobs_fts`)
  const rows = await indexable(db)
  for (const job of rows) await indexJob(db, job)
  return rows.length
}

/**
 * Cheap drift check for the nightly maintenance job: the index is maintained in
 * application code, so an out-of-band write can desynchronise it.
 */
export async function ftsIsConsistent(db: Database): Promise<boolean> {
  const [indexed] = await db.all<{ total: number }>(sql`SELECT COUNT(*) AS total FROM jobs_fts`)
  const [stored] = await db.all<{ total: number }>(sql`SELECT COUNT(*) AS total FROM jobs`)
  return indexed?.total === stored?.total
}
```

- [ ] **Step 6: Populate the index on initialise**

In `app/.server/db/index.ts`, at the end of `initializeDatabase`, after migrations and seeding have completed:

```ts
  // Self-healing first boot: an existing production database has jobs but no
  // index until migration 0002 runs, and a fresh test database has just been
  // seeded. Both are covered by the same check, which is cheap enough to run
  // on every boot.
  if (!(await ftsIsConsistent(handle.db))) {
    const indexed = await reindexJobs(handle.db)
    logger.info('rebuilt job search index', { indexed })
  }
```

Import `ftsIsConsistent` and `reindexJobs` from `./fts` and `logger` from `../observability/logger`.

- [ ] **Step 7: Run the tests and commit**

```bash
npx vitest run app/.server/db/fts.test.ts
npm run lint && npm run typecheck && npm test
git add app/.server/db/
git commit -m "feat: add an FTS5 index over jobs with maintenance and drift detection"
```

---

### Task 11: Keep the index in step with every job write

Implements spec §1.1, synchronisation.

**Files:**
- Modify: `app/.server/services/employer.ts:212-262` (`createJob`, `updateJob`, `updateStatus`)
- Test: `app/.server/db/fts.test.ts`

**Interfaces:**
- Consumes: `indexJob`, `reindexCompanyJobs` from Task 10.
- Produces: nothing new; existing `EmployerService` signatures are unchanged.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/db/fts.test.ts`:

```ts
describe('index synchronisation through the employer service', () => {
  it('indexes a job the moment it is created, before it is published', async () => {
    const employer = createEmployerService(handle.db)
    const draft = await employer.createJob(DEMO_ACCOUNTS.employer.id, DEMO_ACCOUNTS.companyId, {
      title: 'Kathmandu Elixir Engineer',
      summary: 'Build concurrent services for a growing platform team.',
      description: 'Own OTP services end to end and mentor engineers on fault tolerant design.',
      responsibilities: ['Design OTP applications.'],
      requirements: ['Production Elixir experience.'],
      benefits: ['Hybrid work.'],
      location: 'Kathmandu, Nepal',
      workMode: 'Hybrid',
      type: 'Full-time',
      level: 'Senior',
      salaryMinNpr: 200_000,
      salaryMaxNpr: 260_000,
      tags: ['Elixir'],
      featured: false,
    })

    expect(await matches('"elixir"*')).toContain(draft.id)
  })

  it('reflects an edited title', async () => {
    const employer = createEmployerService(handle.db)
    const rows = await handle.db.select({ id: jobs.id }).from(jobs).where(eq(jobs.title, 'Kathmandu Elixir Engineer'))
    const id = rows[0]?.id ?? ''

    await employer.updateJob(DEMO_ACCOUNTS.employer.id, id, { title: 'Kathmandu Erlang Engineer' })

    expect(await matches('"erlang"*')).toContain(id)
    expect(await matches('"elixir"*')).not.toContain(id)
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run app/.server/db/fts.test.ts`
Expected: FAIL — the created job is not in the index.

- [ ] **Step 3: Index on create**

In `employer.ts` `createJob`, replace `await db.insert(jobs).values(row)` with:

```ts
      await db.transaction(async (tx) => {
        await tx.insert(jobs).values(row)
        await indexJob(tx, {
          id: row.id,
          title: row.title,
          tags: row.tags,
          companyName: company.name,
          location: row.location,
          summary: row.summary,
          description: row.description,
        })
      })
```

Drafts are indexed too. The public query filters on `jobs.status = 'published'`, so an unpublished job is never returned — indexing everything keeps the index and the table in one-to-one correspondence, which is what `ftsIsConsistent` checks.

- [ ] **Step 4: Index on update**

In `updateJob`, wrap the update and the reindex together:

```ts
      await db.transaction(async (tx) => {
        const updated = await tx
          .update(jobs)
          .set({ ...merged, updatedAt: timestamp, version })
          .where(and(eq(jobs.id, jobId), eq(jobs.version, current.job.version)))
        if (updated.rowsAffected !== 1) {
          throw new ServiceError('conflict', 'The job changed. Reload and try again.')
        }
        await indexJob(tx, {
          id: jobId,
          title: merged.title,
          tags: merged.tags,
          companyName: current.company.name,
          location: merged.location,
          summary: merged.summary,
          description: merged.description,
        })
      })
```

Throwing inside the transaction rolls back the update as well as the index write, which is the behaviour you want: the two must never disagree.

`updateStatus` changes only `status`, `postedAt`, `expiresAt` and `version`, none of which are indexed columns, so it needs no index write. Add a one-line comment saying so, or the next reader will add one.

- [ ] **Step 5: Run the tests and commit**

```bash
npx vitest run app/.server/db/fts.test.ts
npm run lint && npm run typecheck && npm test
git add app/.server/services/employer.ts app/.server/db/fts.test.ts
git commit -m "feat: maintain the FTS index inside the job write transaction"
```

---

### Task 12: Serve search results from SQL

Implements spec §1.1, results query.

**Files:**
- Create: `app/.server/services/job-query.ts`
- Modify: `app/.server/services/jobs.ts:60-99`
- Test: `app/.server/services/services.test.ts`

**Interfaces:**
- Consumes: `toFtsMatchExpression` (Task 9), `jobsFts` (Task 10).
- Produces: `jobScope(query: JobQuery, now: number, viewerId: string | undefined, release: FacetDimension | null): SQL` — the shared `FROM ... WHERE ...` fragment, reused by Task 13.
- `type FacetDimension = 'type' | 'level' | 'workMode'`

**Important:** this task deliberately leaves `activeJobs()` in place and keeps calling `jobFacetCounts` on it. Results come from SQL; facets stay slow for one more task. That keeps this task independently green and reviewable. Task 13 deletes `activeJobs()`.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/services/services.test.ts`:

```ts
  it('paginates in the database and reports a total larger than the page', async () => {
    const service = createJobsService(handle.db)
    const page1 = await service.list({ page: 1, pageSize: 2, now })
    const page2 = await service.list({ page: 2, pageSize: 2, now })

    expect(page1.jobs).toHaveLength(2)
    expect(page1.total).toBeGreaterThan(2)
    expect(page1.pageSize).toBe(2)
    expect(page2.jobs.map(({ id }) => id)).not.toEqual(page1.jobs.map(({ id }) => id))
  })

  it('excludes a job whose text does not match, and keeps ordering stable', async () => {
    const service = createJobsService(handle.db)
    const first = await service.list({ query: { ...DEFAULT_JOB_QUERY, q: 'react' }, now })
    const second = await service.list({ query: { ...DEFAULT_JOB_QUERY, q: 'react' }, now })

    expect(first.jobs.map(({ id }) => id)).toEqual(second.jobs.map(({ id }) => id))
    expect(first.jobs.every(({ title, tags, description }) =>
      `${title} ${tags.join(' ')} ${description}`.toLowerCase().includes('react'),
    )).toBe(true)
  })

  it('marks saved jobs without a second query', async () => {
    const saved = createSavedJobsService(handle.db)
    await saved.save(DEMO_ACCOUNTS.candidate.id, 'job-everest-react', now)

    const service = createJobsService(handle.db)
    const result = await service.list({ viewerId: DEMO_ACCOUNTS.candidate.id, now })
    const target = result.jobs.find(({ id }) => id === 'job-everest-react')

    expect(target?.saved).toBe(true)
  })

  it('returns nothing for savedOnly when there is no viewer', async () => {
    const service = createJobsService(handle.db)
    const result = await service.list({ query: { ...DEFAULT_JOB_QUERY, savedOnly: true }, now })

    expect(result.jobs).toHaveLength(0)
    expect(result.total).toBe(0)
  })
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run app/.server/services/services.test.ts`
Expected: FAIL on pagination — `total` currently reflects the whole in-memory result and `pageSize` slicing happens after loading everything, so the first assertion may pass by accident; the `savedOnly` case fails outright.

- [ ] **Step 3: Write the shared scope builder**

Create `app/.server/services/job-query.ts`:

```ts
import { sql, type SQL } from 'drizzle-orm'

import type { JobQuery } from '../../domain/query'
import { toFtsMatchExpression } from '../../domain/search'

export type FacetDimension = 'type' | 'level' | 'workMode'

/**
 * The shared FROM ... WHERE ... fragment behind both the result query and the
 * facet counts.
 *
 * `release` names a dimension to leave unfiltered, which is what makes facet
 * counts honest: the count for "Contract" is the number of jobs you would see
 * if you switched the type filter to Contract while keeping every other filter.
 */
export function jobScope(
  query: JobQuery,
  now: number,
  viewerId: string | undefined,
  release: FacetDimension | null,
): SQL {
  const match = toFtsMatchExpression(query.q)

  const conditions: SQL[] = [
    sql`j.status = 'published'`,
    sql`(j.expires_at IS NULL OR j.expires_at > ${now})`,
  ]

  if (match !== null) conditions.push(sql`jobs_fts MATCH ${match}`)
  if (release !== 'type' && query.type !== 'all') conditions.push(sql`j.type = ${query.type}`)
  if (release !== 'level' && query.level !== 'all') conditions.push(sql`j.level = ${query.level}`)
  if (release !== 'workMode') {
    if (query.workMode !== 'all') conditions.push(sql`j.work_mode = ${query.workMode}`)
    if (query.remoteOnly) conditions.push(sql`j.work_mode = 'Remote'`)
  }
  if (query.minSalary !== null) {
    conditions.push(sql`j.salary_min_npr IS NOT NULL AND j.salary_min_npr >= ${query.minSalary}`)
  }
  if (query.savedOnly) {
    conditions.push(
      viewerId === undefined
        ? sql`0`
        : sql`EXISTS (SELECT 1 FROM saved_jobs sv WHERE sv.job_id = j.id AND sv.user_id = ${viewerId})`,
    )
  }

  const from =
    match === null
      ? sql`FROM jobs j`
      : sql`FROM jobs_fts JOIN jobs j ON j.id = jobs_fts.job_id`

  return sql`${from} WHERE ${sql.join(conditions, sql` AND `)}`
}

/**
 * Relevance = BM25 over the weighted columns, lifted positive, scaled by the
 * same recency curve the JavaScript ranker used: 1 + 0.3 * max(0, 1 - days/60).
 *
 * Column order must match the CREATE VIRTUAL TABLE in migration 0002:
 * job_id (unindexed, weight 0), title, tags, company, location, summary, description.
 */
export function relevanceExpression(query: JobQuery, now: number): SQL {
  if (toFtsMatchExpression(query.q) === null) return sql`0.0`
  return sql`
    (-bm25(jobs_fts, 0.0, 10.0, 5.0, 3.0, 2.0, 1.5, 1.0))
    * (1.0 + 0.3 * max(0.0, 1.0 - ((${now} - COALESCE(j.posted_at, j.created_at)) / 86400000.0) / 60.0))
  `
}

export function orderExpression(query: JobQuery, now: number): SQL {
  const posted = sql`COALESCE(j.posted_at, j.created_at) DESC, j.id ASC`
  if (query.sort === 'newest') return posted
  if (query.sort === 'salary') {
    return sql`COALESCE(j.salary_max_npr, j.salary_min_npr, -1) DESC, ${posted}`
  }
  return sql`${relevanceExpression(query, now)} DESC, ${posted}`
}
```

- [ ] **Step 4: Rewrite `list()`**

In `app/.server/services/jobs.ts`:

```ts
    async list(input = {}) {
      const now = input.now ?? new Date()
      const at = now.getTime()
      const query = normaliseJobQuery(input.query ?? {})
      const page = Math.max(1, Math.floor(input.page ?? 1))
      const pageSize = Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))
      const scope = jobScope(query, at, input.viewerId, null)

      const [totals, rows] = await Promise.all([
        db.all<{ total: number }>(sql`SELECT COUNT(*) AS total ${scope}`),
        db.all<Record<string, unknown>>(sql`
          SELECT j.*, c.id AS c_id, c.name AS c_name, c.logo_url AS c_logo_url,
                 c.verified AS c_verified,
                 CASE WHEN ${input.viewerId === undefined
                   ? sql`0`
                   : sql`EXISTS (SELECT 1 FROM saved_jobs sv
                                 WHERE sv.job_id = j.id AND sv.user_id = ${input.viewerId})`}
                   THEN 1 ELSE 0 END AS is_saved
          ${scope}
          ORDER BY ${orderExpression(query, at)}
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
        `),
      ])

      const total = totals[0]?.total ?? 0

      // Facets still run on the in-memory catalogue. Task 13 replaces this.
      const catalogue = await activeJobs(now)
      const savedIds = await savedIdsFor(input.viewerId)

      return {
        jobs: rows.map((row) => ({ ...mapSearchRow(row), saved: row.is_saved === 1 })),
        facets: jobFacetCounts(catalogue, query, savedIds, now),
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      }
    },
```

Add `mapSearchRow` to `app/.server/services/mappers.ts`, which converts the snake_case row a raw `SELECT j.*` returns into the shape `mapJob` already accepts:

```ts
/**
 * Raw SQL returns the database's snake_case column names, unlike a Drizzle
 * select. This adapts one search row back onto mapJob so there is exactly one
 * place that knows the Job shape.
 */
export function mapSearchRow(row: Record<string, unknown>): Job {
  return mapJob(
    {
      id: String(row.id),
      slug: String(row.slug),
      companyId: String(row.company_id),
      title: String(row.title),
      summary: String(row.summary),
      description: String(row.description),
      responsibilities: JSON.parse(String(row.responsibilities)) as readonly string[],
      requirements: JSON.parse(String(row.requirements)) as readonly string[],
      benefits: JSON.parse(String(row.benefits)) as readonly string[],
      location: String(row.location),
      workMode: row.work_mode as JobRow['workMode'],
      type: row.type as JobRow['type'],
      level: row.level as JobRow['level'],
      salaryMinNpr: row.salary_min_npr === null ? null : Number(row.salary_min_npr),
      salaryMaxNpr: row.salary_max_npr === null ? null : Number(row.salary_max_npr),
      currency: String(row.currency),
      tags: JSON.parse(String(row.tags)) as readonly string[],
      status: row.status as JobRow['status'],
      featured: row.featured === 1,
      postedAt: row.posted_at === null ? null : Number(row.posted_at),
      expiresAt: row.expires_at === null ? null : Number(row.expires_at),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      version: Number(row.version),
    },
    {
      id: String(row.c_id),
      name: String(row.c_name),
      logoUrl: row.c_logo_url === null ? null : String(row.c_logo_url),
      verified: row.c_verified === 1,
    },
  )
}
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run app/.server/services/services.test.ts`
Expected: PASS. If the FTS `MATCH` raises `unable to use function MATCH in the requested context`, the FTS table is not in the `FROM` clause for that query — check that `jobScope` returned the joined form.

- [ ] **Step 6: Commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/.server/services/
git commit -m "perf: serve search results and pagination from SQL instead of an in-memory scan"
```

---

### Task 13: Count facets in one query and drop the redundant `remote` facet

Implements spec §1.1, facets.

**Files:**
- Modify: `app/.server/services/jobs.ts`
- Modify: `app/domain/filter.ts:31-64`
- Modify: `app/components/JobSearch.tsx:153`
- Test: `app/domain/filter.test.ts`, `app/.server/services/services.test.ts`

**Interfaces:**
- Consumes: `jobScope`, `FacetDimension` from Task 12.
- Produces: `JobFacetCounts` without the `remote` field: `{ type, level, workMode, saved }`.

**Background:** `jobFacetCounts` calls `count()` thirteen times, each a full filter-and-rank pass. Writing the SQL out reveals that `remote` is redundant — `remoteOnly` implies `workMode = 'Remote'`, so it is already the `Remote` bucket of the workMode facet.

- [ ] **Step 1: Write the failing test**

Append to `app/.server/services/services.test.ts`:

```ts
  it('keeps facet counts honest against sibling filters', async () => {
    const service = createJobsService(handle.db)
    const all = await service.list({ now })
    const contractOnly = await service.list({
      query: { ...DEFAULT_JOB_QUERY, type: 'Contract' },
      now,
    })

    // Releasing the dimension you are counting means the type facet is stable
    // no matter which type is selected.
    expect(contractOnly.facets.type).toEqual(all.facets.type)
    // Other dimensions do narrow.
    expect(
      Object.values(contractOnly.facets.level).reduce((a, b) => a + b, 0),
    ).toBeLessThanOrEqual(Object.values(all.facets.level).reduce((a, b) => a + b, 0))
  })

  it('reports the remote count as the Remote bucket of the work mode facet', async () => {
    const service = createJobsService(handle.db)
    const result = await service.list({ query: { ...DEFAULT_JOB_QUERY, remoteOnly: true }, now })

    expect(result.facets.workMode.Remote).toBe(result.total)
  })
```

Update the existing `preserves weighted word-boundary search and honest sibling facets` test to drop any `facets.remote` reference.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run app/.server/services/services.test.ts`
Expected: FAIL — the workMode facet currently counts against the in-memory catalogue and disagrees with the SQL total.

- [ ] **Step 3: Replace the facet computation**

In `app/.server/services/jobs.ts`, add:

```ts
const FACET_DIMENSIONS: readonly { readonly dim: FacetDimension; readonly column: SQL }[] = [
  { dim: 'type', column: sql`j.type` },
  { dim: 'level', column: sql`j.level` },
  { dim: 'workMode', column: sql`j.work_mode` },
]

async function facetsFor(
  db: Database,
  query: JobQuery,
  at: number,
  viewerId: string | undefined,
): Promise<JobFacetCounts> {
  // One round trip for all three dimensions. Against a network-attached
  // database the round trip costs more than the counting does.
  const unioned = sql.join(
    FACET_DIMENSIONS.map(
      ({ dim, column }) => sql`
        SELECT ${dim} AS dim, ${column} AS value, COUNT(*) AS n
        ${jobScope(query, at, viewerId, dim)}
        GROUP BY ${column}
      `,
    ),
    sql` UNION ALL `,
  )

  const [rows, savedRows] = await Promise.all([
    db.all<{ dim: string; value: string; n: number }>(unioned),
    viewerId === undefined
      ? Promise.resolve([{ total: 0 }])
      : db.all<{ total: number }>(
          sql`SELECT COUNT(*) AS total ${jobScope({ ...query, savedOnly: true }, at, viewerId, null)}`,
        ),
  ])

  const bucket = <T extends string>(dim: string, values: readonly T[]): Record<T, number> =>
    Object.fromEntries(
      values.map((value) => [
        value,
        rows.find((row) => row.dim === dim && row.value === value)?.n ?? 0,
      ]),
    ) as Record<T, number>

  return {
    type: bucket('type', JOB_TYPES),
    level: bucket('level', JOB_LEVELS),
    workMode: bucket('workMode', WORK_MODES),
    saved: savedRows[0]?.total ?? 0,
  }
}
```

Call it from `list()` in place of `jobFacetCounts`:

```ts
      const [totals, rows, facets] = await Promise.all([
        db.all<{ total: number }>(sql`SELECT COUNT(*) AS total ${scope}`),
        db.all<Record<string, unknown>>(/* the result query from Task 12 */),
        facetsFor(db, query, at, input.viewerId),
      ])
```

Then **delete `activeJobs()`** — nothing calls it once facets come from SQL.

**Keep `savedIdsFor()`.** `getCompany` still uses it (`jobs.ts:127`) and is out of scope for this phase; deleting it would break that method. It is simply no longer called from `list()`.

`jobs.ts` needs three new imports for `facetsFor`: `JOB_TYPES`, `JOB_LEVELS` and `WORK_MODES` from `../../domain/job`, and `sql`, `type SQL` from `drizzle-orm`.

- [ ] **Step 4: Drop `remote` from the domain type**

In `app/domain/filter.ts`, remove `readonly remote: number` from `JobFacetCounts` and remove the `remote:` line from `jobFacetCounts`. Keep `jobFacetCounts` itself — Task 14 uses it as the oracle.

In `app/components/JobSearch.tsx:153`, replace `{facets.remote}` with `{facets.workMode.Remote}`.

- [ ] **Step 5: Run everything**

```bash
npm run lint && npm run typecheck && npm test
npm run test:e2e:reset && npm run test:e2e
```
Expected: green. The `shareable-query` E2E spec exercises facet rendering, so a mismatch shows up there.

- [ ] **Step 6: Commit**

```bash
git add app/.server/services/ app/domain/filter.ts app/components/JobSearch.tsx
git commit -m "perf: compute facet counts in one grouped query and drop the redundant remote facet"
```

---

### Task 14: Prove the SQL ranking matches the old ranking, and measure it

Implements spec §1.1, verification.

**Files:**
- Create: `app/.server/services/ranking-parity.test.ts`
- Create: `scripts/bench-search.mjs`
- Modify: `app/domain/search.ts` (comment only)

**Interfaces:**
- Consumes: everything from Tasks 9–13.
- Produces: nothing consumed by later tasks.

**Background:** `textScore` and `rankJobs` are not deleted in this phase. They become the test oracle — a fixture ranked both ways, with the orders asserted equal. That differential test is what makes the migration trustworthy. They are deleted in phase 5, once the SQL path has carried real traffic.

- [ ] **Step 1: Write the parity test**

Create `app/.server/services/ranking-parity.test.ts`:

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyJobFilters } from '../../domain/filter'
import { DEFAULT_JOB_QUERY } from '../../domain/query'
import { rankJobs } from '../../domain/search'
import { initializeDatabase } from '../db'
import { createTestDatabase } from '../db/testing'
import { createJobsService } from './jobs'
import { buildRankingFixture, loadRankingFixture } from './ranking-fixture'

const handle = createTestDatabase()
const now = new Date('2026-08-21T12:00:00Z')

beforeAll(async () => {
  await initializeDatabase(handle, { seed: 'never' })
  await loadRankingFixture(handle.db)
})

afterAll(() => handle.cleanup())

const QUERIES = ['react', 'senior react', 'kathmandu', 'typescript remote', 'go', ''] as const

describe('SQL ranking parity with the JavaScript oracle', () => {
  for (const q of QUERIES) {
    it(`orders "${q || '(empty)'}" the same way the oracle does`, async () => {
      const query = { ...DEFAULT_JOB_QUERY, q }
      const service = createJobsService(handle.db)
      const actual = await service.list({ query, pageSize: 50, now })

      const fixture = buildRankingFixture()
      const expected = rankJobs(applyJobFilters(fixture, query), query, now).map(({ job }) => job.id)

      expect(actual.jobs.map(({ id }) => id)).toEqual(expected)
    })
  }
})
```

Create `app/.server/services/ranking-fixture.ts`:

```ts
import { jobSchema, type Job } from '../../domain/job'
import type { Database } from '../db/client'
import { indexJob } from '../db/fts'
import { companies, jobs } from '../db/schema'

const COMPANY_ID = 'fixture-company'

// Deliberately overlapping vocabulary. Ties and near-ties are where two ranking
// implementations diverge, so the fixture is built to produce them: the same
// words appear in different fields at different weights.
const TITLES = [
  'React Engineer',
  'Senior React Engineer',
  'Frontend Engineer',
  'Senior Frontend Engineer',
  'TypeScript Engineer',
  'Go Engineer',
  'Platform Engineer',
  'Backend Engineer',
] as const
const LOCATIONS = ['Kathmandu, Nepal', 'Lalitpur, Nepal', 'Pokhara, Nepal'] as const
const TAG_SETS = [['React'], ['React', 'TypeScript'], ['Go'], ['TypeScript'], []] as const
const MODES = ['On-site', 'Hybrid', 'Remote'] as const
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const
const LEVELS = ['Intern', 'Junior', 'Mid', 'Senior'] as const

export function buildRankingFixture(): readonly Job[] {
  return Array.from({ length: 40 }, (_, index) => {
    const title = TITLES[index % TITLES.length] ?? 'React Engineer'
    const day = String(1 + (index % 28)).padStart(2, '0')
    return jobSchema.parse({
      id: `fixture-${String(index).padStart(2, '0')}`,
      slug: `fixture-${index}`,
      companyId: COMPANY_ID,
      company: 'Fixture Labs',
      companyLogoUrl: null,
      companyVerified: false,
      title,
      location: LOCATIONS[index % LOCATIONS.length] ?? 'Kathmandu, Nepal',
      workMode: MODES[index % MODES.length] ?? 'Hybrid',
      type: TYPES[index % TYPES.length] ?? 'Full-time',
      level: LEVELS[index % LEVELS.length] ?? 'Mid',
      salaryMinNpr: 80_000 + index * 2_000,
      salaryMaxNpr: 120_000 + index * 2_000,
      currency: 'NPR',
      // Spread across a month so the recency multiplier actually varies.
      postedDate: `2026-08-${day}`,
      expiresDate: null,
      tags: TAG_SETS[index % TAG_SETS.length] ?? [],
      summary: `${title} working across the product surface.`,
      description:
        index % 3 === 0
          ? 'Build React interfaces with TypeScript and ship them to production in Kathmandu.'
          : 'Work with a product engineering team on services and delivery tooling.',
      responsibilities: [],
      requirements: [],
      benefits: [],
      status: 'published',
      featured: false,
    })
  })
}

export async function loadRankingFixture(db: Database): Promise<void> {
  const at = Date.parse('2026-08-01T00:00:00Z')
  await db.insert(companies).values({
    id: COMPANY_ID,
    slug: 'fixture-labs',
    name: 'Fixture Labs',
    description: 'Ranking fixture company.',
    websiteUrl: null,
    logoUrl: null,
    location: 'Kathmandu, Nepal',
    verified: false,
    createdAt: at,
    updatedAt: at,
  })

  for (const job of buildRankingFixture()) {
    const postedAt = Date.parse(`${job.postedDate}T00:00:00Z`)
    await db.insert(jobs).values({
      id: job.id,
      slug: job.slug,
      companyId: COMPANY_ID,
      title: job.title,
      summary: job.summary,
      description: job.description,
      responsibilities: job.responsibilities,
      requirements: job.requirements,
      benefits: job.benefits,
      location: job.location,
      workMode: job.workMode,
      type: job.type,
      level: job.level,
      salaryMinNpr: job.salaryMinNpr,
      salaryMaxNpr: job.salaryMaxNpr,
      currency: 'NPR',
      tags: job.tags,
      status: 'published',
      featured: false,
      postedAt,
      expiresAt: null,
      createdAt: postedAt,
      updatedAt: postedAt,
      version: 1,
    })
    await indexJob(db, {
      id: job.id,
      title: job.title,
      tags: job.tags,
      companyName: 'Fixture Labs',
      location: job.location,
      summary: job.summary,
      description: job.description,
    })
  }
}
```

**Expect this test to fail at first, and read the failure carefully.** BM25 is not the same function as the old additive `textScore`; where the two disagree, decide which is *better* rather than forcing BM25 to imitate the old scores. Adjust the column weights in `relevanceExpression` and migration `0002` until the orders agree on the fixture, and where they cannot agree, change the expectation and write a comment in the test saying why BM25's answer is the right one. A ranking change is acceptable; an unexplained ranking change is not.

- [ ] **Step 2: Run it**

Run: `npx vitest run app/.server/services/ranking-parity.test.ts`

- [ ] **Step 3: Write the benchmark**

Create `scripts/bench-search.mjs`:

```js
// Measures the search path against a realistic catalogue. Run with:
//   node scripts/bench-search.mjs
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { createDatabase } from '../app/.server/db/client.ts'
import { indexJob } from '../app/.server/db/fts.ts'
import { migrateDatabase } from '../app/.server/db/migrate.ts'
import { companies, jobs } from '../app/.server/db/schema.ts'
import { createJobsService } from '../app/.server/services/jobs.ts'

const JOB_COUNT = 5_000
const COMPANY_COUNT = 200
const ITERATIONS = 50
const WORDS = ['react', 'typescript', 'node', 'go', 'platform', 'kathmandu', 'senior', 'remote']

const path = join(tmpdir(), `devjobs-bench-${randomUUID()}.db`)
const handle = createDatabase({ url: pathToFileURL(path).href })
await handle.ready
await migrateDatabase(handle)

const at = Date.now()
const filler = 'Deliver reliable software with a small product team. '.repeat(60)

for (let index = 0; index < COMPANY_COUNT; index += 1) {
  await handle.db.insert(companies).values({
    id: `c-${index}`,
    slug: `company-${index}`,
    name: `Company ${index}`,
    description: 'Benchmark company.',
    websiteUrl: null,
    logoUrl: null,
    location: 'Kathmandu, Nepal',
    verified: false,
    createdAt: at,
    updatedAt: at,
  })
}

for (let index = 0; index < JOB_COUNT; index += 1) {
  const title = `${WORDS[index % WORDS.length]} engineer ${index}`
  const tags = [WORDS[(index + 1) % WORDS.length], WORDS[(index + 3) % WORDS.length]]
  const row = {
    id: `j-${index}`,
    slug: `job-${index}`,
    companyId: `c-${index % COMPANY_COUNT}`,
    title,
    summary: `${title} working across the product surface.`,
    // Descriptions are the field the old JS ranker scanned with a regex, so the
    // benchmark is meaningless without realistic length.
    description: filler,
    responsibilities: [],
    requirements: [],
    benefits: [],
    location: 'Kathmandu, Nepal',
    workMode: ['On-site', 'Hybrid', 'Remote'][index % 3],
    type: ['Full-time', 'Part-time', 'Contract', 'Internship'][index % 4],
    level: ['Intern', 'Junior', 'Mid', 'Senior'][index % 4],
    salaryMinNpr: 60_000 + (index % 50) * 5_000,
    salaryMaxNpr: 120_000 + (index % 50) * 5_000,
    currency: 'NPR',
    tags,
    status: 'published',
    featured: false,
    postedAt: at - (index % 90) * 86_400_000,
    expiresAt: null,
    createdAt: at,
    updatedAt: at,
    version: 1,
  }
  await handle.db.insert(jobs).values(row)
  await indexJob(handle.db, {
    id: row.id,
    title: row.title,
    tags,
    companyName: `Company ${index % COMPANY_COUNT}`,
    location: row.location,
    summary: row.summary,
    description: row.description,
  })
}

const service = createJobsService(handle.db)
const samples = []
for (let run = 0; run < ITERATIONS; run += 1) {
  const started = performance.now()
  await service.list({ query: { q: 'senior react typescript' }, page: 1, pageSize: 20 })
  samples.push(performance.now() - started)
}

samples.sort((a, b) => a - b)
const at50 = samples[Math.floor(samples.length * 0.5)]
const at95 = samples[Math.floor(samples.length * 0.95)]
console.log(`jobs=${JOB_COUNT} iterations=${ITERATIONS}`)
console.log(`p50=${at50.toFixed(1)}ms p95=${at95.toFixed(1)}ms`)

handle.close()
for (const suffix of ['', '-shm', '-wal']) {
  try {
    rmSync(`${path}${suffix}`, { force: true })
  } catch {
    // Windows can hold the handle until the process exits.
  }
}
```

Node 22 runs TypeScript imports natively via type stripping. If the `.ts` imports fail on your Node build, run it through Vite instead: `npx vite-node scripts/bench-search.mjs`.

- [ ] **Step 4: Run the benchmark and record the number**

Run: `node scripts/bench-search.mjs`
Expected: p95 under 150 ms locally. Record the figure in the phase 1 section of the spec. If it is over, the likely cause is a missing `jobs_facet_idx` or an accidental `SELECT j.*` inside the facet union — the facet queries should touch only the columns they group by.

- [ ] **Step 5: Mark the oracle**

Add above `textScore` in `app/domain/search.ts`:

```ts
/**
 * Superseded by the SQL ranking in app/.server/services/job-query.ts.
 *
 * Kept as the differential-test oracle for ranking-parity.test.ts. Delete in
 * phase 5, once the SQL path has carried production traffic.
 */
```

- [ ] **Step 6: Commit**

```bash
npm run lint && npm run typecheck && npm test
git add app/.server/services/ranking-parity.test.ts app/.server/services/ranking-fixture.ts scripts/bench-search.mjs app/domain/search.ts
git commit -m "test: assert SQL ranking parity with the JavaScript oracle and benchmark search"
```

---

### Task 15: Error reporting (optional, ship phase 1 without it if the quota is unwelcome)

Implements spec §1.5, second half.

**Files:**
- Modify: `package.json`
- Modify: `app/entry.server.tsx`
- Modify: `app/.server/env.ts`
- Modify: `render.yaml`

This is the only task in phase 1 that adds a runtime dependency, which is why it is last and marked optional. Structured logs to stdout already satisfy "I can see what happened"; Sentry adds the ability to be told without looking.

- [ ] **Step 1: Add the dependency and the env var**

```bash
npm install @sentry/node
```

Add `SENTRY_DSN: z.string().optional()` to `sourceSchema` in `app/.server/env.ts` and surface it on `RuntimeEnv`. It stays optional in production — a missing DSN disables reporting rather than failing boot.

- [ ] **Step 2: Initialise only when configured**

In `app/entry.server.tsx`, at module scope:

```ts
const { sentryDsn, nodeEnv } = getRuntimeEnv()
if (sentryDsn !== undefined) {
  Sentry.init({
    dsn: sentryDsn,
    environment: nodeEnv,
    tracesSampleRate: 0,
    // The free tier is 5,000 events a month. Browser noise would consume it
    // without telling us anything about the server.
    sendDefaultPii: false,
  })
}
```

Report from `handleError`, skipping thrown `Response` objects — those are control flow (redirects, 403, 404, 429), not failures.

- [ ] **Step 3: Add the variable to render.yaml**

```yaml
      - key: SENTRY_DSN
        sync: false
```

- [ ] **Step 4: Commit**

```bash
npm run lint && npm run typecheck && npm test && npm run build
git add package.json package-lock.json app/entry.server.tsx app/.server/env.ts render.yaml
git commit -m "feat: report unhandled server errors to Sentry when a DSN is configured"
```

---

## Phase 1 definition of done

Copied from the spec so it travels with the plan:

- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` all green
- [ ] Differential ranking test passing against the JavaScript oracle
- [ ] A seeded 5,000-job database returns page 1 of a three-word search in under 150 ms locally
- [ ] CSP present on public, authenticated, error and 404 responses
- [ ] Sign-in returns 429 before the sixth Argon2 call
- [ ] Structured logs visible in `render logs` with request ids

Two additions this plan discovered:

- [ ] Foreign key enforcement verified against a real Turso database, not only a local file (Task 1, Step 4)
- [ ] `npm audit --omit=dev` added to `.github/workflows/ci.yml`, which the README already tells contributors to run

## Deployment notes for the release that carries phase 1

1. Migration `0002_jobs_fts` creates a virtual table and backfills it on first boot via `reindexJobs`. On a database with real jobs this is the only slow part of the deploy; it is a single pass and safe to repeat.
2. Every existing session is invalidated by Task 3. Announce it, or accept the support load.
3. Roll back by redeploying the previous image. `0002` is additive — the previous application version ignores `jobs_fts` entirely — so no reverse migration is required.
