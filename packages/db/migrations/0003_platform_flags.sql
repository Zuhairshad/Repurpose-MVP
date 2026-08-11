-- 0003_platform_flags.sql
-- Runtime feature flags controlled by platform admins (kill switch, mode overrides).
-- Session A owns this file.

set search_path = public;

-- Platform-admin bit lives on users. Owner/admin role in a workspace is
-- workspace-scoped; is_platform_admin is a global operator role.
alter table users
  add column if not exists is_platform_admin boolean not null default false;

create table platform_flags (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references users(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table platform_flags enable row level security;

-- No SELECT/INSERT/UPDATE/DELETE policies for anon or authenticated. All
-- reads and writes go through the service-role client via @repurpose/config
-- (assertCanPublishWithDb) and the /api/admin/kill-switch route.
revoke all on platform_flags from public, anon, authenticated;
