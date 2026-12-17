-- Tadber (tadber) - P2 missing catalog tables (DRAFT)
-- -----------------------------------------------------------------------------
-- Purpose:
--   - Create the two P2 catalog tables referenced by the RLS draft but absent
--     from the schema draft that was applied earlier on the dev project.
--   - Additive only: create table/index if not exists; no data changes.
--
-- Dependencies:
--   - public.tenants, public.products, public.product_variants, public.users
--   - RLS policies are applied by 202612090001_p2_catalog_inventory_rls_draft.sql
-- -----------------------------------------------------------------------------

begin;

create table if not exists public.product_cost_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  cost_price numeric(18,6) not null check (cost_price >= 0),
  currency_code char(3) null,
  source text null,
  reference_type text null,
  reference_id uuid null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_product_cost_history_tenant_variant
  on public.product_cost_history(tenant_id, variant_id, occurred_at desc);

create table if not exists public.scale_barcode_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_ar text not null,
  name_en text null,
  barcode_type text not null default 'scale_weight'
    check (barcode_type in ('scale_weight','scale_price')),
  regex_pattern text not null,
  weight_group int null check (weight_group is null or weight_group > 0),
  price_group int null check (price_group is null or price_group > 0),
  priority int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, name_ar)
);
create index if not exists idx_scale_barcode_rules_tenant_active
  on public.scale_barcode_rules(tenant_id, is_active, priority);

commit;
