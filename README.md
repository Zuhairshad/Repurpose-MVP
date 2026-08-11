# Arcpost

Arcpost is a content-routing workspace for creators, social teams, and agencies. It connects official TikTok, Instagram, and Facebook accounts, turns source content into explicit workflows, and keeps scheduling, publication outcomes, connection health, and backups in one place.

The public marketing site uses the Arcpost brand. Internal package names still use the historical `@repurpose/*` namespace for compatibility.

## Current status

This repository contains the MVP product shell, responsive dashboard, public marketing routes, OAuth-safe provider scaffolding, token-vault interfaces, database migrations/RLS helpers, worker contracts, and a Remotion-powered marketing hero.

Publishing is intentionally fail-closed. Local development, CI, and previews should use `PUBLISH_MODE=disabled`; no provider post should be treated as real until credentials, permissions, app review, storage, workers, and sandbox verification are complete.

## Stack

- Next.js **15.5.23** App Router (the lockfile is authoritative; older docs may say Next 16)
- TypeScript, React 19, pnpm 10, Node >= 22.11
- Supabase/Postgres for auth, persistence, RLS, storage helpers, and migrations
- Turborepo monorepo
- Remotion for the Arcpost route-control marketing composition
- Vercel deployment configuration and cron/outbox handlers

## Quick start

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local

# Optional: start local Supabase when working on database/auth flows.
pnpm dlx supabase start
pnpm --filter @repurpose/db migrate:local

# Safe local mode: no outbound publishing.
PRODUCT_DATA_SOURCE=mock PUBLISH_MODE=disabled pnpm dev
```

Open `http://localhost:3000`. The health endpoint is available at:

```bash
curl http://localhost:3000/api/health
```

`PRODUCT_DATA_SOURCE=mock` is for development/test scenarios only and must never be enabled in production. The default data source is `api`.

## Useful commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Run all development apps in parallel |
| `pnpm typecheck` | Typecheck all packages |
| `pnpm lint` | Run repository lint tasks |
| `pnpm test` | Run package and application tests |
| `pnpm build` | Build the complete workspace |
| `pnpm --filter @repurpose/web video:studio` | Open the Remotion composition studio |
| `pnpm --filter @repurpose/web video:render` | Render the Arcpost hero MP4 |
| `pnpm --filter @repurpose/web clean` | Remove generated web build output |

## Product routes

Public routes include `/`, `/features`, `/integrations`, `/pricing`, `/how-it-works`, `/login`, `/signup`, `/privacy`, and `/terms`.

Authenticated product routes include `/overview`, `/workflows`, `/content`, `/connections`, `/calendar`, `/clips`, `/templates`, `/activity`, `/settings/*`, `/onboarding`, `/backups`, `/upgrade`, `/help`, and the authorization-gated `/admin` surface.

## Repository layout

```text
apps/web/                 Next.js application, routes, UI composition, Remotion assets
packages/contracts/       Versioned shared contracts
packages/config/          Environment validation and publish-mode gates
packages/db/              Migrations, Supabase client/helpers, RLS tests
packages/auth/            Session identity and workspace authorization
packages/token-vault/     AES-256-GCM token-vault interface and adapters
packages/logging/         Structured logging and audit contracts
packages/providers/       Official provider adapter boundaries
packages/workers/         Queue/job and scheduler entrypoints
packages/ui/              Shared design tokens, primitives, and responsive styles
docs/                     Architecture, security, operations, and ownership notes
```

## Environment and publishing safety

Copy `.env.example` and provide only server-side secrets in `.env.local`. Never expose provider secrets, access tokens, refresh tokens, vault keys, service-role keys, or webhook secrets through `NEXT_PUBLIC_*` variables.

`PUBLISH_MODE` has three states:

- `disabled`: outbound provider calls are blocked (default for dev, CI, and preview)
- `sandbox`: calls are limited to `SANDBOX_ALLOWLIST_HANDLES`
- `live`: production publishing, requiring deliberate approval and server-side controls

Workers must pass the publish gate before provider mutations. See [`docs/security.md`](docs/security.md) and [`docs/operations.md`](docs/operations.md).

## Security model

- Official OAuth/API integrations only; no scraping or social passwords
- Workspace-scoped authorization and Postgres RLS
- AES-256-GCM token encryption with key-version metadata
- Single-use OAuth state, callback validation, refresh locking, and webhook verification boundaries
- Idempotent job contracts, retry classification, audit events, and a publish kill switch
- Private media by default, with signed URL boundaries planned for production storage

## Production-readiness checklist

The UI and safety scaffolding are not a declaration that live publishing is ready. Before a production launch, complete and verify:

### Infrastructure and data

- Provision production Supabase, apply every migration in order, and run the real RLS/authorization suites against it.
- Provision private media storage and the production media-processing runtime; verify size, redirect, codec, and timeout limits.
- Run a durable queue/worker deployment and prove cron, outbox, retry, dead-letter, and reconciliation behavior after restart.
- Configure distributed provider/account rate limiting and durable publish intent so retries cannot duplicate posts.

### Provider access

- Create Meta and TikTok applications, configure exact production callback URLs, and complete required app review/audit/consent steps.
- Verify eligible Instagram business/creator accounts, Facebook Pages, TikTok creator accounts, scopes, expiry/refresh behavior, and every capability in the matrix.
- Run sandbox smoke tests with allowlisted accounts for connect, refresh, ingest, schedule, publish, failure, retry, revoke, and reconnect.

### Operations and security

- Set production secrets in the deployment provider; use a real `TOKEN_VAULT_KEY`, rotate it under the documented procedure, and confirm access is server-only.
- Configure `APP_URL`, `CRON_SECRET`, webhook verification, observability, alerts, backups, and incident ownership.
- Exercise the publish kill switch and rollback procedure before enabling any live mode.
- Perform a security review of OAuth, tenant boundaries, media fetch/transcode isolation, webhook idempotency, and admin authorization.

### Quality gates

- Run install validation, formatting/lint, typecheck, unit/integration tests, provider contract tests, database/RLS tests, worker tests, and production build.
- Run Playwright flows and accessibility checks at desktop, tablet, and mobile viewports; inspect screenshots and browser console/network output.
- Verify migrations, generated types, API routes, worker entrypoints, deployment cron configuration, and production mock exclusion.
- Document the exact approved publish mode and remaining provider limitations in the release record.

Until these checks are complete, keep `PUBLISH_MODE=disabled` or use only a tightly allowlisted sandbox.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — system boundaries and package responsibilities
- [`docs/security.md`](docs/security.md) — token vault, RLS, publish gate, threat model, and capability matrix
- [`docs/operations.md`](docs/operations.md) — environments, deployment, migrations, kill switch, incidents, and observability
- [`docs/ownership.md`](docs/ownership.md) — file ownership and integration protocol

## License

Private MVP repository. Licensing and distribution terms are not yet published.
