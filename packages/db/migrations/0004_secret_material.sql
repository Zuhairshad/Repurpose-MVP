-- 0004_secret_material.sql
-- Encrypted secret storage backing @repurpose/token-vault. AES-256-GCM
-- ciphertext + IV + auth tag land here alongside the key version used to
-- seal them. Session A owns this file.
--
-- Only the service-role client reads or writes this table; no anon or
-- authenticated policies. Rotating a secret writes a new row and marks the
-- previous row as rotated_at; get() always returns the latest row for a ref.

set search_path = public;

create table secret_material (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  ref          text not null,
  key_version  integer not null,
  iv           text not null,
  tag          text not null,
  ciphertext   text not null,
  hint         text,
  created_at   timestamptz not null default now(),
  rotated_at   timestamptz
);

create index secret_material_ref_latest_idx
  on secret_material (ref, created_at desc);

create index secret_material_workspace_idx
  on secret_material (workspace_id);

alter table secret_material enable row level security;

-- No policies for anon/authenticated: all access goes through the
-- service-role client in @repurpose/token-vault. Same posture as
-- platform_flags (see 0003_platform_flags.sql).
revoke all on secret_material from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Refresh serialization: session-scoped advisory locks keyed by ref hash.
--
-- The token-vault's withRefreshLock(ref, fn) wraps OAuth refresh calls so a
-- provider never sees two concurrent refresh_token uses (which typically
-- invalidates the older one). We use pg_try_advisory_lock (session-scoped
-- + non-blocking) rather than pg_advisory_xact_lock because Supabase's REST
-- transport gives us one statement per request; the JS wrapper acquires,
-- runs its callback, then releases. Callers that lose the race should back
-- off — this primitive is intentionally not a queue.
-- ---------------------------------------------------------------------------
create or replace function try_lock_vault_ref(p_ref text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select pg_try_advisory_lock(hashtext(p_ref))
$$;

create or replace function unlock_vault_ref(p_ref text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select pg_advisory_unlock(hashtext(p_ref))
$$;

revoke all on function try_lock_vault_ref(text) from public, anon, authenticated;
revoke all on function unlock_vault_ref(text) from public, anon, authenticated;
