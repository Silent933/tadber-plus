-- Tadbeer (tadber) - Core RLS draft (REVIEWED, NOT APPLIED)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT FOR REVIEW ONLY. DO NOT APPLY without explicit approval.
-- Selected path: (B) review/adjust policies first.
--
-- Why this exists:
-- - Core P1 tables are already created.
-- - RLS is NOT enabled yet (unsafe for production).
-- - Current web-admin uses Supabase Auth + direct table reads/writes from server actions.
--
-- BLOCKERS / DECISIONS BEFORE APPLY:
-- 1) BOOTSTRAP CHICKEN-EGG (BLOCKER for current code):
--    Current onboarding inserts directly into tenants/branches/users/roles/user_roles/currencies.
--    After RLS is enabled, a newly authenticated user with no public.users row cannot pass
--    tenant-scoped policies. Applying this file as-is WILL break onboarding unless we also:
--      - use SECURITY DEFINER bootstrap RPC (included below), and
--      - update web-admin onboarding to call the RPC instead of direct inserts.
--
-- 2) RBAC GRANULARITY:
--    This draft provides TENANT ISOLATION + basic Owner/Admin/Manager write access for settings.
--    Fine-grained permission checks (docs/PERMISSIONS-MATRIX.md) remain in app code for now.
--
-- 3) SERVICE ROLE:
--    Trusted backend jobs should use service_role (bypasses RLS). Never expose it to clients.
--
-- 4) APPLY ORDER (when explicitly approved):
--    - Update onboarding code to call bootstrap_tenant RPC.
--    - Apply on dev/fresh project first.
--    - Test: signup/login -> onboarding -> /app -> settings CRUD -> users/roles -> /audit.
--    - Keep rollback SQL ready (bottom).
-- -----------------------------------------------------------------------------

begin;

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER) to avoid RLS recursion/self-reference
-- ---------------------------------------------------------------------------
create or replace function public.current_auth_uid()
returns uuid
language sql
stable
as $$
  select auth.uid();
$$;

create or replace function public.current_app_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
  limit 1;
$$;

create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.tenant_id
  from public.users u
  where u.auth_user_id = auth.uid()
  limit 1;
$$;

create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and u.status = 'active'
  );
$$;

create or replace function public.has_tenant_role(p_tenant_id uuid, p_role_names text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and r.tenant_id = p_tenant_id
      and u.status = 'active'
      and lower(r.name) = any (select lower(x) from unnest(p_role_names) as x)
  );
$$;

-- Minimal P1 settings gate (expand later with permissions table / permission checks)
create or replace function public.can_manage_tenant_settings(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_tenant_role(p_tenant_id, array['Owner', 'Admin', 'Manager']);
$$;

-- ---------------------------------------------------------------------------
-- RECOMMENDED bootstrap RPC for onboarding (avoids broad INSERT policies)
-- Web-admin onboarding should call this RPC before RLS is applied.
-- ---------------------------------------------------------------------------
create or replace function public.bootstrap_tenant(
  p_company_name_ar text,
  p_company_name_en text,
  p_branch_name text,
  p_currency_code char(3),
  p_full_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth_uid uuid := auth.uid();
  v_auth_email text;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_user_id uuid;
  v_role_id uuid;
  v_existing_user_id uuid;
begin
  if v_auth_uid is null then
    raise exception 'Not authenticated';
  end if;

  select id into v_existing_user_id from public.users where auth_user_id = v_auth_uid limit 1;
  if v_existing_user_id is not null then
    return jsonb_build_object('ok', true, 'already_bootstrapped', true, 'user_id', v_existing_user_id);
  end if;

  if coalesce(trim(p_company_name_ar), '') = '' then
    raise exception 'company_name_ar is required';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'full_name is required';
  end if;
  if p_currency_code !~ '^[A-Z]{3}$' then
    raise exception 'currency_code must be 3 uppercase letters';
  end if;

  select email into v_auth_email from auth.users where id = v_auth_uid;

  insert into public.tenants (name_ar, name_en, status, default_currency_code, timezone)
  values (trim(p_company_name_ar), nullif(trim(p_company_name_en), ''), 'active', p_currency_code, 'Asia/Damascus')
  returning id into v_tenant_id;

  insert into public.branches (tenant_id, name, code, is_active)
  values (v_tenant_id, coalesce(nullif(trim(p_branch_name), ''), 'Main Branch'), 'MAIN', true)
  returning id into v_branch_id;

  insert into public.users (tenant_id, auth_user_id, full_name, email, status, default_branch_id)
  values (v_tenant_id, v_auth_uid, trim(p_full_name), v_auth_email, 'active', v_branch_id)
  returning id into v_user_id;

  insert into public.roles (tenant_id, name, description, is_system)
  values (v_tenant_id, 'Owner', 'Full access (bootstrap role)', true)
  returning id into v_role_id;

  insert into public.user_roles (user_id, role_id, branch_id)
  values (v_user_id, v_role_id, null);

  insert into public.currencies (tenant_id, code, name, symbol, decimals, is_active, is_base)
  values (
    v_tenant_id,
    p_currency_code,
    case when p_currency_code = 'SYP' then 'Syrian Pound' else p_currency_code end,
    case when p_currency_code = 'SYP' then 'ل.س' else null end,
    2, true, true
  )
  on conflict (tenant_id, code) do nothing;

  return jsonb_build_object(
    'ok', true,
    'tenant_id', v_tenant_id,
    'branch_id', v_branch_id,
    'user_id', v_user_id,
    'role_id', v_role_id
  );
end;
$$;

revoke all on function public.bootstrap_tenant(text, text, text, char(3), text) from public;
grant execute on function public.bootstrap_tenant(text, text, text, char(3), text) to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------------
alter table public.tenants enable row level security;
alter table public.branches enable row level security;
alter table public.users enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.currencies enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.taxes enable row level security;
alter table public.payment_methods enable row level security;
alter table public.sequences enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- TENANTS
-- ---------------------------------------------------------------------------
drop policy if exists tenants_select_member on public.tenants;
create policy tenants_select_member on public.tenants
for select to authenticated
using (public.is_tenant_member(id));

drop policy if exists tenants_update_admin on public.tenants;
create policy tenants_update_admin on public.tenants
for update to authenticated
using (public.can_manage_tenant_settings(id))
with check (public.can_manage_tenant_settings(id));
-- No direct insert/delete: bootstrap/provisioning via RPC/service role.

-- ---------------------------------------------------------------------------
-- BRANCHES
-- ---------------------------------------------------------------------------
drop policy if exists branches_select_member on public.branches;
create policy branches_select_member on public.branches
for select to authenticated
using (public.is_tenant_member(tenant_id));

drop policy if exists branches_insert_admin on public.branches;
create policy branches_insert_admin on public.branches
for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));

drop policy if exists branches_update_admin on public.branches;
create policy branches_update_admin on public.branches
for update to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

drop policy if exists branches_delete_admin on public.branches;
create policy branches_delete_admin on public.branches
for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

-- ---------------------------------------------------------------------------
-- USERS (profiles)
-- ---------------------------------------------------------------------------
drop policy if exists users_select_same_tenant on public.users;
create policy users_select_same_tenant on public.users
for select to authenticated
using (public.is_tenant_member(tenant_id));

drop policy if exists users_update_self on public.users;
create policy users_update_self on public.users
for update to authenticated
using (auth_user_id = auth.uid())
with check (auth_user_id = auth.uid() and tenant_id = public.current_tenant_id());

drop policy if exists users_update_admin on public.users;
create policy users_update_admin on public.users
for update to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));
-- No direct insert: bootstrap RPC creates first user; invite flow later uses RPC/service role.

-- ---------------------------------------------------------------------------
-- ROLES / PERMISSIONS / ROLE_PERMISSIONS / USER_ROLES
-- ---------------------------------------------------------------------------
drop policy if exists roles_select_member on public.roles;
create policy roles_select_member on public.roles
for select to authenticated
using (public.is_tenant_member(tenant_id));

drop policy if exists roles_insert_admin on public.roles;
create policy roles_insert_admin on public.roles
for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));

drop policy if exists roles_update_admin on public.roles;
create policy roles_update_admin on public.roles
for update to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

drop policy if exists roles_delete_admin on public.roles;
create policy roles_delete_admin on public.roles
for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id) and is_system = false);

drop policy if exists permissions_select_authenticated on public.permissions;
create policy permissions_select_authenticated on public.permissions
for select to authenticated
using (true);
-- permissions catalog is global/read-only for clients.

drop policy if exists role_permissions_select_member on public.role_permissions;
create policy role_permissions_select_member on public.role_permissions
for select to authenticated
using (
  exists (
    select 1 from public.roles r
    where r.id = role_permissions.role_id
      and public.is_tenant_member(r.tenant_id)
  )
);

drop policy if exists role_permissions_insert_admin on public.role_permissions;
create policy role_permissions_insert_admin on public.role_permissions
for insert to authenticated
with check (
  exists (
    select 1 from public.roles r
    where r.id = role_permissions.role_id
      and public.can_manage_tenant_settings(r.tenant_id)
  )
);

drop policy if exists role_permissions_delete_admin on public.role_permissions;
create policy role_permissions_delete_admin on public.role_permissions
for delete to authenticated
using (
  exists (
    select 1 from public.roles r
    where r.id = role_permissions.role_id
      and public.can_manage_tenant_settings(r.tenant_id)
  )
);

drop policy if exists user_roles_select_same_tenant on public.user_roles;
create policy user_roles_select_same_tenant on public.user_roles
for select to authenticated
using (
  exists (
    select 1 from public.users u
    where u.id = user_roles.user_id
      and public.is_tenant_member(u.tenant_id)
  )
);

-- Enforce same-tenant consistency for user/role/branch linkage.
drop policy if exists user_roles_insert_admin on public.user_roles;
create policy user_roles_insert_admin on public.user_roles
for insert to authenticated
with check (
  exists (
    select 1
    from public.users u
    join public.roles r on r.id = user_roles.role_id and r.tenant_id = u.tenant_id
    where u.id = user_roles.user_id
      and public.can_manage_tenant_settings(u.tenant_id)
  )
  and (
    user_roles.branch_id is null
    or exists (
      select 1 from public.branches b
      where b.id = user_roles.branch_id
        and b.tenant_id = (select u2.tenant_id from public.users u2 where u2.id = user_roles.user_id)
    )
  )
);

drop policy if exists user_roles_delete_admin on public.user_roles;
create policy user_roles_delete_admin on public.user_roles
for delete to authenticated
using (
  exists (
    select 1 from public.users u
    where u.id = user_roles.user_id
      and public.can_manage_tenant_settings(u.tenant_id)
  )
);

-- ---------------------------------------------------------------------------
-- SETTINGS TABLES (tenant members read; settings managers write)
-- ---------------------------------------------------------------------------
drop policy if exists currencies_select_member on public.currencies;
create policy currencies_select_member on public.currencies for select to authenticated
using (public.is_tenant_member(tenant_id));
drop policy if exists currencies_insert_admin on public.currencies;
create policy currencies_insert_admin on public.currencies for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists currencies_update_admin on public.currencies;
create policy currencies_update_admin on public.currencies for update to authenticated
using (public.can_manage_tenant_settings(tenant_id)) with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists currencies_delete_admin on public.currencies;
create policy currencies_delete_admin on public.currencies for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

drop policy if exists exchange_rates_select_member on public.exchange_rates;
create policy exchange_rates_select_member on public.exchange_rates for select to authenticated
using (public.is_tenant_member(tenant_id));
drop policy if exists exchange_rates_insert_admin on public.exchange_rates;
create policy exchange_rates_insert_admin on public.exchange_rates for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists exchange_rates_update_admin on public.exchange_rates;
create policy exchange_rates_update_admin on public.exchange_rates for update to authenticated
using (public.can_manage_tenant_settings(tenant_id)) with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists exchange_rates_delete_admin on public.exchange_rates;
create policy exchange_rates_delete_admin on public.exchange_rates for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

drop policy if exists taxes_select_member on public.taxes;
create policy taxes_select_member on public.taxes for select to authenticated
using (public.is_tenant_member(tenant_id));
drop policy if exists taxes_insert_admin on public.taxes;
create policy taxes_insert_admin on public.taxes for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists taxes_update_admin on public.taxes;
create policy taxes_update_admin on public.taxes for update to authenticated
using (public.can_manage_tenant_settings(tenant_id)) with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists taxes_delete_admin on public.taxes;
create policy taxes_delete_admin on public.taxes for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

drop policy if exists payment_methods_select_member on public.payment_methods;
create policy payment_methods_select_member on public.payment_methods for select to authenticated
using (public.is_tenant_member(tenant_id));
drop policy if exists payment_methods_insert_admin on public.payment_methods;
create policy payment_methods_insert_admin on public.payment_methods for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists payment_methods_update_admin on public.payment_methods;
create policy payment_methods_update_admin on public.payment_methods for update to authenticated
using (public.can_manage_tenant_settings(tenant_id)) with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists payment_methods_delete_admin on public.payment_methods;
create policy payment_methods_delete_admin on public.payment_methods for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

drop policy if exists sequences_select_member on public.sequences;
create policy sequences_select_member on public.sequences for select to authenticated
using (public.is_tenant_member(tenant_id));
drop policy if exists sequences_insert_admin on public.sequences;
create policy sequences_insert_admin on public.sequences for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists sequences_update_admin on public.sequences;
create policy sequences_update_admin on public.sequences for update to authenticated
using (public.can_manage_tenant_settings(tenant_id)) with check (public.can_manage_tenant_settings(tenant_id));
drop policy if exists sequences_delete_admin on public.sequences;
create policy sequences_delete_admin on public.sequences for delete to authenticated
using (public.can_manage_tenant_settings(tenant_id));

-- ---------------------------------------------------------------------------
-- AUDIT LOGS (append-only for clients: select/insert only)
-- ---------------------------------------------------------------------------
drop policy if exists audit_logs_select_member on public.audit_logs;
create policy audit_logs_select_member on public.audit_logs
for select to authenticated
using (public.is_tenant_member(tenant_id));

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

-- ---------------------------------------------------------------------------
-- Grants (RLS still applies; grants are required)
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.tenants, public.branches, public.users, public.roles,
  public.role_permissions, public.user_roles, public.currencies, public.exchange_rates,
  public.taxes, public.payment_methods, public.sequences, public.audit_logs to authenticated;
grant select on public.permissions to authenticated;

commit;

-- ---------------------------------------------------------------------------
-- ROLLBACK (manual, for dev/fresh only; review before use)
-- ---------------------------------------------------------------------------
-- begin;
-- -- Drop policies (all names above), then disable RLS per table if needed.
-- -- drop function if exists public.bootstrap_tenant(text,text,text,char(3),text);
-- -- drop function if exists public.can_manage_tenant_settings(uuid);
-- -- drop function if exists public.has_tenant_role(uuid,text[]);
-- -- drop function if exists public.is_tenant_member(uuid);
-- -- drop function if exists public.current_tenant_id();
-- -- drop function if exists public.current_app_user_id();
-- -- drop function if exists public.current_auth_uid();
-- commit;