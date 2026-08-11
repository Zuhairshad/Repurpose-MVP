# Operations

## Environments

| Environment | Runs | Publish mode |
|---|---|---|
| Local dev | `pnpm dev`, local Supabase | `disabled` (override with intent only) |
| CI | GitHub Actions | forced `disabled` |
| Vercel preview | Every non-main push | `disabled` (auto-downgrades `live`) |
| Vercel production | `main` deploys | `live` only after deliberate approval |

## Deploy

```bash
vercel link
vercel env pull .env.local        # local dev
vercel deploy                     # preview
vercel deploy --prod              # production (Session A only)
```

`vercel.ts` is the single source of truth for build command, cron entries, and framework. Modify only via Session A change requests.

## Database

- Migrations live in `packages/db/migrations/NNNN_*.sql`.
- Applied locally via `supabase db reset` (uses `supabase/config.toml`).
- Production migrations run through Supabase's migration pipeline (Session A responsibility).
- Never edit an applied migration; add a new one.

## Queues + cron

- Vercel Queues consumed by handlers under `apps/web/src/app/api/queue/` (owned by Session B).
- Cron entries declared in `vercel.ts` and handled under `apps/web/src/app/api/cron/`.
- Every job records observability state into the `jobs` table with the `JobEnvelope` contract.

## Incidents

- Rotate `TOKEN_VAULT_KEY` → run `rotate` across every vault ref; publish audit event `admin.publish_mode_changed` if pausing.
- Set `PUBLISH_MODE=disabled` at the platform level to hard-stop outbound social publishing.

## Observability

- Structured JSON logs (`@repurpose/logging`) surface in Vercel Logs / Datadog.
- Audit trail in `audit_events`.
- Health probe: `GET /api/health` returns `{status, version, publishMode, contractsVersion}`.
