-- Tadber (tadber) - P2 Inventory RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Purpose:
--   - Transactional RPCs for inventory-sensitive mutations.
--   - Idempotent by stock_movements.idempotency_key (tenant-scoped unique index).
--   - SECURITY INVOKER to preserve RLS (JWT-aware path; no service_role).
--
-- Notes:
--   - Requires P2 schema + P2 RLS policies that allow tenant managers to
--     select/insert/update stock_items, stock_movements, stock_batches.
--   - Negative stock is forbidden by default. Override requires explicit flag.
--   - Costing MVP: updates last_cost; avg_cost uses weighted average on positive inbound.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.inventory_post_opening_balance(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_warehouse_id uuid := (p->>'warehouse_id')::uuid;
  v_variant_id uuid := (p->>'variant_id')::uuid;
  v_batch_id uuid := nullif(p->>'batch_id','')::uuid;
  v_unit_id uuid := nullif(p->>'unit_id','')::uuid;
  v_qty numeric(18,6) := (p->>'qty')::numeric;
  v_unit_cost numeric(18,6) := nullif(p->>'unit_cost','')::numeric;
  v_currency_code char(3) := nullif(p->>'currency_code','')::char(3);
  v_note text := nullif(p->>'note','');
  v_occurred_at timestamptz := coalesce(nullif(p->>'occurred_at','')::timestamptz, now());
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_existing_id uuid;
  v_movement_id uuid;
  v_product_id uuid;
  v_factor numeric(18,6) := 1;
  v_qty_in_base numeric(18,6);
  v_item public.stock_items%rowtype;
  v_new_on_hand numeric(18,6);
  v_new_avg numeric(18,6);
begin
  if v_tenant_id is null or v_warehouse_id is null or v_variant_id is null then
    raise exception 'tenant_id, warehouse_id, variant_id are required';
  end if;
  if v_qty is null or v_qty <= 0 then
    raise exception 'qty must be > 0';
  end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then
    raise exception 'idempotency_key is required';
  end if;

  select id into v_existing_id
  from public.stock_movements
  where tenant_id = v_tenant_id and idempotency_key = v_idempotency_key
  limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
  end if;

  select pv.product_id into v_product_id
  from public.product_variants pv
  where pv.id = v_variant_id and pv.tenant_id = v_tenant_id;
  if v_product_id is null then
    raise exception 'variant not found in tenant';
  end if;

  if v_unit_id is not null then
    select puc.to_base_factor into v_factor
    from public.product_unit_conversions puc
    where puc.tenant_id = v_tenant_id and puc.product_id = v_product_id and puc.unit_id = v_unit_id
    limit 1;
    if v_factor is null or v_factor <= 0 then
      raise exception 'unit conversion not found for selected unit';
    end if;
  end if;
  v_qty_in_base := v_qty * v_factor;

  -- Lock/create stock item row
  select * into v_item
  from public.stock_items
  where tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id
  for update;
  if not found then
    insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
    values (v_tenant_id, v_warehouse_id, v_variant_id, 0, 0, null, null)
    returning * into v_item;
  end if;

  v_new_on_hand := coalesce(v_item.on_hand_qty,0) + v_qty_in_base;
  v_new_avg := v_item.avg_cost;
  if v_unit_cost is not null then
    if coalesce(v_item.on_hand_qty,0) <= 0 or v_item.avg_cost is null then
      v_new_avg := v_unit_cost;
    else
      v_new_avg := ((v_item.on_hand_qty * v_item.avg_cost) + (v_qty_in_base * v_unit_cost)) / nullif(v_new_on_hand,0);
    end if;
  end if;

  update public.stock_items
  set on_hand_qty = v_new_on_hand,
      avg_cost = v_new_avg,
      last_cost = coalesce(v_unit_cost, v_item.last_cost),
      updated_at = now()
  where id = v_item.id;

  if v_batch_id is not null then
    -- best-effort batch qty update (batch must belong to same tenant/warehouse/variant via RLS/select)
    update public.stock_batches
    set qty_on_hand = coalesce(qty_on_hand,0) + v_qty_in_base,
        unit_cost = coalesce(v_unit_cost, unit_cost),
        updated_at = now()
    where id = v_batch_id and tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id;
  end if;

  insert into public.stock_movements (
    tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base,
    unit_cost, currency_code, reference_type, idempotency_key, occurred_at, note
  ) values (
    v_tenant_id, v_warehouse_id, v_variant_id, v_batch_id, 'opening', v_qty, v_unit_id, v_qty_in_base,
    v_unit_cost, v_currency_code, 'opening_balance', v_idempotency_key, v_occurred_at, v_note
  ) returning id into v_movement_id;

  return jsonb_build_object(
    'status','ok',
    'movement_id', v_movement_id,
    'stock_item_id', v_item.id,
    'qty_in_base', v_qty_in_base,
    'on_hand_qty', v_new_on_hand,
    'avg_cost', v_new_avg,
    'last_cost', coalesce(v_unit_cost, v_item.last_cost)
  );
exception
  when unique_violation then
    select id into v_existing_id
    from public.stock_movements
    where tenant_id = v_tenant_id and idempotency_key = v_idempotency_key
    limit 1;
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
end;
$$;

create or replace function public.inventory_post_adjustment(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_warehouse_id uuid := (p->>'warehouse_id')::uuid;
  v_variant_id uuid := (p->>'variant_id')::uuid;
  v_batch_id uuid := nullif(p->>'batch_id','')::uuid;
  v_qty_delta numeric(18,6) := (p->>'qty_delta_in_base')::numeric;
  v_reason text := nullif(btrim(p->>'reason'),'');
  v_allow_negative boolean := coalesce((p->>'allow_negative_override')::boolean, false);
  v_occurred_at timestamptz := coalesce(nullif(p->>'occurred_at','')::timestamptz, now());
  v_unit_cost numeric(18,6) := nullif(p->>'unit_cost','')::numeric;
  v_currency_code char(3) := nullif(p->>'currency_code','')::char(3);
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_existing_id uuid;
  v_movement_id uuid;
  v_item public.stock_items%rowtype;
  v_new_on_hand numeric(18,6);
  v_new_avg numeric(18,6);
  v_movement_type text;
  v_abs_qty numeric(18,6);
  v_reference_type text;
begin
  if v_tenant_id is null or v_warehouse_id is null or v_variant_id is null then
    raise exception 'tenant_id, warehouse_id, variant_id are required';
  end if;
  if v_qty_delta is null or v_qty_delta = 0 then
    raise exception 'qty_delta_in_base must be non-zero';
  end if;
  if v_reason is null then
    raise exception 'reason is required';
  end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then
    raise exception 'idempotency_key is required';
  end if;

  select id into v_existing_id
  from public.stock_movements
  where tenant_id = v_tenant_id and idempotency_key = v_idempotency_key
  limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
  end if;

  -- Ensure variant exists in tenant
  perform 1 from public.product_variants pv where pv.id = v_variant_id and pv.tenant_id = v_tenant_id;
  if not found then
    raise exception 'variant not found in tenant';
  end if;

  select * into v_item
  from public.stock_items
  where tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id
  for update;
  if not found then
    insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
    values (v_tenant_id, v_warehouse_id, v_variant_id, 0, 0, null, null)
    returning * into v_item;
  end if;

  v_new_on_hand := coalesce(v_item.on_hand_qty,0) + v_qty_delta;
  if v_new_on_hand < 0 and not v_allow_negative then
    raise exception 'NEGATIVE_STOCK_NOT_ALLOWED';
  end if;

  v_new_avg := v_item.avg_cost;
  if v_qty_delta > 0 and v_unit_cost is not null then
    if coalesce(v_item.on_hand_qty,0) <= 0 or v_item.avg_cost is null then
      v_new_avg := v_unit_cost;
    else
      v_new_avg := ((v_item.on_hand_qty * v_item.avg_cost) + (v_qty_delta * v_unit_cost)) / nullif(v_new_on_hand,0);
    end if;
  end if;

  update public.stock_items
  set on_hand_qty = v_new_on_hand,
      avg_cost = v_new_avg,
      last_cost = case when v_qty_delta > 0 and v_unit_cost is not null then v_unit_cost else v_item.last_cost end,
      updated_at = now()
  where id = v_item.id;

  if v_batch_id is not null then
    update public.stock_batches
    set qty_on_hand = coalesce(qty_on_hand,0) + v_qty_delta,
        updated_at = now()
    where id = v_batch_id and tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id;
    if not found then
      raise exception 'batch not found for warehouse/variant';
    end if;
  end if;

  -- Ledger convention (schema-compatible: qty/qty_in_base CHECK > 0):
  -- movement_type stays 'adjustment'; qty/qty_in_base store abs(delta).
  -- Direction is encoded in reference_type; stock_items.on_hand_qty is the signed source of truth.
  v_movement_type := 'adjustment';
  v_abs_qty := abs(v_qty_delta);
  v_reference_type := case when v_qty_delta >= 0 then 'adjustment_increase' else 'adjustment_decrease' end;

  insert into public.stock_movements (
    tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base,
    unit_cost, currency_code, reference_type, reference_id, idempotency_key, occurred_at, note
  ) values (
    v_tenant_id, v_warehouse_id, v_variant_id, v_batch_id, v_movement_type, v_abs_qty, null, v_abs_qty,
    v_unit_cost, v_currency_code, v_reference_type,
    null, v_idempotency_key, v_occurred_at, v_reason
  ) returning id into v_movement_id;

  return jsonb_build_object(
    'status','ok',
    'movement_id', v_movement_id,
    'stock_item_id', v_item.id,
    'qty_delta_in_base', v_qty_delta,
    'on_hand_qty', v_new_on_hand,
    'avg_cost', v_new_avg,
    'last_cost', case when v_qty_delta > 0 and v_unit_cost is not null then v_unit_cost else v_item.last_cost end
  );
exception
  when unique_violation then
    select id into v_existing_id
    from public.stock_movements
    where tenant_id = v_tenant_id and idempotency_key = v_idempotency_key
    limit 1;
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
end;
$$;


create or replace function public.inventory_complete_transfer(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_transfer_id uuid := (p->>'transfer_id')::uuid;
  v_occurred_at timestamptz := coalesce(nullif(p->>'occurred_at','')::timestamptz, now());
  v_notes text := nullif(p->>'notes','');
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_existing_id uuid;
  v_transfer public.stock_transfers%rowtype;
  v_line record;
  v_from_item public.stock_items%rowtype;
  v_to_item public.stock_items%rowtype;
  v_new_from_on_hand numeric(18,6);
  v_new_to_on_hand numeric(18,6);
  v_new_to_avg numeric(18,6);
  v_out_movement_id uuid;
  v_in_movement_id uuid;
  v_movement_ids jsonb := '[]'::jsonb;
begin
  if v_tenant_id is null or v_transfer_id is null then
    raise exception 'tenant_id and transfer_id are required';
  end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then
    raise exception 'idempotency_key is required';
  end if;

  select sm.id into v_existing_id
  from public.stock_movements sm
  where sm.tenant_id = v_tenant_id
    and sm.reference_type = 'stock_transfer'
    and sm.reference_id = v_transfer_id
    and sm.idempotency_key like (v_idempotency_key || ':%')
  limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','transfer_id',v_transfer_id,'idempotency_key',v_idempotency_key);
  end if;

  select * into v_transfer
  from public.stock_transfers
  where id = v_transfer_id and tenant_id = v_tenant_id
  for update;
  if not found then
    raise exception 'TRANSFER_NOT_FOUND';
  end if;
  if v_transfer.status = 'completed' then
    return jsonb_build_object('status','duplicate','transfer_id',v_transfer_id,'message','transfer already completed');
  end if;
  if v_transfer.status = 'cancelled' then
    raise exception 'TRANSFER_CANCELLED';
  end if;
  if v_transfer.from_warehouse_id = v_transfer.to_warehouse_id then
    raise exception 'INVALID_TRANSFER_WAREHOUSES';
  end if;

  for v_line in
    select l.id, l.variant_id, l.batch_id, l.unit_id, l.qty, l.qty_in_base
    from public.stock_transfer_lines l
    where l.tenant_id = v_tenant_id and l.transfer_id = v_transfer_id
    order by l.created_at asc, l.id asc
  loop
    if v_line.qty_in_base is null or v_line.qty_in_base <= 0 then
      raise exception 'TRANSFER_LINE_INVALID_QTY';
    end if;

    -- Source item lock/upsert
    select * into v_from_item
    from public.stock_items
    where tenant_id = v_tenant_id and warehouse_id = v_transfer.from_warehouse_id and variant_id = v_line.variant_id
    for update;
    if not found then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
      values (v_tenant_id, v_transfer.from_warehouse_id, v_line.variant_id, 0, 0, null, null)
      returning * into v_from_item;
    end if;

    v_new_from_on_hand := coalesce(v_from_item.on_hand_qty,0) - v_line.qty_in_base;
    if v_new_from_on_hand < 0 then
      raise exception 'NEGATIVE_STOCK_NOT_ALLOWED';
    end if;

    -- Destination item lock/upsert
    select * into v_to_item
    from public.stock_items
    where tenant_id = v_tenant_id and warehouse_id = v_transfer.to_warehouse_id and variant_id = v_line.variant_id
    for update;
    if not found then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
      values (v_tenant_id, v_transfer.to_warehouse_id, v_line.variant_id, 0, 0, null, null)
      returning * into v_to_item;
    end if;

    v_new_to_on_hand := coalesce(v_to_item.on_hand_qty,0) + v_line.qty_in_base;
    v_new_to_avg := v_to_item.avg_cost;
    if v_from_item.avg_cost is not null then
      if coalesce(v_to_item.on_hand_qty,0) <= 0 or v_to_item.avg_cost is null then
        v_new_to_avg := v_from_item.avg_cost;
      else
        v_new_to_avg := ((v_to_item.on_hand_qty * v_to_item.avg_cost) + (v_line.qty_in_base * v_from_item.avg_cost)) / nullif(v_new_to_on_hand,0);
      end if;
    end if;

    update public.stock_items
    set on_hand_qty = v_new_from_on_hand, updated_at = now()
    where id = v_from_item.id;

    update public.stock_items
    set on_hand_qty = v_new_to_on_hand,
        avg_cost = v_new_to_avg,
        last_cost = coalesce(v_from_item.last_cost, v_to_item.last_cost),
        updated_at = now()
    where id = v_to_item.id;

    if v_line.batch_id is not null then
      -- MVP: move batch quantity record only when batch belongs to source warehouse/variant.
      update public.stock_batches
      set qty_on_hand = coalesce(qty_on_hand,0) - v_line.qty_in_base,
          updated_at = now()
      where id = v_line.batch_id and tenant_id = v_tenant_id and warehouse_id = v_transfer.from_warehouse_id and variant_id = v_line.variant_id;
      if not found then
        raise exception 'BATCH_NOT_FOUND_IN_SOURCE';
      end if;
      -- Destination batch tracking for transfer is deferred (batch identity is warehouse-specific in this draft).
    end if;

    insert into public.stock_movements (
      tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base,
      unit_cost, currency_code, reference_type, reference_id, idempotency_key, occurred_at, note
    ) values (
      v_tenant_id, v_transfer.from_warehouse_id, v_line.variant_id, v_line.batch_id, 'transfer_out', v_line.qty, v_line.unit_id, v_line.qty_in_base,
      v_from_item.avg_cost, null, 'stock_transfer', v_transfer_id, (v_idempotency_key || ':out:' || v_line.id::text), v_occurred_at, coalesce(v_notes, v_transfer.notes)
    ) returning id into v_out_movement_id;

    insert into public.stock_movements (
      tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base,
      unit_cost, currency_code, reference_type, reference_id, idempotency_key, occurred_at, note
    ) values (
      v_tenant_id, v_transfer.to_warehouse_id, v_line.variant_id, null, 'transfer_in', v_line.qty, v_line.unit_id, v_line.qty_in_base,
      v_from_item.avg_cost, null, 'stock_transfer', v_transfer_id, (v_idempotency_key || ':in:' || v_line.id::text), v_occurred_at, coalesce(v_notes, v_transfer.notes)
    ) returning id into v_in_movement_id;

    v_movement_ids := v_movement_ids || jsonb_build_array(v_out_movement_id, v_in_movement_id);
  end loop;

  if jsonb_array_length(v_movement_ids) = 0 then
    raise exception 'TRANSFER_HAS_NO_LINES';
  end if;

  update public.stock_transfers
  set status = 'completed',
      notes = coalesce(v_notes, notes),
      updated_at = now()
  where id = v_transfer_id;

  return jsonb_build_object(
    'status','ok',
    'transfer_id', v_transfer_id,
    'movement_ids', v_movement_ids
  );
exception
  when unique_violation then
    return jsonb_build_object('status','duplicate','transfer_id',v_transfer_id,'idempotency_key',v_idempotency_key);
end;
$$;



create or replace function public.inventory_approve_count(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_count_id uuid := (p->>'count_id')::uuid;
  v_notes text := nullif(p->>'notes','');
  v_approved_at timestamptz := coalesce(nullif(p->>'approved_at','')::timestamptz, now());
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_count public.inventory_counts%rowtype;
  v_line record;
  v_item public.stock_items%rowtype;
  v_existing_id uuid;
  v_delta numeric(18,6);
  v_new_on_hand numeric(18,6);
  v_movement_ids jsonb := '[]'::jsonb;
  v_movement_id uuid;
begin
  if v_tenant_id is null or v_count_id is null then raise exception 'tenant_id and count_id are required'; end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then raise exception 'idempotency_key is required'; end if;

  select sm.id into v_existing_id
  from public.stock_movements sm
  where sm.tenant_id = v_tenant_id
    and sm.reference_type = 'inventory_count'
    and sm.reference_id = v_count_id
    and sm.idempotency_key like (v_idempotency_key || ':%')
  limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','count_id',v_count_id,'idempotency_key',v_idempotency_key);
  end if;

  select * into v_count from public.inventory_counts where id = v_count_id and tenant_id = v_tenant_id for update;
  if not found then raise exception 'COUNT_NOT_FOUND'; end if;
  if v_count.status = 'approved' then
    return jsonb_build_object('status','duplicate','count_id',v_count_id,'message','count already approved');
  end if;
  if v_count.status = 'cancelled' then raise exception 'COUNT_CANCELLED'; end if;

  for v_line in
    select l.id, l.variant_id, l.batch_id, l.expected_qty, l.counted_qty, l.difference_qty
    from public.inventory_count_lines l
    where l.tenant_id = v_tenant_id and l.count_id = v_count_id
    order by l.created_at asc, l.id asc
    for update
  loop
    if v_line.counted_qty is null then continue; end if;
    v_delta := coalesce(v_line.difference_qty, (v_line.counted_qty - coalesce(v_line.expected_qty,0)));
    if v_delta = 0 then continue; end if;

    select * into v_item
    from public.stock_items
    where tenant_id = v_tenant_id and warehouse_id = v_count.warehouse_id and variant_id = v_line.variant_id
    for update;
    if not found then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
      values (v_tenant_id, v_count.warehouse_id, v_line.variant_id, 0, 0, null, null)
      returning * into v_item;
    end if;

    v_new_on_hand := coalesce(v_item.on_hand_qty,0) + v_delta;
    if v_new_on_hand < 0 then raise exception 'NEGATIVE_STOCK_NOT_ALLOWED'; end if;

    update public.stock_items set on_hand_qty = v_new_on_hand, updated_at = now() where id = v_item.id;

    insert into public.stock_movements (
      tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base, unit_cost, currency_code,
      reference_type, reference_id, idempotency_key, occurred_at, note
    ) values (
      v_tenant_id, v_count.warehouse_id, v_line.variant_id, v_line.batch_id,
      'adjustment',
      abs(v_delta), null, abs(v_delta), null, null,
      case when v_delta >= 0 then 'inventory_count_increase' else 'inventory_count_decrease' end,
      v_count_id, (v_idempotency_key || ':' || v_line.id::text), v_approved_at,
      coalesce(v_notes, v_count.notes)
    ) returning id into v_movement_id;
    v_movement_ids := v_movement_ids || jsonb_build_array(v_movement_id);
  end loop;

  update public.inventory_counts
  set status = 'approved', approved_at = v_approved_at, notes = coalesce(v_notes, notes), updated_at = now()
  where id = v_count_id;

  return jsonb_build_object('status','ok','count_id',v_count_id,'movement_ids',v_movement_ids);
exception
  when unique_violation then
    return jsonb_build_object('status','duplicate','count_id',v_count_id,'idempotency_key',v_idempotency_key);
end;
$$;


create or replace function public.inventory_post_damage_expiry(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_warehouse_id uuid := (p->>'warehouse_id')::uuid;
  v_variant_id uuid := (p->>'variant_id')::uuid;
  v_batch_id uuid := nullif(p->>'batch_id','')::uuid;
  v_qty numeric(18,6) := (p->>'qty')::numeric;
  v_reason text := nullif(btrim(p->>'reason'),'');
  v_movement_type text := coalesce(nullif(p->>'movement_type',''), 'damage');
  v_occurred_at timestamptz := coalesce(nullif(p->>'occurred_at','')::timestamptz, now());
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_existing_id uuid;
  v_movement_id uuid;
  v_item public.stock_items%rowtype;
  v_new_on_hand numeric(18,6);
begin
  if v_tenant_id is null or v_warehouse_id is null or v_variant_id is null then raise exception 'tenant_id, warehouse_id, variant_id are required'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'qty must be > 0'; end if;
  if v_reason is null then raise exception 'reason is required'; end if;
  if v_movement_type not in ('damage','expired') then raise exception 'movement_type must be damage or expired'; end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then raise exception 'idempotency_key is required'; end if;

  select sm.id into v_existing_id from public.stock_movements sm where sm.tenant_id = v_tenant_id and sm.idempotency_key = v_idempotency_key limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
  end if;

  select * into v_item from public.stock_items where tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id for update;
  if not found then
    insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
    values (v_tenant_id, v_warehouse_id, v_variant_id, 0, 0, null, null)
    returning * into v_item;
  end if;

  v_new_on_hand := coalesce(v_item.on_hand_qty,0) - v_qty;
  if v_new_on_hand < 0 then raise exception 'NEGATIVE_STOCK_NOT_ALLOWED'; end if;

  update public.stock_items set on_hand_qty = v_new_on_hand, updated_at = now() where id = v_item.id;

  if v_batch_id is not null then
    update public.stock_batches
    set qty_on_hand = coalesce(qty_on_hand,0) - v_qty, updated_at = now()
    where id = v_batch_id and tenant_id = v_tenant_id and warehouse_id = v_warehouse_id and variant_id = v_variant_id;
    if not found then raise exception 'BATCH_NOT_FOUND_IN_WAREHOUSE'; end if;
  end if;

  insert into public.stock_movements (
    tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base, unit_cost, currency_code,
    reference_type, reference_id, idempotency_key, occurred_at, note
  ) values (
    v_tenant_id, v_warehouse_id, v_variant_id, v_batch_id, v_movement_type, v_qty, null, v_qty, null, null,
    'damage_expiry', null, v_idempotency_key, v_occurred_at, v_reason
  ) returning id into v_movement_id;

  return jsonb_build_object('status','ok','movement_id',v_movement_id,'stock_item_id',v_item.id,'on_hand_qty',v_new_on_hand);
exception
  when unique_violation then
    select sm.id into v_existing_id from public.stock_movements sm where sm.tenant_id = v_tenant_id and sm.idempotency_key = v_idempotency_key limit 1;
    return jsonb_build_object('status','duplicate','movement_id',v_existing_id,'idempotency_key',v_idempotency_key);
end;
$$;


create or replace function public.inventory_import_opening_stock_commit(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_warehouse_id uuid := (p->>'warehouse_id')::uuid;
  v_idempotency_key text := nullif(p->>'idempotency_key','');
  v_rows jsonb := coalesce(p->'rows', '[]'::jsonb);
  v_row jsonb;
  v_idx int := 0;
  v_variant_id uuid;
  v_batch_id uuid;
  v_qty numeric(18,6);
  v_unit_cost numeric(18,6);
  v_note text;
  v_existing_id uuid;
  v_movement_id uuid;
  v_item public.stock_items%rowtype;
  v_new_on_hand numeric(18,6);
  v_new_avg numeric(18,6);
  v_result_ids jsonb := '[]'::jsonb;
  v_row_warehouse_id uuid;
begin
  if v_tenant_id is null or v_warehouse_id is null then raise exception 'tenant_id and warehouse_id are required'; end if;
  if v_idempotency_key is null or btrim(v_idempotency_key) = '' then raise exception 'idempotency_key is required'; end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then raise exception 'rows is required'; end if;

  select sm.id into v_existing_id
  from public.stock_movements sm
  where sm.tenant_id = v_tenant_id
    and sm.reference_type = 'opening_stock_import'
    and sm.idempotency_key like (v_idempotency_key || ':%')
  limit 1;
  if v_existing_id is not null then
    return jsonb_build_object('status','duplicate','idempotency_key',v_idempotency_key);
  end if;

  for v_row in select value from jsonb_array_elements(v_rows)
  loop
    v_idx := v_idx + 1;
    v_variant_id := nullif(v_row->>'variant_id','')::uuid;
    v_row_warehouse_id := coalesce(nullif(v_row->>'warehouse_id','')::uuid, v_warehouse_id);
    v_batch_id := nullif(v_row->>'batch_id','')::uuid;
    v_qty := (v_row->>'qty')::numeric;
    v_unit_cost := nullif(v_row->>'unit_cost','')::numeric;
    v_note := nullif(v_row->>'note','');

    if v_row_warehouse_id <> v_warehouse_id then
      raise exception 'row warehouse_id must match request warehouse_id (multi-warehouse import not supported) row=%', v_idx;
    end if;
    if v_variant_id is null then raise exception 'variant_id is required for row %', v_idx; end if;
    if v_qty is null or v_qty <= 0 then raise exception 'qty must be > 0 for row %', v_idx; end if;
    if v_unit_cost is not null and v_unit_cost < 0 then raise exception 'unit_cost must be >= 0 for row %', v_idx; end if;

    select sm.id into v_existing_id
    from public.stock_movements sm
    where sm.tenant_id = v_tenant_id and sm.warehouse_id = v_row_warehouse_id and sm.variant_id = v_variant_id
      and sm.reference_type in ('opening_balance','opening_stock_import')
    limit 1;
    if v_existing_id is not null then
      raise exception 'OPENING_ALREADY_EXISTS_FOR_VARIANT row=% variant_id=%', v_idx, v_variant_id;
    end if;

    select * into v_item
    from public.stock_items
    where tenant_id = v_tenant_id and warehouse_id = v_row_warehouse_id and variant_id = v_variant_id
    for update;
    if not found then
      insert into public.stock_items (tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost, last_cost)
      values (v_tenant_id, v_row_warehouse_id, v_variant_id, 0, 0, null, null)
      returning * into v_item;
    end if;

    v_new_on_hand := coalesce(v_item.on_hand_qty,0) + v_qty;
    v_new_avg := v_item.avg_cost;
    if v_unit_cost is not null then
      if coalesce(v_item.on_hand_qty,0) <= 0 or v_item.avg_cost is null then
        v_new_avg := v_unit_cost;
      else
        v_new_avg := ((v_item.on_hand_qty * v_item.avg_cost) + (v_qty * v_unit_cost)) / nullif(v_new_on_hand,0);
      end if;
    end if;

    update public.stock_items
    set on_hand_qty = v_new_on_hand,
        avg_cost = v_new_avg,
        last_cost = coalesce(v_unit_cost, v_item.last_cost),
        updated_at = now()
    where id = v_item.id;

    insert into public.stock_movements (
      tenant_id, warehouse_id, variant_id, batch_id, movement_type, qty, unit_id, qty_in_base, unit_cost, currency_code,
      reference_type, reference_id, idempotency_key, occurred_at, note
    ) values (
      v_tenant_id, v_row_warehouse_id, v_variant_id, v_batch_id, 'opening', v_qty, null, v_qty, v_unit_cost, null,
      'opening_stock_import', null, (v_idempotency_key || ':' || v_idx::text), now(), coalesce(v_note, 'Opening stock import')
    ) returning id into v_movement_id;

    v_result_ids := v_result_ids || jsonb_build_array(v_movement_id);
  end loop;

  return jsonb_build_object('status','ok','warehouse_id',v_warehouse_id,'imported_rows',jsonb_array_length(v_result_ids),'movement_ids',v_result_ids,'idempotency_key',v_idempotency_key);
exception
  when unique_violation then
    return jsonb_build_object('status','duplicate','idempotency_key',v_idempotency_key);
end;
$$;

create or replace function public.inventory_create_transfer(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id uuid := (p->>'tenant_id')::uuid;
  v_from_warehouse_id uuid := (p->>'from_warehouse_id')::uuid;
  v_to_warehouse_id uuid := (p->>'to_warehouse_id')::uuid;
  v_reference_no text := nullif(btrim(p->>'reference_no'), '');
  v_notes text := nullif(btrim(p->>'notes'), '');
  v_status text := coalesce(nullif(btrim(p->>'status'), ''), 'draft');
  v_lines jsonb := coalesce(p->'lines', '[]'::jsonb);
  v_line jsonb;
  v_transfer_id uuid;
  v_created_at timestamptz := now();
  v_variant_id uuid;
  v_batch_id uuid;
  v_unit_id uuid;
  v_qty numeric(18,6);
  v_qty_in_base numeric(18,6);
  v_lines_out jsonb := '[]'::jsonb;
  v_line_id uuid;
begin
  if v_tenant_id is null or v_from_warehouse_id is null or v_to_warehouse_id is null then
    raise exception 'tenant_id, from_warehouse_id, to_warehouse_id are required';
  end if;
  if v_from_warehouse_id = v_to_warehouse_id then
    raise exception 'from_warehouse_id and to_warehouse_id must differ';
  end if;
  if v_status not in ('draft','in_transit') then
    raise exception 'status must be draft or in_transit';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'lines is required';
  end if;

  insert into public.stock_transfers (
    tenant_id, from_warehouse_id, to_warehouse_id, status, reference_no, notes, created_at, updated_at
  ) values (
    v_tenant_id, v_from_warehouse_id, v_to_warehouse_id, v_status, v_reference_no, v_notes, v_created_at, v_created_at
  ) returning id into v_transfer_id;

  for v_line in select value from jsonb_array_elements(v_lines)
  loop
    v_variant_id := (v_line->>'variant_id')::uuid;
    v_batch_id := nullif(v_line->>'batch_id', '')::uuid;
    v_unit_id := nullif(v_line->>'unit_id', '')::uuid;
    v_qty := (v_line->>'qty')::numeric;
    v_qty_in_base := coalesce(nullif(v_line->>'qty_in_base','')::numeric, v_qty);

    if v_variant_id is null then raise exception 'line.variant_id is required'; end if;
    if v_qty is null or v_qty <= 0 then raise exception 'line.qty must be > 0'; end if;
    if v_qty_in_base is null or v_qty_in_base <= 0 then raise exception 'line.qty_in_base must be > 0'; end if;

    perform 1 from public.product_variants pv where pv.id = v_variant_id and pv.tenant_id = v_tenant_id;
    if not found then raise exception 'variant not found in tenant (%)', v_variant_id; end if;

    insert into public.stock_transfer_lines (
      tenant_id, transfer_id, variant_id, batch_id, unit_id, qty, qty_in_base, created_at, updated_at
    ) values (
      v_tenant_id, v_transfer_id, v_variant_id, v_batch_id, v_unit_id, v_qty, v_qty_in_base, v_created_at, v_created_at
    ) returning id into v_line_id;

    v_lines_out := v_lines_out || jsonb_build_array(jsonb_build_object(
      'id', v_line_id,
      'variant_id', v_variant_id,
      'batch_id', v_batch_id,
      'unit_id', v_unit_id,
      'qty', v_qty,
      'qty_in_base', v_qty_in_base
    ));
  end loop;

  return jsonb_build_object(
    'status', 'ok',
    'transfer', jsonb_build_object(
      'id', v_transfer_id,
      'tenant_id', v_tenant_id,
      'from_warehouse_id', v_from_warehouse_id,
      'to_warehouse_id', v_to_warehouse_id,
      'status', v_status,
      'reference_no', v_reference_no,
      'notes', v_notes
    ),
    'lines', v_lines_out
  );
end;
$$;

grant execute on function public.inventory_post_opening_balance(jsonb) to authenticated;
grant execute on function public.inventory_post_adjustment(jsonb) to authenticated;
grant execute on function public.inventory_create_transfer(jsonb) to authenticated;
grant execute on function public.inventory_complete_transfer(jsonb) to authenticated;
grant execute on function public.inventory_approve_count(jsonb) to authenticated;
grant execute on function public.inventory_post_damage_expiry(jsonb) to authenticated;
grant execute on function public.inventory_import_opening_stock_commit(jsonb) to authenticated;

commit;
