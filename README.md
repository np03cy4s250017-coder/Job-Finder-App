# DevJobs

DevJobs is a server-rendered hiring product for Nepal's technology market. Candidates can search, save, apply, and track applications; employer teams can publish salary-transparent roles and move applicants through a constrained hiring pipeline.

Search state is encoded in the URL and ranked across title, skills, company, location, and description. Facet counts are calculated against the other active filters, so the interface does not offer choices that lead to an unexpected empty result.

## Product surface

- Public, crawlable job and company pages with route metadata and `JobPosting` structured data.
- URL-driven ranked search, honest facets, salary filtering, sorting, and pagination.
- Candidate accounts, saved jobs, applications, status timelines, withdrawal, and vetted public resume links.
- Employer workspaces, draft/publish/close controls, applicant review, and tested legal status transitions.
- Argon2id passwords, opaque database sessions, role checks, same-origin CSRF protection, safe redirects, and security headers.
- Responsive keyboard-accessible UI, reduced-motion support, route announcements, and automated Axe checks.

## Architecture

This is a typed modular monolith built with React 19, React Router 8 Framework Mode, TypeScript, Drizzle ORM, libSQL, Zod, Vitest, and Playwright.

- `app/domain/` contains pure job ranking, filtering, validation, and application state transitions.
- `app/.server/` owns environment validation, migrations, database access, authentication, and authorized services.
- `app/routes/` is the HTTP boundary: server loaders, mutation actions, metadata, and route composition.
- `app/components/` contains reusable presentation and browser interactions.
- `e2e/` covers the critical candidate/employer journey, shareable search, accessibility, and responsive layouts.

See [docs/architecture.md](docs/architecture.md) for dependency rules, migration policy, deployment, and rollback details.

## Local development

Prerequisite: Node.js 22.22 or newer.

```bash
npm ci
cp .env.example .env
npm run dev
```

The default development database is `.data/devjobs.db`. Migrations and demo data are applied on first boot.

Demo accounts:

| Role | Email | Password |
| --- | --- | --- |
| Candidate | `candidate@devjobs.local` | `Candidate!2026` |
| Employer | `employer@devjobs.local` | `Employer!2026` |

Do not enable demo seeding in a public production database.

## Quality gates

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm audit --omit=dev
```

CI runs the same checks, installs Chromium, builds the production container, and uploads the Playwright report.

## Deployment

GitHub Pages cannot host the server runtime. Build the included `Dockerfile` on a Node-capable service or use `render.yaml` with a remote libSQL database.

Required production configuration:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Remote libSQL URL; do not use the container filesystem for production data. |
| `DATABASE_AUTH_TOKEN` | Credential for the remote database. |
| `SESSION_SECRET` | At least 32 random characters; production boot fails without it. |
| `APP_URL` | Canonical public origin used in metadata. |
| `SEED_DEMO` | Set to `false` in production. |

The service exposes `/health/live` and database-aware `/health/ready` probes.

Before accepting public registrations, replace the generic legal/operator text with reviewed policy details and publish a support channel. Email verification, password recovery, distributed rate limiting, abuse operations, employer onboarding, and managed document storage are deliberate next production capabilities, not simulated UI.
