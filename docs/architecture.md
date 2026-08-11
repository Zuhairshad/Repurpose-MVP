# Architecture

## Runtime

- **Web / API** — Next.js 16 App Router on Vercel (Fluid Compute, Node 24 LTS).
- **DB / Auth** — Supabase Postgres + Supabase Auth. Multi-tenant via `workspace_id` JWT claim + RLS.
- **Queue** — Vercel Queues (durable, at-least-once). Job envelope defined in `@repurpose/contracts` (`JobEnvelope<TName, TPayload>`).
- **Scheduler** — Vercel Cron entries declared in `vercel.ts`.
- **Media** — Supabase Storage for source + transformed assets; Vercel Sandbox (or Vercel Function with ffmpeg-static) for transforms. Owned by Session B.
- **Secrets** — provider tokens in `@repurpose/token-vault` (AES-256-GCM), rows in `secret_material`; never in `connections` or logs.

## Packages

| Package | Owner | Purpose |
|---|---|---|
| `@repurpose/contracts` | A | Versioned shared types (`v1`, currently `v1.1`) |
| `@repurpose/config` | A | Env validation, `PUBLISH_MODE`, `assertCanPublish`, DB-backed override |
| `@repurpose/db` | A | Supabase clients, migrations, RLS helpers, `quotas` |
| `@repurpose/auth` | A | Session identity, workspace guards |
| `@repurpose/token-vault` | A | AES-256-GCM primitives + Supabase-backed vault + `withRefreshLock` |
| `@repurpose/logging` | A | Structured logger, redaction, audit writer |
| `@repurpose/providers` | B | Meta + TikTok clients, OAuth, adapters |
| `@repurpose/workers` | B | Queue consumers, cron entrypoints |
| `@repurpose/ui` | C | Design system + primitives |
| `apps/web` | A shell / B API / C pages | Next.js App Router |

## Contract flow

1. UI (`apps/web`, C) calls Route Handler → returns `ApiResult<T>` via `withApi()`.
2. Route Handler uses `@repurpose/auth` guards, then either reads via `@repurpose/db` (RLS-scoped user client) or enqueues a job via `@repurpose/workers`.
3. Worker (B) reads/writes with service client + token-vault; publish paths go through `assertCanPublishWithDb` (checks env + `platform_flags.publish_mode`).
4. Provider adapter (B) hits the official Meta or TikTok API. Every module doing network I/O must co-locate an `assertCanPublish[WithDb]` call; enforced by `scripts/lint-publish-gate.ts`.

## Tenancy

Every workspace-scoped row has a `workspace_id` FK. `auth.current_workspace_id()` reads the JWT claim; all app tables have RLS policies that require it to match. Service-role writes bypass RLS and MUST layer app-level authorization on top.

### RLS helpers (from `0001_init.sql`)

- `auth.current_workspace_id() → uuid` — the current JWT's `workspace_id` claim.
- `auth.current_role() → workspace_role` — the current JWT's `role` claim.
- `auth.role_at_least(min workspace_role) → boolean` — true when the caller's role is ≥ `min` in the `owner > admin > editor > viewer` hierarchy.

Standard SELECT policy shape:

```sql
using (workspace_id = auth.current_workspace_id())
```

Standard mutation policy shape (writer roles only):

```sql
using (workspace_id = auth.current_workspace_id() and auth.role_at_least('editor'))
with check (workspace_id = auth.current_workspace_id() and auth.role_at_least('editor'))
```

### Admin-only tables (no anon/authenticated policies)

- `audit_events` — insert allowed for members; UPDATE/DELETE revoked (append-only).
- `platform_flags` — all grants revoked; only service-role reads/writes. Kill switch lives here.
- `secret_material` — all grants revoked; only service-role. Encrypted OAuth tokens.

## API gateway

`apps/web/src/lib/api/withApi.ts` wraps every route handler. Responsibilities:

- Injects `x-request-id` (echoes the client header when present).
- Attaches a request-scoped structured logger.
- Catches `AuthError` / `PublishBlockedError` / `QuotaExceededError` and maps to the `ErrorEnvelope` shape from `@repurpose/contracts`.
- Maps error codes to HTTP status: `unauthorized→401`, `forbidden|publish_disabled|publish_not_allowlisted|quota_exceeded→403`, `not_found→404`, `validation_failed→400`, `conflict→409`, `rate_limited→429`, `not_implemented→501`, everything else → `500`.
- All responses are `ApiResult<T> = { ok: true, data: T } | { ok: false, error: ErrorEnvelope }`.

## Multi-provider capability model

`PROVIDER_CAPABILITIES` in `@repurpose/contracts/v1/providers.ts` is the single source of truth for media kinds, max duration, aspect ratios, caption/hashtag limits, scheduling, first-comment, stories, reels. Adapters must never claim capabilities beyond this matrix. See `docs/security.md` § Capability matrix for the confidence labels attached to each capability.
