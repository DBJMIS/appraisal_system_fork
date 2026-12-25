# DBJ Ascend: Employee Performance Appraisal Portal

Internal Next.js application for the DBJ appraisal cycle: workplans, check-ins, mid-year review, self and manager assessment, competency scoring, Adobe Sign sign-off, HR administration, 360 feedback and reporting.

## Stack

- **Next.js 16** (App Router) and **TypeScript**
- **Tailwind CSS** with shadcn-style components
- **NextAuth v4** (JWT sessions): Microsoft Entra ID sign-in; an optional username and password login exists for UAT only and is disabled in production
- **Supabase** PostgreSQL. All database access runs on the server with the service-role key; the browser never talks to Supabase directly
- **Dynamics 365 / Dataverse** as the HR source (employees and reporting lines)
- **Adobe Acrobat Sign** for appraisal sign-off; **Microsoft Graph** for email
- **Vitest** for unit, route and component tests; **PGlite** to replay every migration on a scratch database

## Project structure

```
/app             Pages and API routes (App Router)
  /appraisals    Appraisal list and the appraisal workspace (/appraisals/[id]); older per-stage URLs redirect here
  /admin         HR Administration
  /hr            HR reporting pages
  /feedback      360 feedback
  /api           Server routes; each checks the caller's role and relationship to the appraisal
/components      UI components by area (appraisal, admin, dashboard, feedback, layout, ui, ...)
/lib             Server and shared logic
  supabase/server.ts   Service-role Supabase client (server only; fails closed without configuration)
  auth.ts, auth-options.ts, route-guards.ts   Session, current user and role guards
  appraisal-workflow.ts                       Appraisal status transitions
  adobe-sign*.ts, signoff-*.ts                E-signature lifecycle and reconciliation
  dynamics-*.ts, reporting-structure.ts       HRMIS (Dataverse) access
/supabase
  /migrations    Forward-only schema history (see docs/database-deployment.md before applying)
  /preflight     Read-only production pre-flight checks
  /admin         Guarded manual scripts (never part of the migration chain)
/scripts/db      Migration replay and schema register tooling
/tests           Vitest suites (api, lib, components, db, static)
/docs            Operational documentation
```

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the values. `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are required; without them the server returns a configuration error rather than running with reduced privileges.
3. `npm run dev`, then sign in at [/login](http://localhost:3000/login) with Microsoft.

In development only, `SEED_USER_EMAIL` lets you act as an existing `app_users` row without signing in. It is ignored in every other environment.

## Documentation

- [Production configuration](docs/production-configuration.md): environment variables, sessions, Adobe Sign webhook registration
- [Database deployment](docs/database-deployment.md): migration state, pre-flight, deployment order, rollback, retirement plan
- [Architecture register](docs/architecture-register.md): the authoritative implementation of each capability and the legacy register
- [Operations and recovery](docs/operations-and-recovery.md): audit authority, transaction boundaries, e-signature recovery
- [HRMIS readiness](docs/hrmis-readiness.md): Dynamics dependencies and the path to another HR system
- [Remediation register](docs/remediation-register.md): production-readiness findings and their status

## Scripts

- `npm run dev`: development server
- `npm run build`: production build
- `npm run start`: start the production build
- `npm run lint`: ESLint (flat config, `eslint.config.mjs`)
- `npm run typecheck`: TypeScript without emitting
- `npm test`: the full Vitest suite, including the migration replay
- `node scripts/db/replay-migrations.mjs`: replay every migration on an empty scratch database and report the result
