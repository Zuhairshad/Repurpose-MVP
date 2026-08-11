-- 0002_quotas.sql
-- Per-workspace publishing quota, exhausted by Session B's workers.
-- Session A owns this file.

set search_path = public;

create table workspace_quotas (
  workspace_id                 uuid primary key references workspaces(id) on delete cascade,
  plan                         text not null default 'free',
  monthly_publications_limit   integer not null default 30,
  monthly_publications_used    integer not null default 0,
  period_start                 timestamptz not null default date_trunc('month', now())
);

alter table workspace_quotas enable row level security;

-- Members of the workspace can read their own quota row.
create policy workspace_quotas_select on workspace_quotas for select using (
  workspace_id = auth.current_workspace_id()
);

-- All writes go through the service-role client via @repurpose/db#quotas.
revoke insert, update, delete on workspace_quotas from public, anon, authenticated;
