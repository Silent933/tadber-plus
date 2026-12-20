-- Tadber (tadber) - P2 editable UI translations (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without explicit review/approval.
-- Depends on P1 helpers: public.is_tenant_member(uuid),
--                        public.can_manage_tenant_settings(uuid).
-- Design:
--   - Tenant-scoped overrides keyed by (tenant_id, locale, key).
--   - SELECT for tenant members; writes for settings managers only.
--   - RLS is enabled; no service_role is used by the application.
-- -----------------------------------------------------------------------------

begin;

create table if not exists public.ui_translations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  locale text not null check (locale in ('ar','en')),
  key text not null,
  value text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, locale, key)
);

create index if not exists idx_ui_translations_tenant_locale
  on public.ui_translations(tenant_id, locale, is_active);

alter table public.ui_translations enable row level security;

drop policy if exists ui_translations_select_member on public.ui_translations;
drop policy if exists ui_translations_write_manager on public.ui_translations;

create policy ui_translations_select_member on public.ui_translations
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

create policy ui_translations_write_manager on public.ui_translations
  for all to authenticated
  using (public.can_manage_tenant_settings(tenant_id))
  with check (public.can_manage_tenant_settings(tenant_id));

commit;
