# DevJobs architecture

## System shape

DevJobs is a server-rendered React Router application deployed as one Node.js
service. It is intentionally a modular monolith: one repository, one runtime and
one relational database, with explicit module boundaries inside the process.
That keeps transactions and local development straightforward while the product
is still changing quickly. A service should be extracted only when its scaling,
availability or ownership requirements are demonstrably different.

The production artifact has two parts:

- `build/client/` contains browser assets and hydrated route modules.
- `build/server/index.js` contains the React Router request handler used by
  `@react-router/serve`.

GitHub Pages cannot run that server artifact. The supported deployment is a
Node-capable container service such as the Render service in `render.yaml`.

## Module boundaries

| Area                | Responsibility                                                  | May depend on                          |
| ------------------- | --------------------------------------------------------------- | -------------------------------------- |
| `app/domain/`       | Entities, validation, ranking, filtering and state transitions  | Standard language APIs only            |
| `app/.server/db/`   | libSQL client, Drizzle schema and migrations                    | Domain types and database libraries    |
| `app/.server/auth/` | Password hashing, session lifecycle and authorization services  | Domain and server database modules     |
| `app/routes/`       | HTTP boundary, loaders, actions, metadata and route composition | Domain, server services and components |
| `app/components/`   | Reusable presentation and interaction components                | Domain types and route-facing APIs     |

The dependency direction points inward. Domain modules must not import React,
React Router, storage, database or Node server modules. Components must not open
database connections. Route loaders and actions translate HTTP input into typed
service calls; server services own authorization and transaction boundaries.

## Request and rendering lifecycle

1. `@react-router/serve` receives the request and invokes the server bundle.
2. The matching route loader parses URL or form input at the HTTP boundary.
3. Server-only services authenticate the session and call repositories.
4. The server renders route data into HTML. React hydrates the same route tree
   in the browser and later navigations use React Router data requests.
5. Mutations run through route actions and trigger loader revalidation.

Server rendering is required for crawlable job pages, route-specific metadata
and useful HTML before JavaScript loads. Route modules must therefore avoid
browser globals during module evaluation and server rendering. Browser-only
enhancements belong in effects or client-specific APIs.

## Database and libSQL

`app/.server/db/client.ts` accepts two deployment modes through one adapter:

- Local development uses `file:.data/devjobs.db` by default.
- Production uses a remote libSQL URL in `DATABASE_URL` and its credential in
  `DATABASE_AUTH_TOKEN`.

Both production values are injected by the platform. They are declared with
`sync: false` in `render.yaml`, so credentials never enter source control. Do
not use the container's local database for production: its filesystem is
ephemeral and a replacement instance would lose the data. Keep database client
creation and cleanup at the server boundary rather than opening a client in
every loader.

## Migrations

`app/.server/db/migrate.ts` contains ordered, forward-only migrations. Each
migration runs in a write transaction and is recorded in `schema_migrations`
only after every statement commits. Migration IDs are immutable after release.

The runtime bootstrap applies pending idempotent migrations once before it
constructs the application services. For a single-instance deployment this
keeps first boot deterministic. Before scaling to multiple instances, move the
same `migrateDatabase` call into a platform release command so only one process
owns schema changes while new instances remain out of traffic.

Schema changes follow expand-and-contract:

1. Add backward-compatible tables, columns and indexes.
2. Deploy code that can read both old and new representations.
3. Backfill data with a restartable operation.
4. Switch all reads and writes to the new representation.
5. Remove obsolete data in a later release after the rollback window closes.

CI should exercise migrations against a new database and against a database at
the previous schema version. Production backups and restore procedures belong
to the libSQL provider; verify them before introducing destructive migrations.

## Sessions and authentication

Sessions are opaque random tokens. Only a SHA-256 token hash is stored in the
database; the browser receives the token in the `__Host-devjobs_session` cookie.
Production cookies are `Secure`, `HttpOnly`, `SameSite=Lax` and scoped to `/`.
Passwords are hashed with Argon2 and must never be logged or returned from a
loader.

Authorization is enforced inside server services, not only by hiding controls
in React. State-changing actions accept same-origin requests, validate all
input and return generic authentication errors. Session expiry cleanup can run
as a scheduled maintenance task; logout and password changes revoke sessions.

## CI and deployment

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`. It gates
deployment on a clean install, lint, generated route types, TypeScript, unit and
integration tests, the client/server build, and Chromium E2E tests. Render's
`checksPass` trigger starts a deployment only after those checks and the
production container build succeed.

The multi-stage `Dockerfile` builds with development dependencies, installs a
separate production dependency tree, and copies only runtime dependencies and
the React Router build into the final image. The process runs as the unprivileged
`node` user and receives `PORT` from the hosting platform.

Deployment sequence:

1. Merge a reviewed change after CI passes.
2. Render builds an immutable image from the commit.
3. Start the new instance; its bootstrap applies pending migrations once.
4. Wait for the database-aware readiness check.
5. Route traffic only after the instance is healthy.
6. Smoke-test search, job detail, sign-in and one authenticated mutation.

`/health/live` confirms that the Node process can answer requests.
`/health/ready` performs a minimal database check and is the container and
Render readiness probe. It returns no internal connection details.

## Rollback

For an application-only failure, redeploy the previous successful Render image
or commit. Keep at least one known-good image and its build metadata. A rollback
must use configuration compatible with that image.

Database rollback is not an automatic reverse migration. Forward migrations
must remain compatible with the previous application version throughout the
rollback window. If a data migration fails, stop traffic-changing work, restore
from the verified provider backup when necessary, and deploy a corrective
forward migration. Record the deployed commit, migration IDs and smoke-test
result for every release.
