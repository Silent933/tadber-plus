-- Tadber (tadber) - P4 Accounting schema + RLS (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P4-A (Accounting foundation) - additive only.
-- Isolation model:
--   - Logical isolation inside the same Supabase/Postgres project (matches current P1-P3 pattern).
--   - Tables are accounting-domain tables in public schema.
--   - No destructive changes to existing tables.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Optional helper for accounting managers (Owner/Admin/Manager/Accountant by role name)
create or replace function public.can_manage_accounting(p_tenant_id uuid)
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
    join public.roles r on r.id = ur.role_id and r.tenant_id = u.tenant_id
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and u.status = 'active'
      and lower(r.name) in ('owner','admin','manager','accountant')
  );
$$;

create or replace function public.can_post_accounting(p_tenant_id uuid)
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
    join public.roles r on r.id = ur.role_id and r.tenant_id = u.tenant_id
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and u.status = 'active'
      and lower(r.name) in ('owner','admin','manager','accountant')
  );
$$;

-- Chart of accounts
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  parent_id uuid references public.accounts(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text,
  type text not null, -- asset|liability|equity|revenue|expense
  normal_balance text not null, -- debit|credit
  statement_type text,
  currency_code char(3),
  cost_center_required boolean not null default false,
  is_system boolean not null default false,
  is_active boolean not null default true,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_code_not_blank check (btrim(code) <> ''),
  constraint accounts_name_not_blank check (btrim(name_ar) <> ''),
  constraint accounts_type_check check (type in ('asset','liability','equity','revenue','expense')),
  constraint accounts_normal_balance_check check (normal_balance in ('debit','credit'))
);

create unique index if not exists uq_accounts_tenant_code on public.accounts(tenant_id, lower(code));
create index if not exists idx_accounts_tenant_parent on public.accounts(tenant_id, parent_id);
create index if not exists idx_accounts_tenant_active on public.accounts(tenant_id, is_active);

drop trigger if exists trg_accounts_set_updated_at on public.accounts;
create trigger trg_accounts_set_updated_at before update on public.accounts
for each row execute function public.set_updated_at();

-- Fiscal periods
create table if not exists public.fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open', -- open|closed|locked
  closed_at timestamptz,
  closed_by uuid references public.users(id) on delete set null,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fiscal_periods_name_not_blank check (btrim(name) <> ''),
  constraint fiscal_periods_dates_check check (end_date >= start_date),
  constraint fiscal_periods_status_check check (status in ('open','closed','locked'))
);

create index if not exists idx_fiscal_periods_tenant_dates on public.fiscal_periods(tenant_id, start_date desc);
create unique index if not exists uq_fiscal_periods_tenant_name on public.fiscal_periods(tenant_id, lower(name));

drop trigger if exists trg_fiscal_periods_set_updated_at on public.fiscal_periods;
create trigger trg_fiscal_periods_set_updated_at before update on public.fiscal_periods
for each row execute function public.set_updated_at();

-- Journal entries
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  period_id uuid references public.fiscal_periods(id) on delete restrict,
  entry_no text,
  entry_date date not null default current_date,
  source_type text not null default 'manual', -- manual|pos|purchase|payroll|adjustment|opening
  source_id uuid,
  description text,
  currency_code char(3) not null,
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  status text not null default 'draft', -- draft|posted|void
  posted_at timestamptz,
  posted_by uuid references public.users(id) on delete set null,
  voided_at timestamptz,
  void_reason text,
  reversal_of_entry_id uuid references public.journal_entries(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journal_entries_status_check check (status in ('draft','posted','void')),
  constraint journal_entries_source_type_check check (source_type in ('manual','pos','purchase','payroll','adjustment','opening','inventory'))
);

create index if not exists idx_journal_entries_tenant_date on public.journal_entries(tenant_id, entry_date desc, created_at desc);
create index if not exists idx_journal_entries_tenant_status on public.journal_entries(tenant_id, status);
create index if not exists idx_journal_entries_source on public.journal_entries(tenant_id, source_type, source_id);
create unique index if not exists uq_journal_entries_tenant_entry_no on public.journal_entries(tenant_id, entry_no) where entry_no is not null;
create unique index if not exists uq_journal_entries_tenant_source on public.journal_entries(tenant_id, source_type, source_id) where source_id is not null;

drop trigger if exists trg_journal_entries_set_updated_at on public.journal_entries;
create trigger trg_journal_entries_set_updated_at before update on public.journal_entries
for each row execute function public.set_updated_at();

-- Journal lines
create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entry_id uuid not null references public.journal_entries(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete restrict,
  line_no integer not null default 1,
  party_type text,
  party_id uuid,
  cost_center_id uuid,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  currency_amount numeric(14,2),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journal_lines_debit_credit_check check (not (debit > 0 and credit > 0)) ,
  constraint journal_lines_nonzero_check check (debit > 0 or credit > 0)
);

create index if not exists idx_journal_lines_entry on public.journal_lines(entry_id, line_no);
create index if not exists idx_journal_lines_tenant_account on public.journal_lines(tenant_id, account_id);

drop trigger if exists trg_journal_lines_set_updated_at on public.journal_lines;
create trigger trg_journal_lines_set_updated_at before update on public.journal_lines
for each row execute function public.set_updated_at();

-- Vouchers (receipt/payment) - simple MVP
create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  period_id uuid references public.fiscal_periods(id) on delete restrict,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  voucher_type text not null, -- receipt|payment
  voucher_no text,
  voucher_date date not null default current_date,
  account_id uuid references public.accounts(id) on delete restrict, -- cash/bank account
  counterparty_account_id uuid references public.accounts(id) on delete restrict,
  party_type text,
  party_id uuid,
  amount numeric(14,2) not null check (amount > 0),
  currency_code char(3) not null,
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  payment_method_id uuid references public.payment_methods(id) on delete set null,
  reference_no text,
  description text,
  status text not null default 'draft', -- draft|posted|void
  posted_at timestamptz,
  posted_by uuid references public.users(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vouchers_type_check check (voucher_type in ('receipt','payment')),
  constraint vouchers_status_check check (status in ('draft','posted','void'))
);

create index if not exists idx_vouchers_tenant_date on public.vouchers(tenant_id, voucher_date desc, created_at desc);
create index if not exists idx_vouchers_tenant_type on public.vouchers(tenant_id, voucher_type, status);
create unique index if not exists uq_vouchers_tenant_no on public.vouchers(tenant_id, voucher_type, voucher_no) where voucher_no is not null;

drop trigger if exists trg_vouchers_set_updated_at on public.vouchers;
create trigger trg_vouchers_set_updated_at before update on public.vouchers
for each row execute function public.set_updated_at();

create table if not exists public.voucher_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  line_no integer not null default 1,
  account_id uuid references public.accounts(id) on delete restrict,
  amount numeric(14,2) not null check (amount >= 0),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_voucher_lines_voucher on public.voucher_lines(voucher_id, line_no);

-- Event inbox for idempotent accounting integrations
create table if not exists public.accounting_event_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  source text,
  payload_json jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received', -- received|processed|failed|ignored
  error text,
  created_at timestamptz not null default now(),
  constraint accounting_event_inbox_status_check check (status in ('received','processed','failed','ignored'))
);
create unique index if not exists uq_accounting_event_inbox_tenant_event on public.accounting_event_inbox(tenant_id, event_id);
create index if not exists idx_accounting_event_inbox_tenant_status on public.accounting_event_inbox(tenant_id, status, received_at desc);

-- -----------------------------------------------------------------------------
-- RLS (draft)
-- -----------------------------------------------------------------------------
alter table public.accounts enable row level security;
alter table public.fiscal_periods enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;
alter table public.vouchers enable row level security;
alter table public.voucher_lines enable row level security;
alter table public.accounting_event_inbox enable row level security;

-- accounts
drop policy if exists accounts_select_member on public.accounts;
drop policy if exists accounts_write_manager on public.accounts;
create policy accounts_select_member on public.accounts
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy accounts_write_manager on public.accounts
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- fiscal_periods
drop policy if exists fiscal_periods_select_member on public.fiscal_periods;
drop policy if exists fiscal_periods_write_manager on public.fiscal_periods;
create policy fiscal_periods_select_member on public.fiscal_periods
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy fiscal_periods_write_manager on public.fiscal_periods
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- journal_entries (posted/void should be controlled by RPC/app; draft policies are conservative)
drop policy if exists journal_entries_select_member on public.journal_entries;
drop policy if exists journal_entries_insert_manager on public.journal_entries;
drop policy if exists journal_entries_update_manager on public.journal_entries;
create policy journal_entries_select_member on public.journal_entries
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy journal_entries_insert_manager on public.journal_entries
for insert to authenticated
with check (public.can_manage_accounting(tenant_id));
create policy journal_entries_update_manager on public.journal_entries
for update to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- journal_lines
drop policy if exists journal_lines_select_member on public.journal_lines;
drop policy if exists journal_lines_write_manager on public.journal_lines;
create policy journal_lines_select_member on public.journal_lines
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy journal_lines_write_manager on public.journal_lines
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- vouchers
drop policy if exists vouchers_select_member on public.vouchers;
drop policy if exists vouchers_write_manager on public.vouchers;
create policy vouchers_select_member on public.vouchers
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy vouchers_write_manager on public.vouchers
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- voucher_lines
drop policy if exists voucher_lines_select_member on public.voucher_lines;
drop policy if exists voucher_lines_write_manager on public.voucher_lines;
create policy voucher_lines_select_member on public.voucher_lines
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy voucher_lines_write_manager on public.voucher_lines
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- accounting_event_inbox (service/app managed; members can read for diagnostics)
drop policy if exists accounting_event_inbox_select_member on public.accounting_event_inbox;
drop policy if exists accounting_event_inbox_write_manager on public.accounting_event_inbox;
create policy accounting_event_inbox_select_member on public.accounting_event_inbox
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy accounting_event_inbox_write_manager on public.accounting_event_inbox
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

commit;
