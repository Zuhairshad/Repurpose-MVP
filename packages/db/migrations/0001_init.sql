-- 0001_init.sql
-- Base schema for the Repurpose MVP: multi-tenant workspaces with RLS.
-- Session A owns this file. Session B/C must open a change request to modify it.

set search_path = public;

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type workspace_role as enum ('owner', 'admin', 'editor', 'viewer');
create type provider_id as enum ('instagram', 'facebook', 'tiktok');
create type connection_status as enum ('active', 'needs_reauth', 'revoked', 'expired');
create type media_kind as enum ('image', 'video', 'carousel', 'text');
create type publication_state as enum (
  'pending', 'uploading', 'processing', 'scheduled',
  'published', 'failed', 'cancelled'
);
create type job_state as enum (
  'queued', 'running', 'succeeded', 'failed', 'retrying', 'dead_letter'
);

-- ---------------------------------------------------------------------------
-- Helper: extract workspace_id claim
-- ---------------------------------------------------------------------------
create or replace function auth.current_workspace_id() returns uuid
language sql stable
as $$
  select nullif((auth.jwt() ->> 'workspace_id')::text, '')::uuid
$$;

create or replace function auth.current_role() returns workspace_role
language sql stable
as $$
  select nullif((auth.jwt() ->> 'role')::text, '')::workspace_role
$$;

create or replace function auth.role_at_least(min workspace_role) returns boolean
language sql stable
as $$
  select case
    when auth.current_role() is null then false
    when auth.current_role() = 'owner'  then true
    when auth.current_role() = 'admin'  then min in ('admin','editor','viewer')
    when auth.current_role() = 'editor' then min in ('editor','viewer')
    when auth.current_role() = 'viewer' then min = 'viewer'
    else false
  end
$$;

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------
create table workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        citext unique not null,
  created_at  timestamptz not null default now()
);

create table users (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       citext unique not null,
  display_name text,
  created_at  timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  role         workspace_role not null,
  invited_at   timestamptz not null default now(),
  joined_at    timestamptz,
  primary key (workspace_id, user_id)
);

create index on workspace_members(user_id);

create table connected_accounts (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references workspaces(id) on delete cascade,
  provider          provider_id not null,
  external_id       text not null,
  handle            text not null,
  display_name      text,
  avatar_url        text,
  scopes            text[] not null default '{}',
  status            connection_status not null default 'active',
  expires_at        timestamptz,
  needs_reauth      boolean not null default false,
  token_vault_ref   text not null,
  last_verified_at  timestamptz,
  created_at        timestamptz not null default now(),
  unique (workspace_id, provider, external_id)
);
create index on connected_accounts(workspace_id, provider);

create table templates (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name         text not null,
  caption_template text not null,
  hashtags     text[] not null default '{}',
  first_comment text,
  created_at   timestamptz not null default now()
);
create index on templates(workspace_id);

create table source_contents (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references workspaces(id) on delete cascade,
  origin_kind       text not null check (origin_kind in ('upload','provider')),
  origin_provider   provider_id,
  origin_external_id text,
  origin_url        text,
  title             text,
  caption           text,
  media_kind        media_kind not null,
  primary_asset_id  uuid,
  ingested_at       timestamptz not null default now(),
  created_at        timestamptz not null default now()
);
create index on source_contents(workspace_id, ingested_at desc);

create table media_assets (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references workspaces(id) on delete cascade,
  source_content_id uuid references source_contents(id) on delete set null,
  kind              text not null check (kind in ('image','video')),
  storage_key       text not null,
  mime_type         text not null,
  bytes             bigint not null,
  width             int,
  height            int,
  duration_ms       int,
  aspect_ratio      text,
  checksum          text not null,
  created_at        timestamptz not null default now(),
  unique (workspace_id, checksum)
);
create index on media_assets(workspace_id, created_at desc);

alter table source_contents
  add constraint source_primary_asset_fk
  foreign key (primary_asset_id) references media_assets(id) on delete set null;

create table clips (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  source_asset_id uuid not null references media_assets(id) on delete cascade,
  start_ms      int not null,
  end_ms        int not null,
  label         text,
  created_at    timestamptz not null default now(),
  check (end_ms > start_ms)
);
create index on clips(workspace_id);

create table workflows (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name         text not null,
  enabled      boolean not null default true,
  source       jsonb not null,
  schedule     jsonb not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on workflows(workspace_id);

create table workflow_destinations (
  id                   uuid primary key default gen_random_uuid(),
  workflow_id          uuid not null references workflows(id) on delete cascade,
  connected_account_id uuid not null references connected_accounts(id) on delete cascade,
  provider             provider_id not null,
  settings             jsonb not null,
  created_at           timestamptz not null default now()
);
create index on workflow_destinations(workflow_id);

create table publications (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references workspaces(id) on delete cascade,
  workflow_id          uuid not null references workflows(id) on delete cascade,
  connected_account_id uuid not null references connected_accounts(id) on delete cascade,
  source_content_id    uuid not null references source_contents(id) on delete cascade,
  state                publication_state not null default 'pending',
  provider_post_id     text,
  scheduled_for        timestamptz,
  published_at         timestamptz,
  attempts             int not null default 0,
  last_error           jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on publications(workspace_id, state, scheduled_for);

create table jobs (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  name           text not null,
  payload        jsonb not null,
  state          job_state not null default 'queued',
  attempts       int not null default 0,
  max_attempts   int not null default 5,
  next_attempt_at timestamptz,
  last_error     jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on jobs(workspace_id, state);

create table audit_events (
  id             bigserial primary key,
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  actor_user_id  uuid references users(id) on delete set null,
  action         text not null,
  target         text,
  metadata       jsonb not null default '{}',
  occurred_at    timestamptz not null default now()
);
create index on audit_events(workspace_id, occurred_at desc);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table workspaces         enable row level security;
alter table users              enable row level security;
alter table workspace_members  enable row level security;
alter table connected_accounts enable row level security;
alter table templates          enable row level security;
alter table source_contents    enable row level security;
alter table media_assets       enable row level security;
alter table clips              enable row level security;
alter table workflows          enable row level security;
alter table workflow_destinations enable row level security;
alter table publications       enable row level security;
alter table jobs               enable row level security;
alter table audit_events       enable row level security;

-- workspaces: readable if you're a member; writable by owner/admin
create policy workspaces_select on workspaces for select using (
  id = auth.current_workspace_id()
);
create policy workspaces_update on workspaces for update using (
  id = auth.current_workspace_id() and auth.role_at_least('admin')
);

-- users: a user can read their own row
create policy users_self on users for select using (id = auth.uid());
create policy users_update_self on users for update using (id = auth.uid());

-- workspace_members: members see their own membership rows for the current workspace
create policy members_select on workspace_members for select using (
  workspace_id = auth.current_workspace_id()
);
create policy members_admin_write on workspace_members for all using (
  workspace_id = auth.current_workspace_id() and auth.role_at_least('admin')
) with check (
  workspace_id = auth.current_workspace_id() and auth.role_at_least('admin')
);

-- generic policy factory: every workspace-scoped table gets read/write by current workspace
-- (write requires editor+; read requires viewer+)
do $$
declare
  t text;
  tables text[] := array[
    'connected_accounts','templates','source_contents','media_assets','clips',
    'workflows','workflow_destinations','publications','jobs','audit_events'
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

-- audit_events is append-only from the app; make updates/deletes impossible
revoke update, delete on audit_events from public, anon, authenticated;
