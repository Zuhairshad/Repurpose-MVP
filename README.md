# Repurpose MVP

Content repurposing platform for Instagram, Facebook, and TikTok.

Built with Next.js 16 (App Router), TypeScript, Supabase (Postgres + Auth), and Vercel (Fluid Compute, Queues, Cron). Multi-tenant via workspace-scoped RLS.

## Three-session build model

This repository is developed by three parallel agent sessions coordinated via git worktrees:

| Session | Branch | Ownership |
|---------|--------|-----------|
| A — Core & Integration | `main` | Scaffold, shared contracts, DB schema, auth, config, CI, integration |
| B — Platform & Automation | `agent/platform` | Provider adapters, OAuth, webhooks, ingestion, workers, scheduler |
| C — Product UI & Verification | `agent/product` | Design system, application UI, mocks, accessibility, browser tests |

Agent worktrees are nested under `.worktrees/` in this checkout (gitignored) so everything lives in one folder:

- `./`                     — main (Session A)
- `./.worktrees/platform/` — agent/platform (Session B)
- `./.worktrees/product/`  — agent/product (Session C)

See `docs/ownership.md` for the ownership manifest and the request/response protocol between sessions. Live coordination happens on a shared board under `$GIT_COMMON_DIR/coordination/` (not tracked; visible from every worktree).

## Getting started

```bash
pnpm install
cp .env.example .env.local

# Local Supabase (optional for the gate; required for DB work)
pnpm dlx supabase start
pnpm --filter @repurpose/db migrate:local

pnpm dev
curl http://localhost:3000/api/health
```

## Safe-publish mode

`PUBLISH_MODE` gates all outbound social publishing:

- `disabled` — no provider calls escape the process (default in dev, CI, preview)
- `sandbox` — allowed only for handles in `SANDBOX_ALLOWLIST_HANDLES`
- `live` — production, requires a deliberate deploy approval

Workers must go through `assertCanPublish()` from `@repurpose/config`. See `docs/security.md`.

## Repository layout

```
apps/web/                 Next.js 16 App Router
packages/contracts/       Shared versioned types (v1)
packages/config/          Env validation, PUBLISH_MODE, flags
packages/db/              Supabase schema, migrations, generated types, RLS helpers
packages/auth/            Supabase Auth session identity, workspace guards
packages/token-vault/     AES-256-GCM token vault interface + impl
packages/logging/         Structured logger + audit contract
packages/ui/              Design system (Session C)
packages/providers/       Provider adapters (Session B)
packages/workers/         Queue jobs and scheduler entrypoints (Session B)
docs/                     Architecture, security, operations, ownership
```
