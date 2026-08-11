# Security

## Provider access

- Only official Meta Graph API (Instagram, Facebook) and TikTok Content Posting API.
- Never scrape, use browser-cookie automation, collect user passwords, or call undocumented endpoints.
- OAuth only. Provider tokens never leave the token vault except at the moment of a signed request.

## Token vault

- AES-256-GCM at rest, key from `TOKEN_VAULT_KEY` (32 bytes hex).
- `TokenVault` interface (`put | get | rotate | revoke`) in `@repurpose/token-vault`.
- Ephemeral in-memory implementation ships in the gate. Session A replaces with Supabase `secrets`-schema-backed store before live enable.
- Vault refs (opaque UUIDs) are stored in Postgres; tokens are not.

## Safe-publish mode (`@repurpose/config`)

`PUBLISH_MODE` gates every outbound publish:

| Mode | Behavior |
|---|---|
| `disabled` | `assertCanPublish` throws `publish_disabled`. Default in dev, CI, preview. |
| `sandbox` | Allowed only for handles in `SANDBOX_ALLOWLIST_HANDLES`. |
| `live` | Production. Requires deliberate deploy approval. CI + preview downgrade `live` to a safer mode. |

Every worker publish must call `assertCanPublish({provider, handle})` before touching a provider client. Bypass = incident.

## Row-level security

All app tables have RLS enabled. `auth.current_workspace_id()` + `auth.role_at_least(min)` guard SELECT/UPDATE. `audit_events` is append-only (`update`/`delete` revoked from `anon`, `authenticated`, `public`).

## Logging & audit

- Structured JSON logs. `@repurpose/logging` redacts common secret keys before emit.
- Audit trail via `audit_events` for workspace mutations, connections, publications, and admin actions.
- No provider tokens, signed URLs, or private content in logs.

## Secrets in the repo

- `.env` and `.env.local` are gitignored.
- `.env.example` never contains real secrets.
- CI env sets `PUBLISH_MODE=disabled` and a dummy `TOKEN_VAULT_KEY`.
