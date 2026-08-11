# Architecture

## Runtime

- **Web / API** — Next.js 16 App Router on Vercel (Fluid Compute, Node 24 LTS).
- **DB / Auth** — Supabase Postgres + Supabase Auth. Multi-tenant via `workspace_id` JWT claim + RLS.
- **Queue** — Vercel Queues (durable, at-least-once). Job envelope defined in `@repurpose/contracts` (`JobEnvelope<TName, TPayload>`).
- **Scheduler** — Vercel Cron entries declared in `vercel.ts`.
- **Media** — Supabase Storage for source + transformed assets; Vercel Sandbox (or Vercel Function with ffmpeg-static) for transforms. Owned by Session B.
- **Secrets** — provider tokens in `@repurpose/token-vault` (AES-256-GCM); never in Postgres, never in logs.

## Packages

| Package | Owner | Purpose |
|---|---|---|
| `@repurpose/contracts` | A | Versioned shared types (`v1`) |
| `@repurpose/config` | A | Env validation, `PUBLISH_MODE`, `assertCanPublish` |
| `@repurpose/db` | A | Supabase clients, migrations, RLS helpers |
| `@repurpose/auth` | A | Session identity, workspace guards |
| `@repurpose/token-vault` | A | Encryption primitives + interface |
| `@repurpose/logging` | A | Structured logger, audit contract |
| `@repurpose/providers` | B | Meta + TikTok clients, OAuth, adapters |
| `@repurpose/workers` | B | Queue consumers, cron entrypoints |
| `@repurpose/ui` | C | Design system + primitives |
| `apps/web` | A shell / B API / C pages | Next.js App Router |

## Contract flow

1. UI (`apps/web`, C) calls Route Handler → returns `ApiResult<T>`.
2. Route Handler uses `@repurpose/auth` guards, then either reads via `@repurpose/db` (RLS-scoped user client) or enqueues a job via `@repurpose/workers`.
3. Worker (B) reads/writes with service client + token-vault; publish paths go through `assertCanPublish`.
4. Provider adapter (B) hits the official Meta or TikTok API.

## Tenancy

Every workspace-scoped row has a `workspace_id` FK. `auth.current_workspace_id()` reads the JWT claim; all app tables have RLS policies that require it to match. Service-role writes bypass RLS and MUST layer app-level authorization on top.

## Multi-provider capability model

`PROVIDER_CAPABILITIES` in `@repurpose/contracts/providers.ts` is the single source of truth for media kinds, max duration, aspect ratios, caption/hashtag limits, scheduling, first-comment, stories, reels. Adapters must never claim capabilities beyond this matrix.
