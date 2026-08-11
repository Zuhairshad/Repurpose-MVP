-- 0005_oauth_webhooks_outbox.sql
-- Session B's durability substrate: OAuth state, webhook idempotency,
-- ingest cursors, publish attempt log, transactional outbox.
-- Session A owns this file (accepted from request b-migration-0005 verbatim).

set search_path = public;

-- OAuth state store: single-use, expires quickly. State is the primary key so
-- replayed callbacks collide on insert; consumed_at is stamped at exchange
-- time to fail-fast on a second use of the same state.
create table oauth_transactions (
  state          text primary key,
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  user_id        uuid not null references users(id) on delete cascade,
  provider       provider_id not null,
  code_verifier  text not null,
  redirect_uri   text not null,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  consumed_at    timestamptz
);
create index oauth_transactions_workspace_idx on oauth_transactions(workspace_id, provider);
create index oauth_transactions_expires_idx   on oauth_transactions(expires_at);

-- Webhook idempotency + audit. Not workspace-scoped (delivery arrives before
-- we know the workspace). Same lockdown posture as platform_flags: service
-- role only.
create table webhook_deliveries (
  id              bigserial primary key,
  provider        provider_id not null,
  delivery_id     text not null,
  signature_ok    boolean not null,
  received_at     timestamptz not null default now(),
  processed_at    timestamptz,
  dedupe_key      text not null,
  raw_meta        jsonb not null default '{}',
  unique (provider, dedupe_key)
);
create index webhook_deliveries_recent_idx on webhook_deliveries(provider, received_at desc);

-- Per-account ingest cursor with overlap window.
create table ingest_cursors (
  connected_account_id uuid primary key references connected_accounts(id) on delete cascade,
  workspace_id         uuid not null references workspaces(id) on delete cascade,
  cursor               text,
  overlap_seconds      int not null default 300,
  checkpoint_at        timestamptz not null default now()
);
create index ingest_cursors_workspace_idx on ingest_cursors(workspace_id);

-- Idempotent publish attempt log.
create table publication_attempts (
  id               uuid primary key default gen_random_uuid(),
  publication_id   uuid not null references publications(id) on delete cascade,
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  attempt_no       int not null,
  idempotency_key  text not null,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  outcome          text check (outcome in ('succeeded','failed','unknown')),
  provider_post_id text,
  error            jsonb,
  unique (publication_id, attempt_no),
  unique (idempotency_key)
);
create index publication_attempts_pub_idx on publication_attempts(publication_id);

-- Transactional outbox for queue enqueue.
create table outbox (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  topic         text not null,
  payload       jsonb not null,
  available_at  timestamptz not null default now(),
  delivered_at  timestamptz,
  attempts      int not null default 0,
  last_error    jsonb,
  created_at    timestamptz not null default now()
);
create index outbox_pending_idx    on outbox(available_at) where delivered_at is null;
create index outbox_workspace_idx  on outbox(workspace_id, created_at desc);

-- Helpful composite index on jobs for the worker sweeper.
create index if not exists jobs_next_attempt_idx
  on jobs (workspace_id, state, next_attempt_at);

-- RLS.
alter table oauth_transactions   enable row level security;
alter table webhook_deliveries   enable row level security;
alter table ingest_cursors       enable row level security;
alter table publication_attempts enable row level security;
alter table outbox               enable row level security;

-- webhook_deliveries has no workspace_id; service-role only.
revoke all on webhook_deliveries from public, anon, authenticated;

do $$
declare
  t text;
  tables text[] := array[
    'oauth_transactions','ingest_cursors','publication_attempts','outbox'
  ];
begin
  foreach t in array tables loop
    execute format($p$
      create policy %I_select on %I for select using (workspace_id = auth.current_workspace_id());
      create policy %I_write  on %I for all using (
        workspace_id = auth.current_workspace_id() and auth.role_at_least('editor')
      ) with check (
        workspace_id = auth.current_workspace_id() and auth.role_at_least('editor')
      );
    $p$, t, t, t, t);
  end loop;
end $$;
