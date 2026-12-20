-- Tadber (tadber) - P3 POS transactional RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without explicit review/approval.
-- Requires: 202612180001_p3_pos_schema_rls_draft.sql applied first.
-- Design:
--   - SECURITY INVOKER: caller JWT + RLS stay in force (no service_role).
--   - Tenant + role checks are repeated inside every function.
--   - Idempotency keys are tenant-scoped; replay returns the original result.
--   - Stock decrements are locked and guarded against negative stock unless
--     explicitly allowed by the product/warehouse policy or caller override.
--   - Audit rows are written by the calling application layer (web action or
--     core API), not inside these functions, to keep RLS ownership explicit.
-- -----------------------------------------------------------------------------

begin;

-- -----------------------------------------------------------------------------
-- pos_open_shift
-- -----------------------------------------------------------------------------
create or replace function public.pos_open_shift(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_terminal uuid := nullif(p->>'terminal_id','')::uuid;
  v_opening numeric(14,2) := coalesce(nullif(p->>'opening_cash','')::numeric, 0);
  v_key text := nullif(p->>'idempotency_key','');
  v_note text := nullif(p->>'note','');
  v_existing public.pos_shifts%rowtype;
  v_result public.pos_shifts%rowtype;
begin
  if v_tenant is null or v_branch is null or v_terminal is null then
    raise exception 'tenant_id, branch_id and terminal_id are required';
  end if;
  if v_key is null or btrim(v_key) = '' then
    raise exception 'idempotency_key is required';
  end if;
  if v_opening < 0 then
    raise exception 'opening_cash must be >= 0';
  end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Cashier','Sales']) then
    raise exception 'not authorized to open a POS shift';
  end if;

  select * into v_existing from public.pos_shifts
  where tenant_id = v_tenant and open_idempotency_key = v_key limit 1;
  if found then
    return jsonb_build_object('status','duplicate','shift_id',v_existing.id,'shift',to_jsonb(v_existing));
  end if;

  if not exists (select 1 from public.pos_terminals t where t.id = v_terminal and t.tenant_id = v_tenant and t.is_active) then
    raise exception 'terminal not found or inactive in tenant';
  end if;
  if exists (select 1 from public.pos_shifts s where s.tenant_id = v_tenant and s.terminal_id = v_terminal and s.status = 'open') then
    raise exception 'this terminal already has an open shift';
  end if;

  insert into public.pos_shifts (tenant_id, branch_id, terminal_id, opened_by, opening_cash, status, note, open_idempotency_key)
  values (v_tenant, v_branch, v_terminal, v_user, v_opening, 'open', v_note, v_key)
  returning * into v_result;

  return jsonb_build_object('status','created','shift_id',v_result.id,'shift',to_jsonb(v_result));
end $$;

-- -----------------------------------------------------------------------------
-- pos_close_shift
-- -----------------------------------------------------------------------------
create or replace function public.pos_close_shift(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_shift uuid := nullif(p->>'shift_id','')::uuid;
  v_closing numeric(14,2) := coalesce(nullif(p->>'closing_cash','')::numeric, 0);
  v_key text := nullif(p->>'idempotency_key','');
  v_note text := nullif(p->>'note','');
  v_shift_row public.pos_shifts%rowtype;
  v_expected numeric(14,2) := 0;
  v_result public.pos_shifts%rowtype;
begin
  if v_tenant is null or v_shift is null then
    raise exception 'tenant_id and shift_id are required';
  end if;
  if v_key is null or btrim(v_key) = '' then
    raise exception 'idempotency_key is required';
  end if;
  if v_closing < 0 then
    raise exception 'closing_cash must be >= 0';
  end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Cashier','Sales']) then
    raise exception 'not authorized to close a POS shift';
  end if;

  select * into v_shift_row from public.pos_shifts
  where tenant_id = v_tenant and id = v_shift for update;
  if not found then
    raise exception 'shift not found in tenant';
  end if;
  if v_shift_row.status <> 'open' then
    if v_shift_row.close_idempotency_key = v_key then
      return jsonb_build_object('status','duplicate','shift_id',v_shift,'shift',to_jsonb(v_shift_row));
    end if;
    raise exception 'shift is already closed';
  end if;

  select coalesce(sum(case when direction = 'in' then amount else -amount end), 0)
  into v_expected
  from public.pos_payments
  where tenant_id = v_tenant and shift_id = v_shift
    and method_id in (select id from public.payment_methods where tenant_id = v_tenant and type = 'cash');

  update public.pos_shifts
  set status = 'closed', closed_at = now(), closed_by = v_user,
      closing_cash = v_closing, expected_cash = v_expected,
      cash_difference = v_closing - v_expected,
      close_note = v_note, close_idempotency_key = v_key
  where id = v_shift
  returning * into v_result;

  return jsonb_build_object('status','closed','shift_id',v_shift,'expected_cash',v_expected,'shift',to_jsonb(v_result));
end $$;

-- -----------------------------------------------------------------------------
-- pos_post_sale
-- -----------------------------------------------------------------------------
create or replace function public.pos_post_sale(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_warehouse uuid := nullif(p->>'warehouse_id','')::uuid;
  v_shift uuid := nullif(p->>'shift_id','')::uuid;
  v_currency char(3) := coalesce(nullif(p->>'currency_code',''),'USD')::char(3);
  v_rate numeric(18,8) := coalesce(nullif(p->>'exchange_rate','')::numeric, 1);
  v_customer uuid := nullif(p->>'customer_id','')::uuid;
  v_key text := nullif(p->>'idempotency_key','');
  v_local_no text := nullif(p->>'local_invoice_no','');
  v_note text := nullif(p->>'note','');
  v_allow_negative boolean := coalesce((p->>'allow_negative')::boolean, false);
  v_lines jsonb := coalesce(p->'lines', '[]'::jsonb);
  v_payments jsonb := coalesce(p->'payments', '[]'::jsonb);
  v_existing_id uuid;
  v_invoice_id uuid;
  v_invoice public.sales_invoices%rowtype;
  v_line jsonb;
  v_pay jsonb;
  v_line_no int := 0;
  v_variant uuid;
  v_unit uuid;
  v_batch uuid;
  v_qty numeric(18,6);
  v_price numeric(14,4);
  v_discount numeric(14,2) := 0;
  v_tax numeric(14,2) := 0;
  v_factor numeric(18,8) := 1;
  v_on_hand numeric(18,6);
  v_allow boolean := false;
  v_subtotal numeric(14,2) := 0;
  v_tax_total numeric(14,2) := 0;
  v_total numeric(14,2) := 0;
  v_paid numeric(14,2) := 0;
  v_amount numeric(14,2);
  v_item public.stock_items%rowtype;
  v_method uuid;
  v_method_name text;
begin
  if v_tenant is null or v_branch is null or v_warehouse is null then
    raise exception 'tenant_id, branch_id and warehouse_id are required';
  end if;
  if v_key is null or btrim(v_key) = '' then
    raise exception 'idempotency_key is required';
  end if;
  if jsonb_array_length(v_lines) = 0 then
    raise exception 'at least one sale line is required';
  end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Cashier','Sales']) then
    raise exception 'not authorized to post a POS sale';
  end if;

  select id into v_existing_id from public.sales_invoices
  where tenant_id = v_tenant and idempotency_key = v_key limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','invoice_id',v_existing_id,'idempotency_key',v_key);
  end if;

  if v_shift is not null and not exists (
    select 1 from public.pos_shifts s where s.id = v_shift and s.tenant_id = v_tenant and s.status = 'open'
  ) then
    raise exception 'shift is missing, closed, or outside tenant';
  end if;

  insert into public.sales_invoices (
    tenant_id, branch_id, warehouse_id, shift_id, customer_id, local_invoice_no, invoice_no,
    status, currency_code, exchange_rate, note, idempotency_key, source, created_by
  ) values (
    v_tenant, v_branch, v_warehouse, v_shift, v_customer, v_local_no,
    coalesce(v_local_no, 'POS-' || upper(substr(gen_random_uuid()::text, 1, 8))),
    'posted', v_currency, v_rate, v_note, v_key, 'pos', v_user
  ) returning id into v_invoice_id;

  for v_line in select value from jsonb_array_elements(v_lines) loop
    v_line_no := v_line_no + 1;
    v_variant := nullif(v_line->>'variant_id','')::uuid;
    v_unit := nullif(v_line->>'unit_id','')::uuid;
    v_batch := nullif(v_line->>'batch_id','')::uuid;
    v_qty := (v_line->>'qty')::numeric;
    v_price := coalesce((v_line->>'unit_price')::numeric, 0);
    v_discount := coalesce(nullif(v_line->>'discount_amount','')::numeric, 0);
    v_tax := coalesce(nullif(v_line->>'tax_amount','')::numeric, 0);
    if v_variant is null or v_qty is null or v_qty <= 0 then
      raise exception 'line % has invalid variant or quantity', v_line_no;
    end if;
    if not exists (select 1 from public.product_variants pv where pv.id = v_variant and pv.tenant_id = v_tenant) then
      raise exception 'line % variant does not belong to tenant', v_line_no;
    end if;

    v_factor := 1;
    if v_unit is not null then
      select puc.to_base_factor into v_factor from public.product_unit_conversions puc
      where puc.tenant_id = v_tenant and puc.unit_id = v_unit
        and puc.product_id = (select product_id from public.product_variants where id = v_variant)
      limit 1;
      if v_factor is null or v_factor <= 0 then
        raise exception 'line % unit conversion not found', v_line_no;
      end if;
    end if;

    -- Lock stock row and apply guarded decrement.
    select * into v_item from public.stock_items
    where tenant_id = v_tenant and warehouse_id = v_warehouse and variant_id = v_variant for update;
    v_on_hand := coalesce(v_item.on_hand_qty, 0);
    v_allow := v_allow_negative
      or coalesce((select allow_negative_stock from public.products where id = (select product_id from public.product_variants where id = v_variant)), false)
      or coalesce((select allow_negative_stock from public.warehouses where id = v_warehouse), false);
    if v_on_hand - v_qty * v_factor < 0 and not v_allow then
      raise exception 'insufficient stock for line % (on hand %, required %)', v_line_no, v_on_hand, v_qty * v_factor;
    end if;
    if v_item.id is null then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty)
      values (v_tenant, v_warehouse, v_variant, -(v_qty * v_factor), 0);
    else
      update public.stock_items set on_hand_qty = v_on_hand - v_qty * v_factor, updated_at = now()
      where id = v_item.id;
    end if;

    insert into public.stock_movements (
      tenant_id, branch_id, warehouse_id, variant_id, batch_id, movement_type,
      qty, unit_id, qty_in_base, currency_code, reference_type, reference_id,
      idempotency_key, occurred_at, created_by
    ) values (
      v_tenant, v_branch, v_warehouse, v_variant, v_batch, 'out',
      v_qty, v_unit, v_qty * v_factor, v_currency, 'sales_invoice', v_invoice_id,
      v_key || ':sale:' || v_line_no::text, now(), v_user
    );

    insert into public.sales_invoice_lines (
      tenant_id, invoice_id, line_no, variant_id, unit_id, batch_id,
      qty, unit_price, discount_amount, tax_amount, line_total
    ) values (
      v_tenant, v_invoice_id, v_line_no, v_variant, v_unit, v_batch,
      v_qty, v_price, v_discount, v_tax, round(v_qty * v_price - v_discount + v_tax, 2)
    );

    v_subtotal := v_subtotal + round(v_qty * v_price - v_discount, 2);
    v_tax_total := v_tax_total + v_tax;
  end loop;

  for v_pay in select value from jsonb_array_elements(v_payments) loop
    v_amount := (v_pay->>'amount')::numeric;
    v_method := nullif(v_pay->>'method_id','')::uuid;
    v_method_name := nullif(v_pay->>'method_name','');
    if v_amount is null or v_amount <= 0 then
      raise exception 'payment amount must be > 0';
    end if;
    if v_method_name is null then
      select name into v_method_name from public.payment_methods
      where tenant_id = v_tenant and (id = v_method or name = v_pay->>'method_name') limit 1;
    end if;
    v_method_name := coalesce(v_method_name, 'cash');
    insert into public.pos_payments (
      tenant_id, branch_id, shift_id, invoice_id, method_id, method_name,
      direction, amount, currency_code, exchange_rate, reference_no, idempotency_key, created_by
    ) values (
      v_tenant, v_branch, v_shift, v_invoice_id, v_method, v_method_name,
      'in', v_amount, v_currency, v_rate, nullif(v_pay->>'reference_no',''),
      v_key || ':pay:' || (v_paid::text), v_user
    );
    v_paid := v_paid + v_amount;
  end loop;

  v_total := round(v_subtotal + v_tax_total, 2);
  update public.sales_invoices
  set subtotal = v_subtotal, discount_total = 0, tax_total = v_tax_total,
      total = v_total, paid_total = v_paid, balance_due = round(v_total - v_paid, 2)
  where id = v_invoice_id
  returning * into v_invoice;

  return jsonb_build_object(
    'status','posted','invoice_id',v_invoice_id,
    'invoice_no',v_invoice.invoice_no,'total',v_total,'paid_total',v_paid,
    'balance_due',v_invoice.balance_due,'idempotency_key',v_key
  );
end $$;

-- -----------------------------------------------------------------------------
-- pos_create_return (partial return linked to the original invoice)
-- -----------------------------------------------------------------------------
create or replace function public.pos_create_return(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_invoice uuid := nullif(p->>'original_invoice_id','')::uuid;
  v_branch uuid;
  v_warehouse uuid;
  v_shift uuid := nullif(p->>'shift_id','')::uuid;
  v_key text := nullif(p->>'idempotency_key','');
  v_reason text := nullif(p->>'reason','');
  v_refund text := nullif(p->>'refund_method','');
  v_currency char(3) := coalesce(nullif(p->>'currency_code',''),'USD')::char(3);
  v_lines jsonb := coalesce(p->'lines','[]'::jsonb);
  v_existing uuid;
  v_return_id uuid;
  v_line jsonb;
  v_line_no int := 0;
  v_invoice_line public.sales_invoice_lines%rowtype;
  v_qty numeric(18,6);
  v_returned numeric(18,6);
  v_amount numeric(14,2) := 0;
  v_tax numeric(14,2) := 0;
  v_total numeric(14,2) := 0;
  v_item public.stock_items%rowtype;
begin
  if v_tenant is null or v_invoice is null or v_key is null or btrim(v_key) = '' then
    raise exception 'tenant_id, original_invoice_id and idempotency_key are required';
  end if;
  if jsonb_array_length(v_lines) = 0 then
    raise exception 'at least one return line is required';
  end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Cashier','Sales']) then
    raise exception 'not authorized to create a POS return';
  end if;

  select id into v_existing from public.sales_returns
  where tenant_id = v_tenant and idempotency_key = v_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('status','duplicate','return_id',v_existing,'idempotency_key',v_key);
  end if;

  select branch_id, warehouse_id into v_branch, v_warehouse
  from public.sales_invoices where id = v_invoice and tenant_id = v_tenant and status = 'posted';
  if v_branch is null then
    raise exception 'original invoice not found in tenant or not posted';
  end if;

  insert into public.sales_returns (
    tenant_id, branch_id, warehouse_id, shift_id, original_invoice_id,
    local_return_no, status, reason, refund_method, currency_code, idempotency_key, created_by
  ) values (
    v_tenant, v_branch, v_warehouse, v_shift, v_invoice,
    'RET-' || upper(substr(gen_random_uuid()::text, 1, 8)), 'posted',
    v_reason, v_refund, v_currency, v_key, v_user
  ) returning id into v_return_id;

  for v_line in select value from jsonb_array_elements(v_lines) loop
    v_line_no := v_line_no + 1;
    v_qty := (v_line->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'return line % quantity must be > 0', v_line_no;
    end if;
    select * into v_invoice_line from public.sales_invoice_lines
    where id = nullif(v_line->>'invoice_line_id','')::uuid
      and tenant_id = v_tenant and invoice_id = v_invoice;
    if not found then
      raise exception 'return line % does not belong to original invoice', v_line_no;
    end if;
    select coalesce(sum(srl.qty), 0) into v_returned
    from public.sales_return_lines srl
    where srl.tenant_id = v_tenant and srl.invoice_line_id = v_invoice_line.id;
    if v_invoice_line.qty - v_returned < v_qty then
      raise exception 'return line % exceeds remaining returnable quantity', v_line_no;
    end if;

    select * into v_item from public.stock_items
    where tenant_id = v_tenant and warehouse_id = v_warehouse and variant_id = v_invoice_line.variant_id for update;
    if v_item.id is null then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty)
      values (v_tenant, v_warehouse, v_invoice_line.variant_id, v_qty, 0);
    else
      update public.stock_items set on_hand_qty = coalesce(on_hand_qty,0) + v_qty, updated_at = now()
      where id = v_item.id;
    end if;

    insert into public.stock_movements (
      tenant_id, branch_id, warehouse_id, variant_id, batch_id, movement_type,
      qty, unit_id, qty_in_base, currency_code, reference_type, reference_id,
      idempotency_key, occurred_at, created_by
    ) values (
      v_tenant, v_branch, v_warehouse, v_invoice_line.variant_id, v_invoice_line.batch_id, 'return_in',
      v_qty, v_invoice_line.unit_id, v_qty, v_currency, 'sales_return', v_return_id,
      v_key || ':return:' || v_line_no::text, now(), v_user
    );

    insert into public.sales_return_lines (
      tenant_id, return_id, invoice_line_id, variant_id, batch_id, qty, unit_price, tax_amount, line_total
    ) values (
      v_tenant, v_return_id, v_invoice_line.id, v_invoice_line.variant_id, v_invoice_line.batch_id,
      v_qty, v_invoice_line.unit_price, 0,
      round(v_qty * v_invoice_line.unit_price, 2)
    );
    v_amount := v_amount + round(v_qty * v_invoice_line.unit_price, 2);
  end loop;

  v_total := v_amount + v_tax;
  update public.sales_returns set subtotal = v_amount, tax_total = v_tax, total = v_total where id = v_return_id;

  if v_refund is not null and v_total > 0 then
    insert into public.pos_payments (
      tenant_id, branch_id, shift_id, return_id, method_name, direction,
      amount, currency_code, idempotency_key, created_by
    ) values (
      v_tenant, v_branch, v_shift, v_return_id, v_refund, 'out',
      v_total, v_currency, v_key || ':refund', v_user
    );
  end if;

  return jsonb_build_object('status','posted','return_id',v_return_id,'total',v_total,'idempotency_key',v_key);
end $$;

-- -----------------------------------------------------------------------------
-- pos_sync_push (idempotent outbox enqueue for offline operations)
-- -----------------------------------------------------------------------------
create or replace function public.pos_sync_push(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_events jsonb := coalesce(p->'events','[]'::jsonb);
  v_event jsonb;
  v_inserted int := 0;
begin
  if v_tenant is null then
    raise exception 'tenant_id is required';
  end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Cashier','Sales']) then
    raise exception 'not authorized to push sync events';
  end if;

  for v_event in select value from jsonb_array_elements(v_events) loop
    if nullif(v_event->>'event_id','') is not null and nullif(v_event->>'event_type','') is not null then
      insert into public.sync_outbox (
        tenant_id, event_id, event_type, aggregate_type, aggregate_id, payload
      ) values (
        v_tenant, (v_event->>'event_id')::uuid, v_event->>'event_type',
        nullif(v_event->>'aggregate_type',''), nullif(v_event->>'aggregate_id','')::uuid,
        coalesce(v_event->'payload', '{}'::jsonb)
      ) on conflict (tenant_id, event_id) do nothing;
      if found then v_inserted := v_inserted + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('status','accepted','received',jsonb_array_length(v_events),'inserted',v_inserted);
end $$;

-- -----------------------------------------------------------------------------
-- pos_z_report (read-only shift summary)
-- -----------------------------------------------------------------------------
create or replace function public.pos_z_report(p jsonb)
returns jsonb
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := (select id from public.users where tenant_id = v_tenant and auth_user_id = auth.uid() limit 1);
  v_shift uuid := nullif(p->>'shift_id','')::uuid;
  v_result jsonb;
begin
  if v_tenant is null or v_shift is null then
    raise exception 'tenant_id and shift_id are required';
  end if;
  if not public.is_tenant_member(v_tenant) then
    raise exception 'not a tenant member';
  end if;

  select jsonb_build_object(
    'shift_id', v_shift,
    'invoice_count', (select count(*) from public.sales_invoices i where i.tenant_id = v_tenant and i.shift_id = v_shift and i.status = 'posted'),
    'sales_total', coalesce((select sum(i.total) from public.sales_invoices i where i.tenant_id = v_tenant and i.shift_id = v_shift and i.status = 'posted'),0),
    'returns_total', coalesce((select sum(r.total) from public.sales_returns r where r.tenant_id = v_tenant and r.shift_id = v_shift and r.status = 'posted'),0),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('method', pay.method_name, 'amount', pay.amount))
      from (
        select p0.method_name, sum(p0.amount) as amount
        from public.pos_payments p0
        where p0.tenant_id = v_tenant and p0.shift_id = v_shift
        group by p0.method_name
      ) pay
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

commit;
