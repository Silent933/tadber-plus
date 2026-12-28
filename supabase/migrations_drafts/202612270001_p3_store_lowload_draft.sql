-- DRAFT ONLY — DO NOT EXECUTE AUTOMATICALLY.
-- P3 Option B (low-load store/PWA + future store API)
-- Purpose:
--   1) Public catalog snapshot (small, published manually from desktop)
--   2) Atomic web order intake (no out-of-stock orders, idempotent)
--   3) Report snapshot for low-load report viewing
--   4) Desktop pull markers for imported web orders
--
-- Safe rollout:
--   - backup/snapshot first
--   - execute manually in Supabase SQL editor
--   - verify RLS/policies after apply
-- Rollback: drop created policies/functions/tables only if unused (manual).

begin;

create extension if not exists pgcrypto;

-- 1) Catalog snapshot published manually from Tadber desktop (source of truth = local app).
create table if not exists public.store_catalog_snapshot (
  id uuid primary key, -- stable = variant/product id from desktop
  tenant_id uuid null,
  variant_id uuid null,
  sku text null,
  barcode text null,
  name text not null,
  price numeric(14,2) not null default 0,
  currency_code text not null default 'SYP',
  image_url text null,
  available_qty numeric(14,3) not null default 0,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  published_at timestamptz not null default now()
);
create index if not exists idx_store_catalog_snapshot_active_name on public.store_catalog_snapshot (is_active, name);
create index if not exists idx_store_catalog_snapshot_barcode on public.store_catalog_snapshot (barcode);
create index if not exists idx_store_catalog_snapshot_sku on public.store_catalog_snapshot (sku);

alter table public.store_catalog_snapshot enable row level security;
drop policy if exists store_catalog_snapshot_public_read on public.store_catalog_snapshot;
create policy store_catalog_snapshot_public_read on public.store_catalog_snapshot
for select to anon, authenticated
using (is_active = true);

-- Desktop publisher (authenticated manager) can upsert/delete snapshot rows for its tenant.
drop policy if exists store_catalog_snapshot_manager_write on public.store_catalog_snapshot;
create policy store_catalog_snapshot_manager_write on public.store_catalog_snapshot
for all to authenticated
using (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']))
with check (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']));

-- 2) Web orders (inserted only via atomic RPC). No direct public table insert.
create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid null,
  source text not null default 'web_pwa',
  status text not null default 'new' check (status in ('new','pulled','processing','completed','cancelled')),
  customer_name text not null,
  customer_phone text not null,
  customer_address text null,
  note text null,
  currency_code text not null default 'SYP',
  total numeric(14,2) not null default 0,
  idempotency_key text null,
  created_at timestamptz not null default now(),
  pulled_at timestamptz null,
  pulled_by text null
);
create unique index if not exists uq_store_orders_idempotency on public.store_orders (idempotency_key) where idempotency_key is not null;
create index if not exists idx_store_orders_status_created on public.store_orders (status, created_at desc);

create table if not exists public.store_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  variant_id uuid null,
  sku text null,
  barcode text null,
  name text not null,
  qty numeric(14,3) not null check (qty > 0),
  unit_price numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0
);
create index if not exists idx_store_order_lines_order on public.store_order_lines(order_id);

alter table public.store_orders enable row level security;
alter table public.store_order_lines enable row level security;

-- Public can read only a safe projection via view/RPC; managers can read/manage tenant orders.
drop policy if exists store_orders_manager_select on public.store_orders;
create policy store_orders_manager_select on public.store_orders
for select to authenticated
using (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']));

drop policy if exists store_orders_manager_update on public.store_orders;
create policy store_orders_manager_update on public.store_orders
for update to authenticated
using (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']))
with check (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']));

drop policy if exists store_order_lines_manager_select on public.store_order_lines;
create policy store_order_lines_manager_select on public.store_order_lines
for select to authenticated
using (exists (
  select 1 from public.store_orders o
  where o.id = store_order_lines.order_id
    and (o.tenant_id is null or public.has_tenant_role(o.tenant_id, array['Owner','Admin','Manager']))
));

-- Public status view (minimal fields, no PII).
create or replace view public.store_orders_public as
select id, status, total, currency_code, created_at
from public.store_orders;
grant select on public.store_orders_public to anon, authenticated;

-- 3) Atomic order creation. Checks availability against published snapshot and decrements available_qty.
-- This prevents out-of-stock orders under concurrency (row locks).
create or replace function public.store_create_order(
  p_source text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_note text,
  p_currency_code text,
  p_idempotency_key text,
  p_lines jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.store_orders%rowtype;
  v_line jsonb;
  v_item public.store_catalog_snapshot%rowtype;
  v_qty numeric(14,3);
  v_total numeric(14,2) := 0;
  v_name text;
  v_price numeric(14,2);
  v_line_total numeric(14,2);
begin
  if p_customer_name is null or btrim(p_customer_name) = '' then raise exception 'customer_required'; end if;
  if p_customer_phone is null or btrim(p_customer_phone) = '' then raise exception 'customer_required'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_cart';
  end if;

  if p_idempotency_key is not null and btrim(p_idempotency_key) <> '' then
    select * into v_order from public.store_orders where idempotency_key = p_idempotency_key limit 1;
    if found then
      return jsonb_build_object('id', v_order.id, 'status', v_order.status, 'total', v_order.total, 'currency_code', v_order.currency_code, 'duplicate', true);
    end if;
  end if;

  insert into public.store_orders(source, status, customer_name, customer_phone, customer_address, note, currency_code, total, idempotency_key)
  values (
    coalesce(nullif(btrim(p_source),''), 'web_pwa'),
    'new',
    btrim(p_customer_name),
    btrim(p_customer_phone),
    nullif(btrim(coalesce(p_customer_address,'')), ''),
    nullif(btrim(coalesce(p_note,'')), ''),
    coalesce(nullif(btrim(p_currency_code),''), 'SYP'),
    0,
    nullif(btrim(coalesce(p_idempotency_key,'')), '')
  ) returning * into v_order;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_qty := coalesce((v_line->>'qty')::numeric, 0);
    if v_qty <= 0 then raise exception 'invalid_qty'; end if;

    select * into v_item
    from public.store_catalog_snapshot
    where is_active = true and (
      (v_line->>'variant_id') is not null and id::text = (v_line->>'variant_id')
      or ((v_line->>'barcode') is not null and barcode = (v_line->>'barcode'))
      or ((v_line->>'sku') is not null and sku = (v_line->>'sku'))
    )
    limit 1
    for update;

    if not found then
      raise exception 'not_found:%', coalesce(v_line->>'variant_id', v_line->>'barcode', v_line->>'sku', 'item');
    end if;
    if coalesce(v_item.available_qty,0) < v_qty then
      raise exception 'out_of_stock:%', coalesce(v_item.name, v_item.id::text);
    end if;

    v_name := v_item.name;
    v_price := coalesce(v_item.price, 0);
    v_line_total := round((v_qty * v_price)::numeric, 2);
    v_total := v_total + v_line_total;

    update public.store_catalog_snapshot
      set available_qty = coalesce(available_qty,0) - v_qty,
          updated_at = now()
      where id = v_item.id;

    insert into public.store_order_lines(order_id, variant_id, sku, barcode, name, qty, unit_price, line_total)
    values (v_order.id, v_item.id, v_item.sku, v_item.barcode, v_name, v_qty, v_price, v_line_total);
  end loop;

  update public.store_orders set total = round(v_total::numeric, 2) where id = v_order.id returning * into v_order;

  return jsonb_build_object(
    'id', v_order.id,
    'status', v_order.status,
    'total', v_order.total,
    'currency_code', v_order.currency_code,
    'created_at', v_order.created_at
  );
end;
$$;

revoke all on function public.store_create_order(text,text,text,text,text,text,text,jsonb) from public;
grant execute on function public.store_create_order(text,text,text,text,text,text,text,jsonb) to anon, authenticated;

-- 4) Report snapshot (published manually from desktop). Public read is allowed only for low-sensitivity KPI snapshot
-- if you choose to publish it; keep payload minimal. For stricter privacy, replace with token-gated RPC.
create table if not exists public.store_reports_snapshot (
  id text primary key default 'default',
  tenant_id uuid null,
  payload_json jsonb not null default '{}'::jsonb,
  published_at timestamptz not null default now(),
  published_by text null
);
alter table public.store_reports_snapshot enable row level security;
drop policy if exists store_reports_snapshot_public_read on public.store_reports_snapshot;
create policy store_reports_snapshot_public_read on public.store_reports_snapshot
for select to anon, authenticated using (true);
drop policy if exists store_reports_snapshot_manager_write on public.store_reports_snapshot;
create policy store_reports_snapshot_manager_write on public.store_reports_snapshot
for all to authenticated
using (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']))
with check (tenant_id is null or public.has_tenant_role(tenant_id, array['Owner','Admin','Manager']));

commit;

-- VERIFICATION (manual):
-- select id,name,available_qty from public.store_catalog_snapshot limit 10;
-- select public.store_create_order('web_pwa','Test','0999999999',null,null,'SYP','test-1','[{"variant_id":"<uuid>","qty":1}]'::jsonb);
-- select * from public.store_orders order by created_at desc limit 10;
