# Security

## Provider access

- Only official Meta Graph API (Instagram, Facebook) and TikTok Content Posting API.
- Never scrape, use browser-cookie automation, collect user passwords, or call undocumented endpoints.
- OAuth only. Provider tokens never leave the token vault except at the moment of a signed request.

## Token vault

- AES-256-GCM at rest, key from `TOKEN_VAULT_KEY` (64 hex chars = 32 bytes).
- `TokenVault` interface (`put | get | rotate | revoke | withRefreshLock`) in `@repurpose/token-vault`.
- Production adapter is `createSupabaseVault(...)` — rows stored in `secret_material` (see `0004_secret_material.sql`). Service-role only; no anon/authenticated policies.
- Every row records `key_version` (env `TOKEN_VAULT_KEY_VERSION`, default 1) so a future key rotation can decrypt historical rows.
- `withRefreshLock(ref, fn)` wraps every OAuth refresh call. Session-scoped `pg_try_advisory_lock` prevents two workers from racing on the same `refresh_token` (which most providers invalidate on second use).
- In-memory adapter (`createInMemoryVault`) is for unit tests only. Do not import into production code paths.

## Safe-publish mode (`@repurpose/config`)

`PUBLISH_MODE` gates every outbound publish:

| Mode | Behavior |
|---|---|
| `disabled` | `assertCanPublish` throws `publish_disabled`. Default in dev, CI, preview. |
| `sandbox` | Allowed only for handles in `SANDBOX_ALLOWLIST_HANDLES`. |
| `live` | Production. Requires deliberate deploy approval. CI + preview downgrade `live` to a safer mode. |

Workers must call `assertCanPublishWithDb({provider, handle}, service, env)` — the DB-aware variant — before touching a provider client. It composes the `platform_flags.publish_mode` runtime override with the env-derived mode; the more restrictive of the two wins. The kill switch (`POST /api/admin/kill-switch`) flips the DB row.

Every request-scoped read is fresh — there is no override cache. A stale cached `live` would defeat the kill switch. Do not add one.

CI enforces the pattern via `scripts/lint-publish-gate.ts` — any file under `packages/providers/**` that calls `fetch` / `axios` / `undici` / `node:http[s]` without a co-located `assertCanPublish[WithDb]` fails the `publish-gate-lint` job. Opt out with `// publish-gate: exempt <reason>` only when the network call cannot publish (e.g. OAuth token exchange, health probe).

## Row-level security

All app tables have RLS enabled. `auth.current_workspace_id()` + `auth.role_at_least(min)` guard SELECT/UPDATE.

- `audit_events` is append-only (`update`/`delete` revoked from `anon`, `authenticated`, `public`).
- `platform_flags` and `secret_material` have zero policies for `anon`/`authenticated` — all grants revoked. Only the service-role client sees rows.

RLS is proven end-to-end by two suites under the M7 `supabase-integration` CI job:

- `packages/auth/src/idor.test.ts` — cross-workspace SELECT returns 0 rows; cross-workspace INSERT is rejected.
- `packages/db/src/rls.test.ts` — authenticated clients cannot read or write `platform_flags` or `secret_material` even for their own workspace.

## Logging & audit

- Structured JSON logs. `@repurpose/logging` redacts common secret keys before emit.
- Audit trail via `audit_events` for workspace mutations, connections, publications, and admin actions (kill-switch flips are `admin.publish_mode_changed`).
- No provider tokens, signed URLs, or private content in logs.

## Secrets in the repo

- `.env` and `.env.local` are gitignored.
- `.env.example` never contains real secrets.
- CI env sets `PUBLISH_MODE=disabled`, a dummy `TOKEN_VAULT_KEY`, and `TOKEN_VAULT_KEY_VERSION=1`.

## Capability matrix

Confidence labels (from Prompt A):

- `VERIFIED_AVAILABLE` — reachable via official docs, no partner tier.
- `VERIFIED_WITH_REVIEW_OR_PERMISSION` — official API but requires app review or special permission.
- `CREDENTIAL_DEPENDENT` — available only for eligible business/creator account types.
- `PARTNER_OR_PRIVATE_ACCESS_POSSIBLE` — advertised only to partners; assume unavailable unless partner.
- `NOT_AVAILABLE_VIA_OFFICIAL_API` — do not attempt; would require scraping.
- `REQUIRES_CONFIRMATION` — needs Session B verification against current docs before enabling.

Values below reflect the `PROVIDER_CAPABILITIES` matrix in `@repurpose/contracts/v1/providers.ts`; Session B updates this table as adapters land.

| Capability | Instagram | Facebook | TikTok |
|---|---|---|---|
| Image post | VERIFIED_WITH_REVIEW_OR_PERMISSION (`instagram_content_publish`, IG Business/Creator only) | VERIFIED_WITH_REVIEW_OR_PERMISSION (Page publish scopes) | NOT_AVAILABLE_VIA_OFFICIAL_API (Content Posting API is video-only) |
| Video / Reel | VERIFIED_WITH_REVIEW_OR_PERMISSION (Reels ≤ 90s) | VERIFIED_WITH_REVIEW_OR_PERMISSION (Reels ≤ 240s) | VERIFIED_WITH_REVIEW_OR_PERMISSION (Content Posting API, ≤ 600s) |
| Carousel | VERIFIED_WITH_REVIEW_OR_PERMISSION (Instagram containers) | VERIFIED_WITH_REVIEW_OR_PERMISSION (Page multi-photo) | NOT_AVAILABLE_VIA_OFFICIAL_API |
| Text-only post | NOT_AVAILABLE_VIA_OFFICIAL_API | VERIFIED_WITH_REVIEW_OR_PERMISSION (Pages) | NOT_AVAILABLE_VIA_OFFICIAL_API |
| Stories | REQUIRES_CONFIRMATION (Graph API Stories publish, IG only) | NOT_AVAILABLE_VIA_OFFICIAL_API (Page stories unsupported) | NOT_AVAILABLE_VIA_OFFICIAL_API |
| Scheduling (server-side) | VERIFIED_WITH_REVIEW_OR_PERMISSION (Container `scheduled_publish_time`) | VERIFIED_WITH_REVIEW_OR_PERMISSION (`scheduled_publish_time`) | CREDENTIAL_DEPENDENT (Direct Post supports `schedule_time` for eligible accounts) |
| First comment | VERIFIED_WITH_REVIEW_OR_PERMISSION (IG comments API) | NOT_AVAILABLE_VIA_OFFICIAL_API | NOT_AVAILABLE_VIA_OFFICIAL_API |
| Insights / analytics | VERIFIED_WITH_REVIEW_OR_PERMISSION (`instagram_manage_insights`) | VERIFIED_WITH_REVIEW_OR_PERMISSION (`read_insights`) | REQUIRES_CONFIRMATION (Research/Analytics API tiered) |
| Comment moderation | VERIFIED_WITH_REVIEW_OR_PERMISSION | VERIFIED_WITH_REVIEW_OR_PERMISSION | NOT_AVAILABLE_VIA_OFFICIAL_API |
| DM automation | PARTNER_OR_PRIVATE_ACCESS_POSSIBLE (Messenger platform tiers) | PARTNER_OR_PRIVATE_ACCESS_POSSIBLE | NOT_AVAILABLE_VIA_OFFICIAL_API |
