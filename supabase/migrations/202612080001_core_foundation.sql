-- تَدبير (tadber) — Core Foundation (P1) migration
-- STATUS: PREPARED FOR REVIEW. DO NOT APPLY WITHOUT EXPLICIT APPROVAL.
-- APPROVAL GATE REQUIRED: "وافق 3 على dev <project-ref>" + backup confirmed + dev/fresh confirmed.
-- Target: Supabase Postgres (Core DB)
-- Notes:
-- - Multi-tenant schema (tenant_id on business tables)
-- - RLS policies are intentionally NOT enabled/applied yet (review first to avoid lockout)
-- - Uses pgcrypto for gen_random_uuid()
begin;

-- Extensions (review before applying)
create extension if not exists pgcrypto;

-- Tenants / branches
create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  name_en text,
  status text not null default 'active',
  default_currency_code char(3),
  timezone text not null default 'Asia/Damascus',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  code text,
  is_active boolean not null default true,
  address text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

-- Users / RBAC
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  auth_user_id uuid unique, -- Supabase Auth user id
  full_name text not null,
  email text,
  phone text,
  status text not null default 'active',
  default_branch_id uuid references branches(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  description text,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,           -- e.g. pos.invoice.create
  module text not null,                -- core/pos/inventory/accounting/hr/crm/notifications
  action text not null,                -- view/create/update/...
  description text
);

create table if not exists role_permissions (
  role_id uuid not null references roles(id) on delete cascade,
  permission_id uuid not null references permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);

create table if not exists user_roles (
  user_id uuid not null references users(id) on delete cascade,
  role_id uuid not null references roles(id) on delete cascade,
  branch_id uuid references branches(id), -- optional branch scope (NULL = tenant-wide)
  scope_key uuid generated always as (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)) stored,
  primary key (user_id, role_id, scope_key)
);

-- Settings: currencies / exchange rates / taxes / payment methods / sequences
create table if not exists currencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code char(3) not null,
  name text not null,
  symbol text,
  decimals smallint not null default 2,
  is_active boolean not null default true,
  is_base boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create table if not exists exchange_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  base_currency_code char(3) not null,
  quote_currency_code char(3) not null,
  rate numeric(18,6) not null check (rate > 0),
  rate_date date not null,
  source_note text, -- manual entry note
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists taxes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  rate_type text not null check (rate_type in ('percent','fixed')),
  rate_value numeric(18,4) not null default 0,
  is_inclusive boolean not null default false,
  is_active boolean not null default false, -- default OFF
  applies_to text not null default 'invoice', -- invoice/line/service
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists payment_methods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  type text not null, -- cash/bank_transfer/credit/local_wallet/...
  config_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists sequences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  branch_id uuid references branches(id),
  doc_type text not null, -- sales_invoice, receipt_voucher, etc.
  prefix text,
  next_number bigint not null default 1,
  padding smallint not null default 6,
  reset_policy text not null default 'yearly',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, branch_id, doc_type)
);

-- Audit log (append-only by policy)
create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  branch_id uuid references branches(id),
  actor_user_id uuid references users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_json jsonb,
  after_json jsonb,
  reason text,
  ip_address text,
  device_info jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_tenant_created on audit_logs (tenant_id, created_at desc);
create index if not exists idx_users_tenant on users (tenant_id);
create index if not exists idx_branches_tenant on branches (tenant_id);
create index if not exists idx_exchange_rates_tenant_date on exchange_rates (tenant_id, rate_date desc);

-- RLS placeholders (DO NOT APPLY BLINDLY; review carefully)
-- alter table tenants enable row level security;
-- ... policies per table ...

commit;

-- END DRAFT (review required before execution)