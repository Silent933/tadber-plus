-- DRAFT ONLY — DO NOT EXECUTE AUTOMATICALLY.
-- Purpose: restrict cloud audit_logs reads to managers/owners only (cashiers must not see LOG),
-- and keep audit_logs append-only for clients while allowing desktop local-session sync inserts.
-- Safe rollout: take a backup/snapshot first; verify existing policies with:
--   select policyname, cmd, roles from pg_policies where schemaname='public' and tablename='audit_logs';
-- Rollback: restore the previous audit_logs_select_member policy shown below.

begin;

alter table public.audit_logs enable row level security;

-- Remove any member-wide read policy (previous draft name and possible deployed variants).
drop policy if exists audit_logs_select_member on public.audit_logs;
drop policy if exists audit_logs_select_managers on public.audit_logs;
create policy audit_logs_select_managers on public.audit_logs
for select to authenticated
using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']));

-- Insert: tenant member only. Desktop offline actors are recorded in device_info JSON
-- (actor_name, actor_role, local_actor_id) with actor_user_id = null, so no FK mismatch.
drop policy if exists audit_logs_insert_same_tenant on public.audit_logs;
create policy audit_logs_insert_same_tenant on public.audit_logs
for insert to authenticated
with check (
  public.is_tenant_member(tenant_id)
  and (actor_user_id is null or actor_user_id = public.current_app_user_id())
  and (branch_id is null or exists (
    select 1 from public.branches b where b.id = audit_logs.branch_id and b.tenant_id = audit_logs.tenant_id
  ))
);

-- Append-only: no client update/delete on audit_logs.
revoke update, delete on public.audit_logs from authenticated;

commit;

-- ROLLBACK (manual only):
-- begin;
-- revoke select on public.audit_logs from authenticated;
-- grant select, insert on public.audit_logs to authenticated;
-- drop policy if exists audit_logs_select_managers on public.audit_logs;
-- create policy audit_logs_select_member on public.audit_logs
--   for select to authenticated using (public.is_tenant_member(tenant_id));
-- commit;
