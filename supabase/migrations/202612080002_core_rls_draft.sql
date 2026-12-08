-- تَدبير (tadber) — RLS Draft (NOT APPLIED)
-- Review before applying. Enabling RLS without correct policies can lock the app out.
-- Assumptions:
-- - JWT contains tenant_id claim (or mapped via auth.uid() -> users table)
-- - service_role used only by trusted backend jobs

-- Example pattern (DO NOT RUN blindly):
-- alter table tenants enable row level security;
-- create policy "tenant_read" on tenants
-- for select using (id = (auth.jwt() ->> 'tenant_id')::uuid);

-- Recommended approach:
-- 1) Create helper functions to resolve current tenant/user
-- 2) Enable RLS per table
-- 3) Add SELECT/INSERT/UPDATE policies by role
-- 4) Test with anon/authenticated/service roles

-- TODO after approval/review:
-- - tenants, branches, users, roles, permissions, role_permissions, user_roles
-- - currencies, exchange_rates, taxes, payment_methods, sequences
-- - audit_logs (insert by server/service role; restricted reads)
