-- Tadber (tadber) - P3 POS schema + RLS (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P3-DB-01 (POS + sync/outbox tables) - additive only.
-- Isolation model:
--   - Logical POS isolation inside the same Supabase/Postgres project.
--   - All POS tables live in public schema for now (matches current repo pattern),
--     but are prefixed/grouped as POS domain tables.
--   - NO destructive changes to existing tables.
--   - Future physical isolation (separate DB/project) requires migration plan.
-- -----------------------------------------------------------------------------

begin;

-- -----------------------------------------------------------------------------
-- updated_at trigger helper (idempotent; shared by POS tables)
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- pos_terminals
-- -----------------------------------------------------------------------------
create table if not exists public.pos_terminals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  code text not null,
  name text,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_terminals_code_not_blank check (btrim(code) <> '')
);

create unique index if not exists uq_pos_terminals_tenant_code
  on public.pos_terminals (tenant_id, lower(code));
create index if not exists idx_pos_terminals_tenant_branch
  on public.pos_terminals (tenant_id, branch_id);

drop trigger if exists trg_pos_terminals_set_updated_at on public.pos_terminals;
create trigger trg_pos_terminals_set_updated_at
before update on public.pos_terminals
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- pos_shifts
-- -----------------------------------------------------------------------------
create table if not exists public.pos_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  terminal_id uuid not null references public.pos_terminals(id) on delete restrict,
  opened_by uuid references public.users(id) on delete set null,
  closed_by uuid references public.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash numeric(14,2) not null default 0,
  closing_cash numeric(14,2),
  expected_cash numeric(14,2),
  cash_difference numeric(14,2),
  status text not null default 'open', -- open|closed|cancelled
  note text,
  close_note text,
  open_idempotency_key text,
  close_idempotency_key text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_shifts_status_check check (status in ('open','closed','cancelled')),
  constraint pos_shifts_close_consistency check (
    (status = 'open' and closed_at is null)
    or (status in ('closed','cancelled') and closed_at is not null)
  )
);

create index if not exists idx_pos_shifts_tenant_branch_opened
  on public.pos_shifts (tenant_id, branch_id, opened_at desc);
create index if not exists idx_pos_shifts_tenant_terminal_status
  on public.pos_shifts (tenant_id, terminal_id, status);
create unique index if not exists uq_pos_shifts_tenant_open_idempotency
  on public.pos_shifts (tenant_id, open_idempotency_key)
  where open_idempotency_key is not null;
create unique index if not exists uq_pos_shifts_tenant_close_idempotency
  on public.pos_shifts (tenant_id, close_idempotency_key)
  where close_idempotency_key is not null;
-- enforce single open shift per terminal (tenant-scoped)
create unique index if not exists uq_pos_shifts_one_open_per_terminal
  on public.pos_shifts (tenant_id, terminal_id)
  where status = 'open';

drop trigger if exists trg_pos_shifts_set_updated_at on public.pos_shifts;
create trigger trg_pos_shifts_set_updated_at
before update on public.pos_shifts
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sales_invoices (POS invoice header)
-- -----------------------------------------------------------------------------
create table if not exists public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  shift_id uuid references public.pos_shifts(id) on delete set null,
  customer_id uuid, -- FK to contacts/customers can be added later (module isolation)
  local_invoice_no text,
  invoice_no text,
  status text not null default 'posted', -- draft|posted|voided
  currency_code char(3) not null,
  exchange_rate numeric(18,8) not null default 1,
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid_total numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  note text,
  idempotency_key text not null,
  source text not null default 'pos',
  posted_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_invoices_status_check check (status in ('draft','posted','voided')),
  constraint sales_invoices_totals_non_negative check (
    subtotal >= 0 and discount_total >= 0 and tax_total >= 0 and total >= 0 and paid_total >= 0
  )
);

create unique index if not exists uq_sales_invoices_tenant_idempotency
  on public.sales_invoices (tenant_id, idempotency_key);
create index if not exists idx_sales_invoices_tenant_branch_posted
  on public.sales_invoices (tenant_id, branch_id, posted_at desc);
create index if not exists idx_sales_invoices_tenant_shift
  on public.sales_invoices (tenant_id, shift_id);
create index if not exists idx_sales_invoices_tenant_local_no
  on public.sales_invoices (tenant_id, local_invoice_no);

drop trigger if exists trg_sales_invoices_set_updated_at on public.sales_invoices;
create trigger trg_sales_invoices_set_updated_at
before update on public.sales_invoices
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sales_invoice_lines
-- -----------------------------------------------------------------------------
create table if not exists public.sales_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_id uuid not null references public.sales_invoices(id) on delete cascade,
  line_no integer not null,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  unit_id uuid references public.units(id) on delete set null,
  batch_id uuid references public.stock_batches(id) on delete set null,
  qty numeric(18,6) not null,
  unit_price numeric(14,4) not null default 0,
  discount_amount numeric(14,2) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_invoice_lines_qty_positive check (qty > 0),
  constraint sales_invoice_lines_amounts_non_negative check (
    unit_price >= 0 and discount_amount >= 0 and tax_amount >= 0 and line_total >= 0
  ),
  constraint sales_invoice_lines_unique_line_no unique (invoice_id, line_no)
);

create index if not exists idx_sales_invoice_lines_tenant_invoice
  on public.sales_invoice_lines (tenant_id, invoice_id);
create index if not exists idx_sales_invoice_lines_tenant_variant
  on public.sales_invoice_lines (tenant_id, variant_id);

drop trigger if exists trg_sales_invoice_lines_set_updated_at on public.sales_invoice_lines;
create trigger trg_sales_invoice_lines_set_updated_at
before update on public.sales_invoice_lines
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- pos_payments
-- -----------------------------------------------------------------------------
create table if not exists public.pos_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  shift_id uuid references public.pos_shifts(id) on delete set null,
  invoice_id uuid references public.sales_invoices(id) on delete cascade,
  return_id uuid, -- FK added after sales_returns exists
  method_id uuid references public.payment_methods(id) on delete set null,
  method_name text not null,
  direction text not null default 'in', -- in (sale) | out (refund)
  amount numeric(14,2) not null,
  currency_code char(3) not null,
  exchange_rate numeric(18,8) not null default 1,
  reference_no text,
  status text not null default 'posted',
  note text,
  idempotency_key text,
  occurred_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_payments_direction_check check (direction in ('in','out')),
  constraint pos_payments_status_check check (status in ('posted','voided')),
  constraint pos_payments_amount_positive check (amount > 0),
  constraint pos_payments_target_check check (
    (invoice_id is not null and return_id is null)
    or (invoice_id is null and return_id is not null)
  )
);

create index if not exists idx_pos_payments_tenant_branch_occurred
  on public.pos_payments (tenant_id, branch_id, occurred_at desc);
create index if not exists idx_pos_payments_tenant_invoice
  on public.pos_payments (tenant_id, invoice_id);
create index if not exists idx_pos_payments_tenant_shift
  on public.pos_payments (tenant_id, shift_id);
create unique index if not exists uq_pos_payments_tenant_idempotency
  on public.pos_payments (tenant_id, idempotency_key)
  where idempotency_key is not null;

drop trigger if exists trg_pos_payments_set_updated_at on public.pos_payments;
create trigger trg_pos_payments_set_updated_at
before update on public.pos_payments
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sales_returns
-- -----------------------------------------------------------------------------
create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  shift_id uuid references public.pos_shifts(id) on delete set null,
  original_invoice_id uuid not null references public.sales_invoices(id) on delete restrict,
  local_return_no text,
  status text not null default 'posted', -- posted|voided
  reason text,
  refund_method text,
  currency_code char(3) not null,
  subtotal numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  idempotency_key text not null,
  posted_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_returns_status_check check (status in ('posted','voided')),
  constraint sales_returns_totals_non_negative check (subtotal >= 0 and tax_total >= 0 and total >= 0)
);

create unique index if not exists uq_sales_returns_tenant_idempotency
  on public.sales_returns (tenant_id, idempotency_key);
create index if not exists idx_sales_returns_tenant_original
  on public.sales_returns (tenant_id, original_invoice_id);
create index if not exists idx_sales_returns_tenant_branch_posted
  on public.sales_returns (tenant_id, branch_id, posted_at desc);

drop trigger if exists trg_sales_returns_set_updated_at on public.sales_returns;
create trigger trg_sales_returns_set_updated_at
before update on public.sales_returns
for each row execute function public.set_updated_at();

-- link payment.return_id now that sales_returns exists
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_pos_payments_return_id'
  ) then
    alter table public.pos_payments
      add constraint fk_pos_payments_return_id
      foreign key (return_id) references public.sales_returns(id) on delete cascade;
  end if;
end $$;

create index if not exists idx_pos_payments_tenant_return
  on public.pos_payments (tenant_id, return_id);

-- -----------------------------------------------------------------------------
-- sales_return_lines
-- -----------------------------------------------------------------------------
create table if not exists public.sales_return_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  return_id uuid not null references public.sales_returns(id) on delete cascade,
  invoice_line_id uuid not null references public.sales_invoice_lines(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  batch_id uuid references public.stock_batches(id) on delete set null,
  qty numeric(18,6) not null,
  unit_price numeric(14,4) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_return_lines_qty_positive check (qty > 0),
  constraint sales_return_lines_amounts_non_negative check (unit_price >= 0 and tax_amount >= 0 and line_total >= 0)
);

create index if not exists idx_sales_return_lines_tenant_return
  on public.sales_return_lines (tenant_id, return_id);
create index if not exists idx_sales_return_lines_tenant_invoice_line
  on public.sales_return_lines (tenant_id, invoice_line_id);

drop trigger if exists trg_sales_return_lines_set_updated_at on public.sales_return_lines;
create trigger trg_sales_return_lines_set_updated_at
before update on public.sales_return_lines
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sync_outbox (POS/local-first events pending push)
-- -----------------------------------------------------------------------------
create table if not exists public.sync_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  aggregate_type text,
  aggregate_id uuid,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending', -- pending|sent|failed|dead
  attempts integer not null default 0,
  last_error text,
  occurred_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sync_outbox_status_check check (status in ('pending','sent','failed','dead')),
  constraint sync_outbox_attempts_non_negative check (attempts >= 0)
);

create unique index if not exists uq_sync_outbox_tenant_event_id
  on public.sync_outbox (tenant_id, event_id);
create index if not exists idx_sync_outbox_tenant_status_available
  on public.sync_outbox (tenant_id, status, available_at);

drop trigger if exists trg_sync_outbox_set_updated_at on public.sync_outbox;
create trigger trg_sync_outbox_set_updated_at
before update on public.sync_outbox
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sync_inbox (idempotent receiver / dedupe log)
-- -----------------------------------------------------------------------------
create table if not exists public.sync_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  source text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'processed', -- received|processed|failed|duplicate
  result jsonb,
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sync_inbox_status_check check (status in ('received','processed','failed','duplicate'))
);

create unique index if not exists uq_sync_inbox_tenant_event_id
  on public.sync_inbox (tenant_id, event_id);
create index if not exists idx_sync_inbox_tenant_received
  on public.sync_inbox (tenant_id, received_at desc);

drop trigger if exists trg_sync_inbox_set_updated_at on public.sync_inbox;
create trigger trg_sync_inbox_set_updated_at
before update on public.sync_inbox
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- sync_state (per terminal/device sync cursor/state)
-- -----------------------------------------------------------------------------
create table if not exists public.sync_state (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  terminal_id uuid references public.pos_terminals(id) on delete cascade,
  device_id text not null,
  last_pulled_at timestamptz,
  last_pushed_at timestamptz,
  last_pulled_event_id uuid,
  last_pushed_event_id uuid,
  last_error text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sync_state_device_not_blank check (btrim(device_id) <> '')
);

create unique index if not exists uq_sync_state_tenant_device
  on public.sync_state (tenant_id, device_id);
create index if not exists idx_sync_state_tenant_terminal
  on public.sync_state (tenant_id, terminal_id);

drop trigger if exists trg_sync_state_set_updated_at on public.sync_state;
create trigger trg_sync_state_set_updated_at
before update on public.sync_state
for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- RLS (draft)
-- -----------------------------------------------------------------------------
alter table public.pos_terminals enable row level security;
alter table public.pos_shifts enable row level security;
alter table public.sales_invoices enable row level security;
alter table public.sales_invoice_lines enable row level security;
alter table public.pos_payments enable row level security;
alter table public.sales_returns enable row level security;
alter table public.sales_return_lines enable row level security;
alter table public.sync_outbox enable row level security;
alter table public.sync_inbox enable row level security;
alter table public.sync_state enable row level security;

-- Helper macro pattern (repeated explicitly for clarity/auditability).
-- Role set for POS operational writes: Owner, Admin, Manager, Cashier, Sales.

drop policy if exists pos_terminals_select_member on public.pos_terminals;
create policy pos_terminals_select_member on public.pos_terminals
for select using (public.is_tenant_member(tenant_id));
drop policy if exists pos_terminals_write_pos_roles on public.pos_terminals;
create policy pos_terminals_write_pos_roles on public.pos_terminals
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists pos_shifts_select_member on public.pos_shifts;
create policy pos_shifts_select_member on public.pos_shifts
for select using (public.is_tenant_member(tenant_id));
drop policy if exists pos_shifts_write_pos_roles on public.pos_shifts;
create policy pos_shifts_write_pos_roles on public.pos_shifts
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sales_invoices_select_member on public.sales_invoices;
create policy sales_invoices_select_member on public.sales_invoices
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sales_invoices_write_pos_roles on public.sales_invoices;
create policy sales_invoices_write_pos_roles on public.sales_invoices
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sales_invoice_lines_select_member on public.sales_invoice_lines;
create policy sales_invoice_lines_select_member on public.sales_invoice_lines
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sales_invoice_lines_write_pos_roles on public.sales_invoice_lines;
create policy sales_invoice_lines_write_pos_roles on public.sales_invoice_lines
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists pos_payments_select_member on public.pos_payments;
create policy pos_payments_select_member on public.pos_payments
for select using (public.is_tenant_member(tenant_id));
drop policy if exists pos_payments_write_pos_roles on public.pos_payments;
create policy pos_payments_write_pos_roles on public.pos_payments
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sales_returns_select_member on public.sales_returns;
create policy sales_returns_select_member on public.sales_returns
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sales_returns_write_pos_roles on public.sales_returns;
create policy sales_returns_write_pos_roles on public.sales_returns
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sales_return_lines_select_member on public.sales_return_lines;
create policy sales_return_lines_select_member on public.sales_return_lines
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sales_return_lines_write_pos_roles on public.sales_return_lines;
create policy sales_return_lines_write_pos_roles on public.sales_return_lines
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sync_outbox_select_member on public.sync_outbox;
create policy sync_outbox_select_member on public.sync_outbox
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sync_outbox_write_pos_roles on public.sync_outbox;
create policy sync_outbox_write_pos_roles on public.sync_outbox
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sync_inbox_select_member on public.sync_inbox;
create policy sync_inbox_select_member on public.sync_inbox
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sync_inbox_write_pos_roles on public.sync_inbox;
create policy sync_inbox_write_pos_roles on public.sync_inbox
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

drop policy if exists sync_state_select_member on public.sync_state;
create policy sync_state_select_member on public.sync_state
for select using (public.is_tenant_member(tenant_id));
drop policy if exists sync_state_write_pos_roles on public.sync_state;
create policy sync_state_write_pos_roles on public.sync_state
for all using (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']))
with check (public.has_tenant_role(tenant_id, array['Owner','Admin','Manager','Cashier','Sales']));

commit;
