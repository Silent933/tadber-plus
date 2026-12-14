-- P2 Catalog & Inventory - DRAFT (DO NOT APPLY WITHOUT EXPLICIT APPROVAL)
-- Target: Supabase/Postgres (public schema) for Core DB
-- Depends on P1 tables: tenants, branches, users, taxes, currencies
-- Notes:
-- 1) DRAFT ONLY. Review required. No execution without explicit approval.
-- 2) RLS policies are included as DRAFT section near end (commented guidance where needed).
-- 3) Some app logic should use RPC/transactions for stock mutations.

begin;

-- =============================
-- Extensions / helpers (if missing)
-- =============================
create extension if not exists pgcrypto;

-- =============================
-- Enums / checks helper domains (optional simple checks used inline)
-- =============================

-- =============================
-- Catalog
-- =============================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  parent_id uuid null references public.categories(id) on delete set null,
  name_ar text not null,
  name_en text null,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_categories_tenant_parent on public.categories(tenant_id, parent_id);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_ar text not null,
  name_en text null,
  code text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, code)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid null references public.categories(id) on delete set null,
  type text not null check (type in ('product','service','bundle')),
  name_ar text not null,
  name_en text null,
  description text null,
  has_variants boolean not null default false,
  track_stock boolean not null default true,
  track_batches boolean not null default false,
  is_expirable boolean not null default false,
  base_unit_id uuid null references public.units(id) on delete set null,
  default_cost_method text not null default 'average' check (default_cost_method in ('average','last')),
  allow_negative_stock boolean null, -- null = inherit policy
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_products_tenant_active on public.products(tenant_id, is_active);
create index if not exists idx_products_tenant_category on public.products(tenant_id, category_id);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  sku text null,
  name_ar text null,
  name_en text null,
  attributes_json jsonb not null default '{}'::jsonb,
  barcode_primary text null,
  cost_method text null check (cost_method in ('average','last')),
  min_stock_qty numeric(18,6) null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, sku)
);
create index if not exists idx_product_variants_tenant_product on public.product_variants(tenant_id, product_id);

create table if not exists public.product_barcodes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  unit_id uuid null references public.units(id) on delete set null,
  barcode text not null,
  barcode_type text not null default 'standard' check (barcode_type in ('standard','scale_weight','scale_price')),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, barcode)
);
create index if not exists idx_product_barcodes_tenant_variant on public.product_barcodes(tenant_id, variant_id);
create unique index if not exists uq_product_barcodes_primary_per_variant
  on public.product_barcodes(variant_id) where is_primary = true;

create table if not exists public.product_unit_conversions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete restrict,
  to_base_factor numeric(18,8) not null check (to_base_factor > 0),
  is_base boolean not null default false,
  is_sell_unit boolean not null default true,
  is_purchase_unit boolean not null default true,
  is_default_sell_unit boolean not null default false,
  is_default_purchase_unit boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, product_id, unit_id)
);
create index if not exists idx_product_unit_conversions_tenant_product on public.product_unit_conversions(tenant_id, product_id);
create unique index if not exists uq_product_unit_base_per_product
  on public.product_unit_conversions(tenant_id, product_id) where is_base = true;

create table if not exists public.price_lists (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_ar text not null,
  name_en text null,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_price_lists_tenant on public.price_lists(tenant_id);

create table if not exists public.product_prices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  price_list_id uuid null references public.price_lists(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete restrict,
  base_price numeric(18,4) not null check (base_price >= 0),
  base_currency_code char(3) not null,
  min_price numeric(18,4) null check (min_price is null or min_price >= 0),
  cost_price numeric(18,4) null check (cost_price is null or cost_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, price_list_id, variant_id, unit_id)
);
create index if not exists idx_product_prices_tenant_variant on public.product_prices(tenant_id, variant_id);

create table if not exists public.product_taxes (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  tax_id uuid not null references public.taxes(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  primary key (tenant_id, variant_id, tax_id)
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid null references public.product_variants(id) on delete cascade,
  storage_path text not null,
  public_url text null,
  alt_text text null,
  sort_order int not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_product_images_tenant_product on public.product_images(tenant_id, product_id);

-- =============================
-- Bundles
-- =============================
create table if not exists public.product_bundles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bundle_variant_id uuid not null references public.product_variants(id) on delete cascade,
  pricing_mode text not null default 'sum_components' check (pricing_mode in ('sum_components','fixed_bundle_price')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, bundle_variant_id)
);

create table if not exists public.product_bundle_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bundle_id uuid not null references public.product_bundles(id) on delete cascade,
  component_variant_id uuid not null references public.product_variants(id) on delete restrict,
  unit_id uuid null references public.units(id) on delete restrict,
  quantity numeric(18,6) not null check (quantity > 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_product_bundle_items_bundle on public.product_bundle_items(tenant_id, bundle_id);

-- =============================
-- Inventory
-- =============================
create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid null references public.branches(id) on delete set null,
  name_ar text not null,
  name_en text null,
  code text null,
  is_default boolean not null default false,
  allow_negative_stock boolean null, -- null = inherit tenant policy (default false)
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, code)
);
create index if not exists idx_warehouses_tenant_branch on public.warehouses(tenant_id, branch_id);

create table if not exists public.inventory_policies (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  default_allow_negative_stock boolean not null default false,
  negative_stock_requires_reason boolean not null default true,
  negative_stock_requires_permission boolean not null default true,
  costing_method_default text not null default 'average' check (costing_method_default in ('average','last')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);

create table if not exists public.stock_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  on_hand_qty numeric(18,6) not null default 0,
  reserved_qty numeric(18,6) not null default 0,
  avg_cost numeric(18,6) null,
  last_cost numeric(18,6) null,
  min_qty numeric(18,6) null,
  max_qty numeric(18,6) null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  unique (tenant_id, warehouse_id, variant_id)
);
create index if not exists idx_stock_items_tenant_variant on public.stock_items(tenant_id, variant_id);

create table if not exists public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  batch_no text null,
  manufactured_at date null,
  expiry_date date null,
  qty_on_hand numeric(18,6) not null default 0,
  unit_cost numeric(18,6) null,
  received_at date null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_stock_batches_lookup on public.stock_batches(tenant_id, warehouse_id, variant_id);
create index if not exists idx_stock_batches_expiry on public.stock_batches(tenant_id, expiry_date);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid null references public.branches(id) on delete set null,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  batch_id uuid null references public.stock_batches(id) on delete set null,
  movement_type text not null check (movement_type in ('opening','in','out','adjustment','transfer_in','transfer_out','return_in','return_out','damage','expired','bundle_out','bundle_in')),
  qty numeric(18,6) not null check (qty > 0),
  unit_id uuid null references public.units(id) on delete set null,
  qty_in_base numeric(18,6) not null check (qty_in_base > 0),
  unit_cost numeric(18,6) null,
  currency_code char(3) null,
  reference_type text null,
  reference_id uuid null,
  idempotency_key text null,
  occurred_at timestamptz not null default now(),
  note text null,
  created_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_stock_movements_lookup on public.stock_movements(tenant_id, warehouse_id, variant_id, occurred_at desc);
create index if not exists idx_stock_movements_reference on public.stock_movements(tenant_id, reference_type, reference_id);
create unique index if not exists uq_stock_movements_idempotency
  on public.stock_movements(tenant_id, idempotency_key) where idempotency_key is not null;

create table if not exists public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','in_progress','submitted','approved','cancelled')),
  counted_at timestamptz null,
  approved_at timestamptz null,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  approved_by uuid null references public.users(id) on delete set null
);
create index if not exists idx_inventory_counts_tenant_wh on public.inventory_counts(tenant_id, warehouse_id);

create table if not exists public.inventory_count_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  count_id uuid not null references public.inventory_counts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  batch_id uuid null references public.stock_batches(id) on delete set null,
  expected_qty numeric(18,6) not null default 0,
  counted_qty numeric(18,6) null,
  difference_qty numeric(18,6) null,
  unit_id uuid null references public.units(id) on delete set null,
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_inventory_count_lines_count on public.inventory_count_lines(tenant_id, count_id);

create table if not exists public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  from_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  to_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft','in_transit','completed','cancelled')),
  reference_no text null,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null references public.users(id) on delete set null,
  updated_by uuid null references public.users(id) on delete set null,
  check (from_warehouse_id <> to_warehouse_id)
);
create index if not exists idx_stock_transfers_tenant on public.stock_transfers(tenant_id, status);

create table if not exists public.stock_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  transfer_id uuid not null references public.stock_transfers(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  batch_id uuid null references public.stock_batches(id) on delete set null,
  unit_id uuid null references public.units(id) on delete set null,
  qty numeric(18,6) not null check (qty > 0),
  qty_in_base numeric(18,6) not null check (qty_in_base > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_stock_transfer_lines_transfer on public.stock_transfer_lines(tenant_id, transfer_id);

-- =============================
-- RLS (DRAFT - DO NOT APPLY WITHOUT REVIEW/APPROVAL)
-- =============================
-- NOTE: Enable RLS and add policies aligned with P1 helper functions:
--   public.is_tenant_member(tenant_id), public.can_manage_tenant_settings(tenant_id), etc.
-- Suggested pattern:
--  - SELECT: tenant member
--  - INSERT/UPDATE/DELETE: tenant member + specific permission (future) / settings manager for config tables
--  - stock_movements: INSERT only via RPC or strict permission; UPDATE/DELETE generally forbidden (append-only ledger)

-- alter table public.categories enable row level security;
-- ... repeat for all P2 tables ...
-- create policy categories_select_tenant on public.categories
--   for select to authenticated
--   using (public.is_tenant_member(tenant_id));
-- create policy categories_write_tenant on public.categories
--   for all to authenticated
--   using (public.can_manage_tenant_settings(tenant_id))
--   with check (public.can_manage_tenant_settings(tenant_id));

commit;
