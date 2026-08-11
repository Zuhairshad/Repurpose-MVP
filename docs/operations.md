# Operations

## Environments

| Environment | Runs | Publish mode |
|---|---|---|
| Local dev | `pnpm dev`, local Supabase | `disabled` (override with intent only) |
| CI | GitHub Actions | forced `disabled` |
| Vercel preview | Every non-main push | `disabled` (auto-downgrades `live`) |
| Vercel production | `main` deploys | `live` only after deliberate approval AND `platform_flags.publish_mode` = `live` |

Effective mode = `platform_flags.publish_mode` override (if set) else env-derived mode. The DB override always wins; the env is the floor. Flip the override via `POST /api/admin/kill-switch { publishMode }` (platform admin only).

## Deploy

```bash
vercel link
vercel env pull .env.local        # local dev
vercel deploy                     # preview
vercel deploy --prod              # production (Session A only)
```

`vercel.ts` is the single source of truth for build command, cron entries, and framework. Modify only via Session A change requests.

Required env for a production deploy: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_VAULT_KEY`, `TOKEN_VAULT_KEY_VERSION`, `PUBLISH_MODE`, `APP_VERSION`.

## Database

- Migrations live in `packages/db/migrations/NNNN_*.sql`.
- Applied locally via `supabase db reset` (uses `supabase/config.toml`).
- Production migrations run through Supabase's migration pipeline (Session A responsibility).
- Never edit an applied migration; add a new one.

### Rollback procedures

Each migration is forward-only. Rollbacks are additive migrations that reverse the change; never mutate a landed file.

| Migration | Reverse |
|---|---|
| `0002_quotas.sql` | `drop table workspace_quotas cascade;` — safe; only affects quota bookkeeping. Any in-flight publish will re-bootstrap on the next `checkQuota`. |
| `0003_platform_flags.sql` | `drop table platform_flags cascade; alter table users drop column if exists is_platform_admin;` — WARNING: dropping `platform_flags` disables the kill switch. Only roll back if the schema itself is broken; prefer `update platform_flags set value = 'disabled' where key = 'publish_mode'` instead. |
| `0004_secret_material.sql` | `drop table secret_material cascade; drop function try_lock_vault_ref(text); drop function unlock_vault_ref(text);` — WARNING: destroys all encrypted tokens. Every workspace connection must reauthorize. Only acceptable if the vault key was compromised AND rotated in the same operation. |

Every rollback also requires a matching audit event and a coordination post.

## Queues + cron

- Vercel Queues consumed by handlers under `apps/web/src/app/api/queue/` (owned by Session B).
- Cron entries declared in `vercel.ts` and handled under `apps/web/src/app/api/cron/`.
- Every job records observability state into the `jobs` table with the `JobEnvelope` contract.

## Incidents

### Kill-switch drill (perform quarterly)

1. Confirm operator has `is_platform_admin = true` in `users`.
2. `POST /api/admin/kill-switch` with `{ "publishMode": "disabled" }` and a valid bearer token.
3. Verify response is `{ ok: true, data: { publishMode: "disabled", updatedAt } }` with an `x-request-id` header.
4. Verify `select value from platform_flags where key = 'publish_mode'` returns `"disabled"`.
5. Verify `audit_events` has a new row with `action = 'admin.publish_mode_changed'` and `metadata.publishMode = "disabled"`.
6. Hit any provider stub / worker and confirm it rejects with `publish_disabled` (HTTP 403).
7. Restore prior mode via the same route.

### Token vault key rotation

Cadence: rotate `TOKEN_VAULT_KEY` at least once every 12 months, and immediately on suspected compromise.

1. Generate a new 64-hex-char key: `openssl rand -hex 32`.
2. Increment `TOKEN_VAULT_KEY_VERSION`.
3. Deploy the new envs to Vercel with the OLD key retained temporarily as `TOKEN_VAULT_KEY_PREVIOUS` (for readers of old rows). Session A adds the multi-key adapter when we actually rotate; single-key deploys today should re-seal all rows in one batch during the deploy window.
4. Run a re-seal script: for each `ref` in `secret_material`, call `vault.rotate(ref, currentPlaintext)` — this appends a new row with the new key_version and stamps the previous row's `rotated_at`.
5. After all rows are rotated, drop `TOKEN_VAULT_KEY_PREVIOUS`.
6. Publish an audit event: `admin.publish_mode_changed` is reused only for publish-mode flips; add a dedicated `admin.key_rotated` when Session B needs it (contract addition, backward compatible).

### Quota reset

`workspace_quotas.period_start` is set at bootstrap and rolls over on the first `checkQuota` of each month. To force a reset:

```sql
update workspace_quotas
   set monthly_publications_used = 0,
       period_start = date_trunc('month', now())
 where workspace_id = $1;
```

Only use for support-driven remediation; log an audit event manually.

### General runbook

- Rotate `TOKEN_VAULT_KEY` → see above.
- Freeze publishing → kill-switch drill step 2.
- Roll back a bad deploy → `vercel rollback` + verify `/api/health` reports the previous `version`.

## Observability

- Structured JSON logs (`@repurpose/logging`) surface in Vercel Logs / Datadog.
- Audit trail in `audit_events`.
- Health probe: `GET /api/health` returns `{ status, version, publishMode, contractsVersion }`.
- Every response carries an `x-request-id` header (echoed from the client when present, else generated). Include in bug reports.
