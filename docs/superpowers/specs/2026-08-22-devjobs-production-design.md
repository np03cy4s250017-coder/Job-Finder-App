# DevJobs production design

Date: 2026-08-22
Status: proposed, awaiting review
Supersedes: nothing. Extends `docs/architecture.md`, which stays the authority on
module boundaries, migration policy and rollback.

## 1. What this document is for

DevJobs today is a correct, well-factored hiring application that has never
carried a real user. This document describes the work between that and a service
that real candidates in Nepal can trust with their CVs.

It is organised as five phases. Each phase leaves the application deployable.
Phases run in order because the later ones depend on foundations the earlier ones
lay, and because two of the phase 1 changes get materially more expensive once
real traffic exists.

This is a design document, not an implementation plan. Each phase gets its own
plan and its own branch; phase 1 is the only one detailed enough to start from
today, and phases 2 through 5 should be re-read and revised before they begin,
because what phase 1 teaches will change them.

## 2. Constraints

**Budget is zero.** Every component below is on a free tier. This is a real
constraint on the design, not a footnote, and it is called out wherever it
changes a decision.

**Real users hold real consequences.** A candidate's application history and CV
are personal data. Losing the database is not an outage, it is harm. Leaking a
resume store is not an incident, it is harm to a named person who trusted the
site. The design treats durability and access control as functional requirements,
not operational polish.

**One process, one region.** Render free, Singapore. Everything that follows
assumes a single instance. Where a design would break on two instances, that is
stated along with the upgrade path.

## 3. Non-goals

- Payments, employer subscriptions, or any billing. Not in these five phases.
- Multi-region, read replicas, or horizontal scaling.
- A native mobile app. The responsive web UI is the product.
- Recommendations, matching scores, or anything resembling ML ranking.
- Real-time messaging between employers and candidates. Status transitions plus
  email are the whole communication surface.
- Migrating off libSQL. SQLite's full-text search is more than adequate at the
  scale this product will see for years, and Turso's free tier is generous.

## 4. Stack

| Concern | Choice | Free-tier ceiling |
| --- | --- | --- |
| Runtime | Render free web service, Singapore | Spins down after 15 min idle; 750 instance-hours/month |
| Database | Turso (libSQL) free | ~9 GB, ~1B row reads/month, **no point-in-time restore** |
| Search | SQLite FTS5, in the same database | None that matters at this scale |
| Object storage | Cloudflare R2 free | 10 GB, zero egress fees |
| Email | Resend free | 3,000/month, **100/day** |
| Scheduling | cron-job.org free | Minute granularity |
| Error reporting | Sentry free | 5,000 events/month |

No new runtime dependency may be added without justifying its cost against 512 MB
of RAM. In particular, use `aws4fetch` (about 5 KB) for R2 request signing rather
than the AWS SDK (tens of megabytes), and call the Resend HTTP API with `fetch`
rather than installing their SDK.

---

# Phase 1 — Harden

Seven workstreams. None of them add a feature. All of them are cheaper now than
after launch.

## 1.1 Move search into SQL

### The problem

`app/.server/services/jobs.ts:60` loads every published job and its company into
memory on every request, with no limit and no query predicate. Line 82 filters and
ranks that array in JavaScript. Line 93 hands the same full array to
`jobFacetCounts`, which (`app/domain/filter.ts:45`) runs `count()` thirteen more
times — four job types, four levels, three work modes, remote, saved — each one a
complete filter-and-rank pass over the whole catalogue.

Beneath that, `app/domain/search.ts:27` constructs a fresh `RegExp` for every
field of every job for every search term, and one of those fields is a
description bounded at 20,000 characters (`app/domain/job.ts:28`).

Pagination happens after all of this, in `Array.slice`.

### The design

Add a standalone FTS5 index. Not an external-content table: `jobs.id` is a TEXT
uuid, external content wants an integer rowid, and the coupling buys nothing at
this data size.

```sql
CREATE VIRTUAL TABLE jobs_fts USING fts5(
  job_id UNINDEXED,
  title,
  tags,
  company,
  location,
  summary,
  description,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);
```

`prefix = '2 3'` builds prefix indexes so `"reac"*` resolves without a scan.

**Ranking maps onto BM25.** The existing `SEARCH_WEIGHTS` become column weights.
`bm25()` returns a negative real in SQLite, more negative meaning a better match,
so negate it:

```sql
-bm25(jobs_fts, 0.0, 10.0, 5.0, 3.0, 2.0, 1.5, 1.0)
```

The zero is `job_id`, which is UNINDEXED but still occupies a column position.

**The recency boost stays exactly as specified today** — `1 + 0.3 * max(0, 1 - days/60)`
— expressed in SQL:

```sql
SELECT j.*, c.name AS company_name,
       (-bm25(f.jobs_fts, 0.0, 10.0, 5.0, 3.0, 2.0, 1.5, 1.0))
         * (1.0 + 0.3 * max(0.0, 1.0 - ((:now - j.posted_at) / 86400000.0) / 60.0))
         AS score
FROM jobs_fts f
JOIN jobs j       ON j.id = f.job_id
JOIN companies c  ON c.id = j.company_id
WHERE f.jobs_fts MATCH :match
  AND j.status = 'published'
  AND (j.expires_at IS NULL OR j.expires_at > :now)
  AND (:type      IS NULL OR j.type      = :type)
  AND (:level     IS NULL OR j.level     = :level)
  AND (:workMode  IS NULL OR j.work_mode = :workMode)
  AND (:minSalary IS NULL OR (j.salary_min_npr IS NOT NULL
                              AND j.salary_min_npr >= :minSalary))
ORDER BY score DESC, j.posted_at DESC, j.id ASC
LIMIT :pageSize OFFSET :offset;
```

An empty query skips the FTS join entirely and orders by `posted_at DESC, id ASC`.

**Sanitising the MATCH expression is mandatory and belongs in the domain layer.**
FTS5's query language has operators — `AND OR NOT NEAR " * ( ) :` — and raw user
input like `c++` or a lone double quote raises a syntax error, not a bad result.
Add to `app/domain/search.ts`:

```ts
/**
 * Build a safe FTS5 MATCH expression from untrusted input.
 * Returns null when nothing searchable survives, which the caller treats as
 * "no text filter" rather than "no results".
 *
 *   'react  senior!'  ->  '"react"* AND "senior"*'
 *   'c++'             ->  '"c"*'
 *   '"'               ->  null
 */
export function toFtsMatchExpression(query: string): string | null
```

Terms are lowercased, stripped to alphanumerics, capped at 10 terms and 32
characters each, wrapped in double quotes, suffixed with `*`, and joined with
`AND`. This is a pure function and is the single most important thing to unit
test in this phase.

**Facets become one round trip, not thirteen passes.** The honest-facet rule —
count each value with the *other* filters applied and this dimension released —
is three grouped queries, unioned:

```sql
SELECT 'type' AS dim, j.type AS value, COUNT(*) AS n
FROM <base predicate, type released>       GROUP BY j.type
UNION ALL
SELECT 'level', j.level, COUNT(*)
FROM <base predicate, level released>      GROUP BY j.level
UNION ALL
SELECT 'workMode', j.work_mode, COUNT(*)
FROM <base predicate, work_mode released>  GROUP BY j.work_mode;
```

Two simplifications fall out of writing it down. The `remote` facet is redundant:
`remoteOnly` implies `workMode = 'Remote'`, so it is already the `Remote` bucket
of the workMode facet — drop it and read the bucket. The `saved` facet releases
nothing, so it is one scalar `COUNT(*)` joined against `saved_jobs`.

Total per search request: one result query, one total count, one unioned facet
query, one saved count. Four round trips, all indexed. Turso is network-attached,
so round trips are the thing worth minimising — this is why the facets union
rather than issuing three statements.

### Keeping the index in sync

**In the service layer, inside the same transaction as the job write — not in SQL
triggers.** The `tags` column is a JSON array; flattening it in a trigger means
nested `replace()` calls doing string surgery on JSON, which is the kind of clever
that breaks silently two years later. Every job write already funnels through
`app/.server/services/employer.ts`, so there is exactly one place to do it in
readable TypeScript.

The cost of that choice is that an out-of-band write desynchronises the index.
Mitigate with an exported `reindexJobs(db)` and a consistency check
(`SELECT COUNT(*)` on both sides, plus a sampled row comparison) in the nightly
maintenance job from phase 5.

A company rename must reindex that company's jobs. `employer.updateCompany` calls
`reindexCompanyJobs(tx, companyId)` in the same transaction.

### Indexes

Existing `jobs_public_idx` on `(status, posted_at, id)` covers the empty-query
listing. Add one covering index for the facet counts:

```sql
CREATE INDEX jobs_facet_idx
  ON jobs (status, expires_at, type, level, work_mode, salary_min_npr);
```

Be honest about the size of this win: at a few thousand jobs even a full scan of
`status = 'published'` is fast. The real gain is that the work happens in SQLite's
C rather than in fourteen JavaScript passes with regex construction, and that
pagination stops materialising the whole result set.

### What happens to the old ranking code

`textScore` and `rankJobs` are not deleted in this phase. They become the **test
oracle**: a fixture of about 40 jobs is ranked both ways and the orders are
asserted equal. That differential test is what makes the migration trustworthy.
Mark them with a comment saying so, and delete them in phase 5 once the SQL path
has carried real traffic.

`toFtsMatchExpression`, the weight table, and the recency multiplier stay in
`app/domain/search.ts` as pure, unit-tested functions that *build* the SQL. The
domain layer must not become an empty folder.

### Files

- `app/domain/search.ts` — add `toFtsMatchExpression`, keep weights as data, keep the oracle
- `app/domain/filter.ts` — `JobFacetCounts` loses `remote`; callers read `workMode.Remote`
- `app/.server/db/migrate.ts` — `0002_jobs_fts`
- `app/.server/db/fts.ts` — new: index writes, `reindexJobs`, `reindexCompanyJobs`, consistency check
- `app/.server/services/jobs.ts` — rewritten `list()`
- `app/.server/services/employer.ts` — index writes inside existing transactions

### Tests

- `toFtsMatchExpression`: empty, whitespace, punctuation-only, `c++`, quote injection, `foo OR bar` treated as two terms not an operator, term cap, length cap
- Differential ranking test against the JS oracle, 40-job fixture
- Facet honesty: filtering by level does not change the level facet's own counts, but does change the type facet's
- Pagination: page 2 of a 25-result set returns rows 21–25 and does not re-read the whole table
- Sync: create, update, rename company, delete — index matches in all four cases
- `reindexJobs` is idempotent

## 1.2 Rate limiting

### The problem

Nothing is throttled. `/sign-in`, `/register`, `/jobs/:slug/apply` and
`/actions/save-job` accept unlimited requests.

This is worse than the usual credential-stuffing exposure because Argon2id is
configured at 19 MiB (`app/.server/auth/password.ts:10`). Roughly a hundred
concurrent sign-in attempts is about two gigabytes of hashing memory on a 512 MB
instance. The deliberately expensive hash turns a missing limiter into a cheap
denial of service.

### The design

In-process sliding window. On one instance this is correct and costs nothing.
State does not survive a restart and will not work on two instances; that is an
accepted trade and the upgrade path is a Turso counter table or Upstash's free
Redis tier.

`app/.server/security/rate-limit.ts`:

- A pure `SlidingWindow` with injected clock, unit-testable with no timers.
- Keys are `${bucket}:${identifier}`.
- **The map must be bounded.** An unbounded key space keyed on client IP is itself
  a memory-exhaustion vector. Cap entries, evict least-recently-used, and sweep
  expired windows on a timer.

| Bucket | Limit | Key |
| --- | --- | --- |
| `signin` | 5 / 15 min | IP + lowercased email |
| `signin-ip` | 20 / 15 min | IP |
| `register` | 3 / hour | IP |
| `apply` | 10 / hour | candidate id |
| `save-job` | 60 / min | user id |
| `global` | 300 / min | IP |

Client IP comes from the **first** entry of `X-Forwarded-For`. That header is only
trustworthy because Render's proxy sets it; note that in a comment, because the
value is attacker-controlled the moment this is deployed anywhere else.

Exceeding a limit returns 429 with `Retry-After`. The sign-in limiter must be
checked **before** the Argon2 call, otherwise it does not prevent the thing it
exists to prevent.

Never reveal whether the email existed in a rate-limit response.

### Tests

Boundary at exactly N, the N+1th rejection, window expiry, eviction under key
pressure, `Retry-After` correctness, and an integration test asserting that the
sixth sign-in attempt never reaches `verifyPassword`.

## 1.3 Content Security Policy, with a nonce

### The problem

`app/root.tsx:63` sets `object-src`, `base-uri`, `frame-ancestors` and
`form-action` — every directive except the ones that stop cross-site scripting.
There is no `default-src`, no `script-src`, no `img-src`, while `companyLogoUrl`
(`app/.server/db/schema.ts:72`) is employer-controlled and rendered into the page.
There is no `Strict-Transport-Security`.

There is also a structural fragility: `headers()` is exported only from the root
route. React Router walks up to the nearest ancestor that exports `headers`, so it
works today — but the first child route that exports its own `headers` silently
drops the CSP from that page, with no test failing.

### The design

Eject the server entry (`npx react-router reveal`) and set security headers on the
outgoing response there, not in a route module. That makes them structurally
unskippable.

Generate a per-request nonce in `entry.server.tsx`, pass it to
`renderToPipeableStream({ nonce })`, and expose it through a React context that
`Layout` reads for `<Scripts nonce>` and `<ScrollRestoration nonce>`. React
Router's hydration payload is an inline script and will be blocked without it.

```
default-src 'self';
script-src 'self' 'nonce-{n}' 'strict-dynamic';
style-src 'self';
img-src 'self' https: data:;
font-src 'self';
connect-src 'self';
object-src 'none';
base-uri 'self';
frame-ancestors 'none';
form-action 'self';
```

Also `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Not
`preload` yet — that is difficult to reverse and should wait until the domain is
settled.

`img-src https:` is deliberately loose for one phase only, because company logos
are currently arbitrary URLs. Phase 4 replaces pasted logo URLs with R2 uploads,
at which point this tightens to `'self'` plus the R2 domain. Leave a comment
saying so.

### Tests

A Playwright test asserting the CSP header is present on a public page, an
authenticated page, an error page and a 404 — the last two matter because error
paths are exactly where header logic gets skipped. Assert no console CSP
violations during hydration.

## 1.4 Pin the session cookie name in production

### The problem

`app/.server/auth/sessions.ts:135` accepts either `devjobs_session` or
`__Host-devjobs_session`, returning whichever appears first in the `Cookie`
header. The `__Host-` prefix exists precisely so that no sibling subdomain can
write your session cookie; accepting the unprefixed name in production gives that
guarantee away.

Concretely: anyone controlling any `*.yourdomain` host sets
`devjobs_session=<their own valid token>; Path=/jobs`. Browsers send more
specific paths first, so `readSessionToken` returns the attacker's token, and the
victim operates inside the attacker's account. Every application they submit and
every resume they attach lands in the attacker's dashboard, and nothing looks
wrong to them.

`clearSessionCookie` (`sessions.ts:123`) emits a clear for only one of the two
names, so logging out does not undo it.

### The design

`readSessionToken(cookieHeader, { secure })` accepts `__Host-devjobs_session`
only when `secure` is true. Development keeps the unprefixed name because
`__Host-` requires HTTPS.

`clearSessionCookie` emits clears for **both** names unconditionally. It is
harmless and it closes the logout gap.

This logs every existing session out once. That is free today and a support
incident after launch, which is why it is in phase 1.

### Tests

Both names present with the unprefixed one first, in secure mode, resolves to the
`__Host-` value. Unprefixed only, in secure mode, resolves to null. Development
mode still accepts the unprefixed name. Logout emits two `Set-Cookie` clears.

## 1.5 Observability

### The problem

There is no logging of any kind — no `console.*`, no logger, no request
correlation. `app/.server/runtime.ts:60` is `catch { return false }`. When
`/health/ready` goes red there is nothing to read.

### The design

`app/.server/observability/logger.ts` — structured JSON to stdout, which Render
captures. Fields: `ts`, `level`, `msg`, `requestId`, `route`, `status`,
`durationMs`, `userId?`, `err?`.

**Never log email addresses, cover letters, resume URLs or R2 keys.** Log the
user id, which is a uuid and resolvable only against the database. Write that rule
as a comment in the logger, because the pressure to add an email for debugging is
constant.

Request ids are generated in `entry.server.tsx` and carried through
`AsyncLocalStorage` so services can log without threading a parameter through
every signature.

Sentry (`@sentry/node`) captures unhandled errors and 5xx responses, scrubbing
request bodies. 5,000 events/month is ample; add a client-side sample rate of 0
to avoid burning the quota on browser noise.

`databaseIsReady` logs the caught error before returning false.

### Tests

A unit test asserting the serialiser omits a set of forbidden keys even when they
are passed explicitly — that is the test that keeps the rule true.

## 1.6 Badge counts

`app/root.tsx:32` runs on every request. For a signed-in candidate it calls
`savedJobs.list()` and `applications.list()`, and the latter
(`app/.server/services/applications.ts:139`) joins jobs and companies and returns
whole rows — in order to render two integers in the navigation.

Replace with `savedJobs.countFor(userId)` and
`applications.countActiveFor(userId)`, two `SELECT COUNT(*)` statements. The
active filter (`not in hired, rejected, withdrawn`) moves into the SQL `WHERE`.

## 1.7 Session cap

`app/.server/auth/sessions.ts:146`. Three defects, all small:

- It is called before `createSession` (`app/.server/auth/service.ts:130`), so the
  effective cap is five, not four.
- It counts expired sessions toward the cap.
- It issues N sequential `DELETE`s where one `IN` clause would do — N network
  round trips against Turso.

Fix all three: call it after creation, exclude `expires_at <= now`, delete in one
statement.

## 1.8 Foreign keys are probably not enforced in production

### The problem

`app/.server/db/migrate.ts:128` runs `PRAGMA foreign_keys = ON` once, at the start
of `migrateDatabase`.

In SQLite that pragma is **per connection**, and it defaults to off. Against a
local file the client holds one long-lived connection, so it happens to stick —
which is why every test passes. Against Turso the client speaks HTTP and requests
do not share a connection, so the pragma set during migration says nothing about
the connection that later serves a delete.

The consequence is that every `onDelete: 'cascade'` and `onDelete: 'restrict'` in
`app/.server/db/schema.ts` may be decorative in production and enforced in
development — the worst possible split, because it is invisible until orphaned
rows appear in real data. Deleting a company would silently leave its jobs
pointing at nothing rather than failing loudly.

### The design

Set the pragma on every connection, not once. `createDatabase` in
`app/.server/db/client.ts` wraps the libSQL client so that `PRAGMA foreign_keys = ON`
is issued as part of connection setup, and any transaction begins with it.

Then prove it: an integration test that runs against the **remote** driver shape,
not just a local file, asserting that a restricted delete raises and a cascading
delete removes children. A test that only ever exercises the local file cannot
detect this class of bug, which is precisely how it survived to now.

If libSQL's HTTP protocol turns out not to honour the pragma per statement, the
fallback is to enforce these relationships in the service layer explicitly — but
verify before assuming, because the answer changes the amount of work
substantially.

## Phase 1 definition of done

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` all green
- Differential ranking test passing against the JS oracle
- A seeded 5,000-job database returns page 1 of a three-word search in under 150 ms locally
- CSP present on public, authenticated, error and 404 responses
- Sign-in returns 429 before the sixth Argon2 call
- Structured logs visible in `render logs` with request ids

---

# Phase 2 — Employer onboarding, verification, admin

This phase is where the product gets its supply side, and it is the phase that
decides whether DevJobs is safe to exist.

## 2.1 The threat this phase is about

A Nepali job board's signature abuse is not spam and it is not SQL injection. It
is **a fake employer posting a plausible job to harvest CVs** — full name, phone
number, address, employment history, education, sometimes citizenship or passport
numbers — and then selling that list or running advance-fee recruitment scams
against the applicants.

The moment `registerEmployer` exists, that attack is one signup away. So
verification is not a phase 3 nicety. It ships in the same phase as onboarding, or
onboarding does not ship.

`companies.verified` already exists in the schema (`app/.server/db/schema.ts:74`)
and is currently decorative. It becomes the gate.

## 2.2 Company verification state machine

Following the expand-and-contract policy already documented in
`docs/architecture.md`: add `verification_status`, backfill from `verified`,
switch reads, drop `verified` in a later release.

```
unverified ──submit──> pending_review ──approve──> verified
                             │                        │
                             └───reject───> rejected  └──suspend──> suspended
                                              │                        │
                                              └────resubmit────────────┘
                                                     ↓
                                               pending_review
```

The rule that matters, enforced in `employer.ts`, not in the UI:

- **Any status may create and edit drafts.**
- **Only `verified` may publish.** `publishJob` throws
  `ServiceError('forbidden', ...)` otherwise.
- `suspended` closes all published jobs as a side effect of the transition.

Draft-but-cannot-publish is deliberate. A new employer can do all the work of
writing a posting while verification is pending, which keeps the funnel alive
without opening the harvesting hole.

New table:

```
company_verification_requests(
  id, company_id, submitted_by, registration_number, website_url,
  document_key,        -- R2 key, null until phase 4
  status, reviewer_id, reviewer_note, created_at, decided_at
)
```

Before phase 4 exists there is no document upload, so review is manual against
`registration_number` (PAN/VAT) and a working company website on a matching
domain. That is weak evidence and should be treated as such — the reviewer note
is required on approval, not optional.

## 2.3 Employer registration

`AuthService` gains `registerEmployer`, which in one transaction creates:

- `users` row with `role = 'employer'`
- `companies` row with `verification_status = 'unverified'`
- `company_members` row with `role = 'owner'`

Slug generation must handle collisions (`acme`, `acme-2`) inside the transaction.

Registration is rate limited (phase 1) and requires a verified email address
(phase 3). Until phase 3 lands, employer accounts are created but cannot submit a
verification request — an honest interim state, not a simulated one.

## 2.4 Admin surface

The `admin` role exists in `UserRole` (`app/.server/db/schema.ts:15`) and is used
nowhere. This phase gives it a job.

Routes under `/admin`, all guarded by `requireViewer(request, ['admin'])`:

- `/admin/companies` — verification queue, oldest first
- `/admin/companies/:id` — evidence, approve/reject with a required note
- `/admin/reports` — abuse reports on jobs (phase 5 adds the reporting form)

**Admin users are created by `scripts/create-admin.mjs` only.** There is no
self-service path to the admin role and no UI that grants it. The script requires
`DATABASE_URL` and prints nothing sensitive.

Every state change writes to `admin_actions(id, actor_id, subject_type,
subject_id, action, note, created_at)`. An audit log that nobody can edit from the
application is the only reason to trust a manual review process.

## 2.5 Tests

- `publishJob` from every non-`verified` status is forbidden, service-level, not UI-level
- Suspension closes published jobs
- Slug collision under concurrent registration
- A non-admin `GET /admin/companies` returns 403, not a redirect to a broken page
- An admin action always writes exactly one audit row, including on rejection

---

# Phase 3 — Email

## 3.1 The 100/day cap is a design input

Resend's free tier allows 3,000 messages a month but only 100 in a day. That cap
is also an attack surface: an attacker who can trigger sends can exhaust the day's
quota and lock out real password resets. Design for it explicitly.

Priority order when quota is tight:

1. Email verification on registration — also the anti-abuse control
2. Password reset
3. Application status changes to candidates — **batched into a daily digest**, not
   per event, specifically to fit the cap

A daily counter in the database, checked before send. When the cap is reached,
transactional mail (1 and 2) still sends and digests (3) are deferred to tomorrow.
Log every suppression.

## 3.2 Token design

Reuse the session pattern, which is already correct: random token to the user,
SHA-256 hash in the database.

```
email_tokens(token_hash PK, user_id, purpose, expires_at, used_at, created_at)
```

- `purpose` is `'verify'` or `'reset'`
- Verification expires in 24 hours, reset in 1 hour
- Single use — `used_at` set in the same transaction that consumes it
- **A successful password reset revokes every session.** `revokeAllUserSessions`
  already exists (`app/.server/auth/sessions.ts:98`) and is currently unused. This
  is its purpose.

## 3.3 Enumeration and abuse

Password reset returns an identical response whether or not the account exists.
Same status code, same body, same timing envelope.

Per-email cooldown of 15 minutes and per-IP limits from phase 1. Without the
cooldown, the daily cap becomes trivially exhaustible.

## 3.4 Deliverability

A verified sending domain is required; Resend will not send from a free mailbox
domain. SPF, DKIM and DMARC records must be in place before the first real
registration, or verification mail lands in spam and the funnel silently dies. Set
`DMARC` to `p=none` initially and tighten after observing reports.

## 3.5 Tests

Token single-use, expiry, wrong-purpose rejection, reset revoking all sessions,
identical response for existent and non-existent accounts, quota suppression
choosing transactional over digest. Mail sending is behind an interface with an
in-memory implementation for tests — no network in the test suite.

---

# Phase 4 — Resume uploads

## 4.1 Design

Presigned `PUT` directly to R2. **The file never passes through the Node process**,
which matters a great deal on a 512 MB instance.

1. `POST /api/uploads/resume` — server authorises the candidate, generates key
   `resumes/{userId}/{uuid}.pdf`, returns a presigned URL valid 5 minutes, pinned
   to `Content-Type: application/pdf` and a maximum `Content-Length`.
2. Browser `PUT`s the file to R2.
3. `POST /api/uploads/resume/confirm` — server verifies and records it.

Sign with `aws4fetch`, not the AWS SDK.

## 4.2 Validation

R2 cannot validate content, so the confirm step does it:

- `HEAD` the object for actual size, rejecting anything over 5 MB
- Ranged `GET` of the first 5 bytes, requiring `%PDF-`
- Store `sha256` to deduplicate re-uploads of the same file

A magic-byte check is not virus scanning and should not be described as such.
There is no free virus scanning in this design; the mitigation is that resumes are
never served inline — see below.

Limit: 3 stored resumes per candidate.

## 4.3 Serving — the rule that prevents scraping

**The bucket is never public.** Employers receive a short-lived presigned `GET`,
issued only when the requesting user is a member of a company that has an
application from that candidate. That single authorisation rule is what stops the
resume store from becoming a scrapeable database.

Responses set `Content-Disposition: attachment`, so a malicious PDF cannot render
in the site's origin.

Presigned GETs expire in 5 minutes and are generated per view, never stored or
emailed.

## 4.4 Deletion

Real deletion from R2, not a soft delete flag, on candidate request and on account
deletion. This is a data-protection requirement, not a cleanup nicety.

`parsePublicResumeUrl` (`app/domain/resume.ts`) stays. Some candidates would
rather link a hosted CV, and that path is already written and tested.

## 4.5 Also in this phase

Company logos move from pasted URLs to R2 uploads, which lets `img-src` tighten
from `https:` to `'self'` plus the R2 domain, closing the loose directive left
open in phase 1.3.

## 4.6 Tests

Presign scoped to the requesting user's prefix; an employer without an application
from candidate X cannot obtain a URL for X's resume; oversized upload rejected at
confirm; non-PDF with a `.pdf` name rejected by magic bytes; deletion removes the
R2 object; expired presigned URL rejected.

---

# Phase 5 — Operations and data protection

## 5.1 Backups, which are load-bearing

Turso's free plan has no point-in-time restore. Losing that database means real
people lose their application history. A backup is therefore part of the
application, not part of the runbook.

Nightly: export every table as gzipped NDJSON to R2 under
`backups/{YYYY-MM-DD}/{table}.ndjson.gz`, 14-day retention. At this data size that
is kilobytes. A logical export is chosen over a binary snapshot because it is
portable, diffable and restorable without Turso-specific tooling.

**A backup that has never been restored is not a backup.** `scripts/restore.mjs`
restores an export into a fresh local database, and restoring the most recent
backup is a quarterly checklist item.

## 5.2 Scheduled maintenance

One endpoint, `POST /internal/maintenance`, guarded by a shared secret in a header
and compared with `timingSafeEqual`. cron-job.org calls it nightly.

It runs: expired session cleanup (`deleteExpiredSessions` exists and is currently
unused), auto-closing jobs past `expires_at`, the FTS consistency check from phase
1.1, the retention sweep, and the backup.

A separate 10-minute ping to `/health/live` keeps the Render instance warm. Note
the arithmetic honestly: 750 free instance-hours against roughly 744 hours in a
month is zero headroom. One crash loop and the service is spun down for the rest
of the month.

## 5.3 Right to erasure — there is a bug blocking it

Account deletion is not implemented, and the schema as written would not let it
succeed. `application_events.actor_id` references `users` with
`onDelete: 'restrict'` (`app/.server/db/schema.ts:203`), so deleting a user with
any application history raises a foreign key violation.

Note the interaction with 1.8: if foreign keys are in fact unenforced against
Turso, the delete would *succeed* and leave dangling `actor_id` references
instead. Either outcome is wrong. Fix 1.8 first, so this behaviour is at least
deterministic before designing around it.

That is a functional blocker on a legal obligation, not a schema nitpick.

The fix is not to switch it to `cascade`, which would erase the employer's audit
trail of decisions they legitimately made. Instead:

- Add `users.deleted_at` and anonymise in place: name becomes `Deleted user`,
  email becomes a non-routable tombstone, password hash is cleared, all sessions
  revoked, profile row deleted, resumes deleted from R2.
- `application_events` rows survive with their `actor_id` intact, pointing at the
  tombstone.
- Applications are anonymised: cover letter and resume reference removed, status
  history retained.

Document this in the privacy policy in exactly these terms, because "we deleted
your account but kept a record that a decision was made" is a claim that has to be
made honestly and in advance.

## 5.4 Retention

Applications older than two years have cover letters and resume references purged,
status history retained. Sessions expire at 30 days and are swept nightly. Backups
roll off at 14 days. Logs are whatever Render retains on the free tier — which is
short, and is a reason not to treat logs as an audit trail.

## 5.5 Legal text

`app/routes/terms.tsx` and `app/routes/privacy.tsx` currently hold generic
placeholder text, which the README already flags as needing replacement before
public registration. That is now due.

Nepal's Individual Privacy Act 2018 (2075 BS) treats employment and identity
information as personal data, and holding CVs makes DevJobs a controller of it.
I am not qualified to tell you what compliance requires in detail and this
document should not be read as legal advice — get the text reviewed. What the
policy must at minimum describe accurately, because the code will make it true:
what is collected, who can see a resume and under what condition, how long
applications are retained, what deletion actually removes and what it preserves,
and a working contact address for requests.

A support channel must exist and be monitored before the first real registration.

## 5.6 Caching public pages

`app/root.tsx:45` sets `Cache-Control: private, no-store` on every response,
because the CSRF token rides in the root loader. That means a public job page can
never be cached, which is the one page that most wants to be.

Split it: issue the CSRF token only on routes that render a form, and let
anonymous responses on `/jobs` and `/jobs/:slug` send
`Cache-Control: public, s-maxage=60, stale-while-revalidate=300` with
`Vary: Cookie`. Behind Cloudflare's free tier that removes most anonymous traffic
from the origin — which, on a single 512 MB instance, is the cheapest capacity
available.

## 5.7 Cleanup

- Delete `index.php`, an empty leftover from the old static site
- Delete `coverage/`, stale output from the previous application — it still
  contains `coverage/domain/salary.ts.html` for a module that no longer exists
- Reconcile the two database defaults: `app/.server/db/client.ts:30` uses
  `file:./data/devjobs.db`, `app/.server/env.ts:53` uses `file:.data/devjobs.db`.
  Two different directories. One should be the single source.
- Add `npm audit --omit=dev` to CI, which the README already instructs
  contributors to run
- Delete `textScore` and `rankJobs` once the SQL path has carried real traffic

## 5.8 Test coverage

Forty unit tests over roughly 7,700 lines, and `app/routes/` — the HTTP boundary,
where authorisation mistakes actually occur — has none of its own. Add route-level
tests that call loaders and actions directly with constructed `Request` objects
and assert status codes for the unauthorised, wrong-role and wrong-owner cases.
Add a coverage gate to CI once the number is honest.

---

# Deployment topology

```
                     cron-job.org (free)
                    /                    \
       10-min ping /                      \ nightly POST
                  ↓                        ↓
        ┌──────────────────────────────────────────┐
        │  Render free web service (Singapore)     │
        │  Node 22 · React Router 8 · one instance │
        └───────┬───────────────┬──────────────────┘
                │               │
        libSQL/HTTP        S3 API (aws4fetch)
                │               │
                ↓               ↓
         Turso (free)     Cloudflare R2 (free)
         app database     resumes · logos · backups
                │
                └──→ Resend HTTP API (100/day)
                └──→ Sentry (5k events/month)
```

Environment variables added across these phases, all `sync: false` in
`render.yaml`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
`R2_BUCKET`, `RESEND_API_KEY`, `MAIL_FROM`, `SENTRY_DSN`, `MAINTENANCE_SECRET`.

No secret is ever committed. `.env.example` documents names only.

# When to stop being free

The $0 stack has a specific breaking point, and it is worth naming so the decision
is made deliberately rather than during an outage:

- **The first paying-attention employer.** The 15-minute spin-down and the
  zero-headroom instance-hour budget are not defensible once someone's hiring
  depends on the site. Render Starter is about $7/month and removes both.
- **More than ~80 emails a day.** That is the point where the digest batching stops
  absorbing the cap.
- **A second instance.** The in-process rate limiter and the boot-time migration
  both assume one process. Both have documented upgrade paths; neither is
  automatic.

# Open questions for review

1. Employer verification currently rests on a PAN/VAT number plus a matching
   website domain. Is there a Nepali company registry lookup that could be checked
   programmatically, even manually by the reviewer?
2. Should candidates be able to apply before verifying their email, or is
   verification a hard gate? A hard gate is safer for employers and costs
   conversion.
3. Two years is a guess for application retention. Is there a norm to match?
