-- Tadber (tadber) - P7 gap-closure draft (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Purpose: close remaining P7 gaps after 202612220008_p7_notifications_draft.sql
--   1) server-side/system event enqueue RPC (service_role/cron) without requiring
--      auth.uid() manager session
--   2) device connector event log for printer/cash drawer/barcode/QR/biometric
--      integrations (metadata only; no secrets)
--   3) helper RPC for device attendance ingestion (QR/biometric connector)
--
-- Isolation/safety:
--   - tenant_id on every row; RLS enabled.
--   - no FK into other module tables; UUID references only.
--   - no secrets stored; device tokens/signing secrets stay in env.
--   - additive/idempotent.
-- -----------------------------------------------------------------------------

begin;

create table if not exists public.notifications_device_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  device_type text not null, -- printer|cash_drawer|barcode_scanner|qr_scanner|biometric|other
  device_id text,
  event_type text not null,   -- device.print|device.cash_drawer.open|device.barcode.scan|attendance.qr|attendance.biometric ...
  source_ref text,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'received',
  error text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint notifications_device_events_type_not_blank check (btrim(device_type) <> '' and btrim(event_type) <> '')
);
create index if not exists idx_notifications_device_events_tenant_created
  on public.notifications_device_events(tenant_id, created_at desc);
create index if not exists idx_notifications_device_events_tenant_type
  on public.notifications_device_events(tenant_id, device_type, event_type);
create unique index if not exists uq_notifications_device_events_dedupe
  on public.notifications_device_events(tenant_id, event_type, source_ref)
  where source_ref is not null and btrim(source_ref) <> '';

alter table public.notifications_device_events enable row level security;
drop policy if exists notifications_device_events_select on public.notifications_device_events;
create policy notifications_device_events_select on public.notifications_device_events
  for select using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_device_events_insert on public.notifications_device_events;
create policy notifications_device_events_insert on public.notifications_device_events
  for insert with check (public.can_manage_notifications(tenant_id));
drop policy if exists notifications_device_events_update on public.notifications_device_events;
create policy notifications_device_events_update on public.notifications_device_events
  for update using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

-- System/cron enqueue: allows trusted service_role or authorized manager.
create or replace function public.notifications_enqueue_system_event(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_event_id uuid := coalesce((p->>'event_id')::uuid, gen_random_uuid());
  v_event_type text := nullif(btrim(p->>'event_type'), '');
  v_payload jsonb := coalesce(p->'payload_json', '{}'::jsonb);
  v_source text := coalesce(nullif(btrim(p->>'source'), ''), 'system');
  v_source_id text := nullif(btrim(p->>'source_id'), '');
  v_inserted uuid;
  v_result jsonb;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if v_event_type is null then raise exception 'event_type is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;

  insert into public.notifications_event_inbox (tenant_id, source, source_id, event_id, event_type, payload_json, status)
  values (v_tenant, v_source, v_source_id, v_event_id, v_event_type, v_payload, 'received')
  on conflict (tenant_id, source, event_id) do nothing
  returning id into v_inserted;

  if v_inserted is null then
    return jsonb_build_object('status','duplicate','event_id',v_event_id,'event_type',v_event_type);
  end if;

  -- Call existing enqueue logic (same transaction). notifications_enqueue_from_event
  -- requires manager role; when called by service_role we inline the same insert path
  -- by temporarily allowing via a direct job creation block.
  if auth.role() = 'service_role' then
    -- service_role path: create jobs directly using active subscriptions.
    insert into public.notifications_jobs
      (tenant_id,event_id,subscription_id,channel,provider_id,template_id,recipient,payload_json,status,idempotency_key)
    select
      v_tenant, v_event_id, s.id, s.channel, s.provider_id, s.template_id,
      nullif(coalesce(v_payload->>'recipient', v_payload->>'phone', v_payload->>'email'), ''),
      jsonb_build_object(
        'event_type', v_event_type,
        'payload', v_payload,
        'message', case
          when t.id is not null then public.notifications_render_template(t.body, v_payload)
          else v_event_type
        end
      ),
      'queued',
      'event:' || v_event_id::text || ':' || s.id::text
    from public.notifications_subscriptions s
    left join public.notifications_templates t on t.id = s.template_id and t.tenant_id = v_tenant
    where s.tenant_id = v_tenant and s.is_active and lower(s.event_type) = lower(v_event_type)
    on conflict (tenant_id, idempotency_key) where idempotency_key is not null do nothing;

    insert into public.notifications_logs (tenant_id, job_id, event_id, channel, status, response_json)
    select j.tenant_id, j.id, j.event_id, j.channel, 'queued', jsonb_build_object('source','system_event','event_type',v_event_type)
    from public.notifications_jobs j
    where j.tenant_id = v_tenant and j.event_id = v_event_id
      and not exists (select 1 from public.notifications_logs l where l.job_id = j.id and l.status = 'queued' and l.response_json->>'source' = 'system_event');

    update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
    return jsonb_build_object('status','ok','event_id',v_event_id,'event_type',v_event_type,'mode','service_role');
  end if;

  v_result := public.notifications_enqueue_from_event(jsonb_build_object(
    'tenant_id', v_tenant,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'payload_json', v_payload
  ));
  update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
  return jsonb_build_object('status','ok','event_id',v_event_id,'event_type',v_event_type,'mode','manager','enqueue',v_result);
end;
$$;

-- Device attendance ingestion (QR/biometric connector) - trusted service_role only.
-- Records device event + performs check-in/out through existing HR RPCs.
create or replace function public.notifications_ingest_attendance_device(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_employee_id uuid := (p->>'employee_id')::uuid;
  v_action text := lower(coalesce(nullif(btrim(p->>'action'),''), 'check_in'));
  v_event_type text := coalesce(nullif(btrim(p->>'event_type'),''), 'attendance.device');
  v_result jsonb;
  v_device_event_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required';
  end if;
  if v_tenant is null or v_employee_id is null then
    raise exception 'tenant_id and employee_id are required';
  end if;
  if v_action not in ('check_in','check_out') then
    raise exception 'invalid action';
  end if;

  insert into public.notifications_device_events
    (tenant_id, branch_id, device_type, device_id, event_type, source_ref, payload_json, status)
  values
    (v_tenant, (p->>'branch_id')::uuid, coalesce(nullif(p->>'device_type',''),'biometric'),
     nullif(p->>'device_id',''), v_event_type, nullif(p->>'source_ref',''),
     coalesce(p->'payload_json','{}'::jsonb) || jsonb_build_object('employee_id', v_employee_id, 'action', v_action),
     'received')
  returning id into v_device_event_id;

  if v_action = 'check_in' then
    v_result := public.hr_attendance_check_in(jsonb_build_object(
      'tenant_id', v_tenant,
      'employee_id', v_employee_id,
      'branch_id', (p->>'branch_id')::uuid,
      'work_date', p->>'work_date',
      'method', coalesce(nullif(p->>'method',''), 'qr'),
      'device_id', p->>'device_id',
      'source_ref', p->>'source_ref',
      'note', p->>'note'
    ));
  else
    v_result := public.hr_attendance_check_out(jsonb_build_object(
      'tenant_id', v_tenant,
      'employee_id', v_employee_id,
      'work_date', p->>'work_date',
      'note', p->>'note'
    ));
  end if;

  update public.notifications_device_events
     set status = 'processed', payload_json = payload_json || jsonb_build_object('result', v_result)
   where id = v_device_event_id;

  return jsonb_build_object('status','ok','device_event_id',v_device_event_id,'action',v_action,'result',v_result);
end;
$$;

grant execute on function public.notifications_enqueue_system_event(jsonb) to authenticated;
grant execute on function public.notifications_enqueue_system_event(jsonb) to service_role;
grant execute on function public.notifications_ingest_attendance_device(jsonb) to service_role;


-- -----------------------------------------------------------------------------
-- Service-role compatibility for cron/worker (existing P7 RPCs require manager auth.uid())
-- -----------------------------------------------------------------------------
create or replace function public.notifications_enqueue_from_event(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_event_id uuid := (p->>'event_id')::uuid;
  v_event_type text := nullif(p->>'event_type','');
  v_payload jsonb := coalesce(p->'payload_json', '{}'::jsonb);
  v_sub record;
  v_tpl record;
  v_job public.notifications_jobs%rowtype;
  v_idem text;
  v_recipient text;
  v_message text;
  v_created integer := 0;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;
  if v_event_id is null or v_event_type is null then raise exception 'event_id and event_type are required'; end if;

  v_recipient := nullif(coalesce(v_payload->>'recipient', v_payload->>'phone', v_payload->>'email'), '');

  for v_sub in
    select s.* from public.notifications_subscriptions s
    where s.tenant_id = v_tenant and s.is_active and lower(s.event_type) = lower(v_event_type)
  loop
    v_idem := 'event:' || v_event_id::text || ':' || v_sub.id::text;
    v_message := v_event_type;
    if v_sub.template_id is not null then
      select * into v_tpl from public.notifications_templates
       where id = v_sub.template_id and tenant_id = v_tenant limit 1;
      if found then
        v_message := public.notifications_render_template(v_tpl.body, v_payload);
      end if;
    end if;

    insert into public.notifications_jobs
      (tenant_id,event_id,subscription_id,channel,provider_id,template_id,recipient,payload_json,status,idempotency_key)
    values
      (v_tenant,v_event_id,v_sub.id,v_sub.channel,v_sub.provider_id,v_sub.template_id,v_recipient,
       jsonb_build_object('event_type',v_event_type,'payload',v_payload,'message',v_message),
       'queued',v_idem)
    on conflict (tenant_id, idempotency_key) where idempotency_key is not null do nothing
    returning * into v_job;

    if v_job.id is not null then
      insert into public.notifications_logs (tenant_id,job_id,event_id,channel,status,response_json)
      values (v_tenant,v_job.id,v_event_id,v_sub.channel,'queued',jsonb_build_object('source','event','event_type',v_event_type));
      v_created := v_created + 1;
    end if;
  end loop;

  return jsonb_build_object('status','ok','created_jobs',v_created,'event_id',v_event_id,'event_type',v_event_type);
end;
$$;

create or replace function public.notifications_pull_event_inboxes(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_limit integer := greatest(1, least(coalesce((p->>'limit')::int, 50), 200));
  r record;
  v_seen integer := 0;
  v_enqueued integer := 0;
  v_inserted uuid;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;

  for r in
    select id::text as source_id, event_id, event_type, payload_json
      from public.crm_event_inbox
     where tenant_id = v_tenant
     order by created_at asc limit v_limit
  loop
    v_seen := v_seen + 1;
    insert into public.notifications_event_inbox (tenant_id,source,source_id,event_id,event_type,payload_json)
    values (v_tenant,'crm',r.source_id,r.event_id,r.event_type,r.payload_json)
    on conflict (tenant_id, source, event_id) do nothing returning id into v_inserted;
    if v_inserted is not null then
      perform public.notifications_enqueue_from_event(jsonb_build_object('tenant_id',v_tenant,'event_id',r.event_id,'event_type',r.event_type,'payload_json',r.payload_json));
      update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
      v_enqueued := v_enqueued + 1;
    end if;
  end loop;

  for r in
    select id::text as source_id, event_id, event_type, payload_json
      from public.hr_event_inbox
     where tenant_id = v_tenant
     order by created_at asc limit v_limit
  loop
    v_seen := v_seen + 1;
    insert into public.notifications_event_inbox (tenant_id,source,source_id,event_id,event_type,payload_json)
    values (v_tenant,'hr',r.source_id,r.event_id,r.event_type,r.payload_json)
    on conflict (tenant_id, source, event_id) do nothing returning id into v_inserted;
    if v_inserted is not null then
      perform public.notifications_enqueue_from_event(jsonb_build_object('tenant_id',v_tenant,'event_id',r.event_id,'event_type',r.event_type,'payload_json',r.payload_json));
      update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
      v_enqueued := v_enqueued + 1;
    end if;
  end loop;

  for r in
    select id::text as source_id, event_id, event_type, payload_json
      from public.accounting_event_inbox
     where tenant_id = v_tenant
     order by received_at asc limit v_limit
  loop
    v_seen := v_seen + 1;
    insert into public.notifications_event_inbox (tenant_id,source,source_id,event_id,event_type,payload_json)
    values (v_tenant,'accounting',r.source_id,r.event_id,r.event_type,r.payload_json)
    on conflict (tenant_id, source, event_id) do nothing returning id into v_inserted;
    if v_inserted is not null then
      perform public.notifications_enqueue_from_event(jsonb_build_object('tenant_id',v_tenant,'event_id',r.event_id,'event_type',r.event_type,'payload_json',r.payload_json));
      update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
      v_enqueued := v_enqueued + 1;
    end if;
  end loop;

  for r in
    select id::text as source_id, event_id, event_type, payload as payload_json
      from public.sync_outbox
     where tenant_id = v_tenant and status = 'sent'
     order by occurred_at asc limit v_limit
  loop
    v_seen := v_seen + 1;
    insert into public.notifications_event_inbox (tenant_id,source,source_id,event_id,event_type,payload_json)
    values (v_tenant,'pos_outbox',r.source_id,r.event_id,r.event_type,r.payload_json)
    on conflict (tenant_id, source, event_id) do nothing returning id into v_inserted;
    if v_inserted is not null then
      perform public.notifications_enqueue_from_event(jsonb_build_object('tenant_id',v_tenant,'event_id',r.event_id,'event_type',r.event_type,'payload_json',r.payload_json));
      update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
      v_enqueued := v_enqueued + 1;
    end if;
  end loop;

  return jsonb_build_object('status','ok','scanned',v_seen,'enqueued_events',v_enqueued);
end;
$$;

create or replace function public.notifications_scan_low_stock(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_limit integer := greatest(1, least(coalesce((p->>'limit')::int, 100), 500));
  v_today text := to_char(now() at time zone 'utc', 'YYYY-MM-DD');
  r record;
  v_event_id uuid;
  v_payload jsonb;
  v_inserted uuid;
  v_enqueued integer := 0;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;

  for r in
    select si.warehouse_id, si.variant_id, si.on_hand_qty, si.min_qty,
           w.name_ar as warehouse_name,
           coalesce(p.name_ar, '') as product_name,
           coalesce(pv.name_ar, '') as variant_name,
           pv.sku
      from public.stock_items si
      left join public.warehouses w on w.id = si.warehouse_id and w.tenant_id = si.tenant_id
      left join public.product_variants pv on pv.id = si.variant_id and pv.tenant_id = si.tenant_id
      left join public.products p on p.id = pv.product_id and p.tenant_id = si.tenant_id
     where si.tenant_id = v_tenant
       and si.min_qty is not null
       and si.on_hand_qty <= si.min_qty
     order by si.warehouse_id, si.variant_id
     limit v_limit
  loop
    v_event_id := public.notifications_uuid_from_seed(
      'inventory.stock.low:' || v_tenant::text || ':' || r.warehouse_id::text || ':' || r.variant_id::text || ':' || v_today
    );
    v_payload := jsonb_build_object(
      'warehouse', coalesce(nullif(r.warehouse_name,''), r.warehouse_id::text),
      'product', trim(coalesce(r.product_name,'') || ' ' || coalesce(r.variant_name,'') || case when r.sku is null then '' else ' [' || r.sku || ']' end),
      'qty', r.on_hand_qty::text,
      'min_qty', r.min_qty::text,
      'warehouse_id', r.warehouse_id,
      'variant_id', r.variant_id
    );
    insert into public.notifications_event_inbox (tenant_id,source,source_id,event_id,event_type,payload_json)
    values (v_tenant,'inventory_low_stock', r.warehouse_id::text || ':' || r.variant_id::text, v_event_id, 'inventory.stock.low', v_payload)
    on conflict (tenant_id, source, event_id) do nothing returning id into v_inserted;
    if v_inserted is not null then
      perform public.notifications_enqueue_from_event(jsonb_build_object('tenant_id',v_tenant,'event_id',v_event_id,'event_type','inventory.stock.low','payload_json',v_payload));
      update public.notifications_event_inbox set status='processed', processed_at=now() where id=v_inserted;
      v_enqueued := v_enqueued + 1;
    end if;
  end loop;

  return jsonb_build_object('status','ok','enqueued_events',v_enqueued);
end;
$$;

create or replace function public.notifications_claim_pending(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_limit integer := greatest(1, least(coalesce((p->>'limit')::int, 20), 100));
  v_jobs jsonb;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;

  with picked as (
    update public.notifications_jobs j
       set status = 'processing', claimed_at = now(), attempts = attempts + 1, updated_at = now()
     where j.id in (
       select id from public.notifications_jobs
        where tenant_id = v_tenant
          and (
            (status = 'queued' and (next_attempt_at is null or next_attempt_at <= now()))
            or (status = 'processing' and claimed_at < now() - interval '2 minutes')
          )
        order by scheduled_at asc, created_at asc
        limit v_limit
        for update skip locked
     )
     returning j.*
  )
  select coalesce(jsonb_agg(to_jsonb(picked)), '[]'::jsonb) into v_jobs from picked;

  return jsonb_build_object('status','ok','jobs',v_jobs);
end;
$$;

create or replace function public.notifications_mark_job_result(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_job_id uuid := (p->>'job_id')::uuid;
  v_status text := coalesce(nullif(p->>'status',''), 'sent');
  v_error text := nullif(p->>'error','');
  v_provider_message_id text := nullif(p->>'provider_message_id','');
  v_job public.notifications_jobs%rowtype;
  v_final_status text := v_status;
  v_next_attempt timestamptz := null;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;
  if v_job_id is null then raise exception 'job_id is required'; end if;
  if v_status not in ('queued','processing','sent','failed','cancelled') then raise exception 'invalid status'; end if;

  select * into v_job from public.notifications_jobs where id = v_job_id and tenant_id = v_tenant for update;
  if not found then raise exception 'job not found in tenant'; end if;

  if v_status = 'failed' and v_job.attempts < v_job.max_attempts then
    v_final_status := 'queued';
    v_next_attempt := now() + (least(v_job.attempts * v_job.attempts, 9) * interval '10 seconds');
  end if;

  update public.notifications_jobs
     set status = v_final_status,
         last_error = v_error,
         next_attempt_at = v_next_attempt,
         sent_at = case when v_status='sent' then now() else sent_at end,
         updated_at = now()
   where id = v_job.id and tenant_id = v_tenant
   returning * into v_job;

  insert into public.notifications_logs (tenant_id,job_id,event_id,channel,status,provider_message_id,response_json,error)
  values (v_tenant, v_job.id, v_job.event_id, v_job.channel, v_status, v_provider_message_id,
          coalesce(p->'response_json','{}'::jsonb) || jsonb_build_object('will_retry', v_final_status = 'queued' and v_status = 'failed'),
          v_error);

  return jsonb_build_object('status','ok','job',to_jsonb(v_job),'logged_status',v_status);
end;
$$;

create or replace function public.notifications_retry_job(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_job_id uuid := (p->>'job_id')::uuid;
  v_job public.notifications_jobs%rowtype;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if auth.role() <> 'service_role' and not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;
  if v_job_id is null then raise exception 'job_id is required'; end if;

  update public.notifications_jobs
     set status='queued', attempts=0, last_error=null, next_attempt_at=now(), claimed_at=null, updated_at=now()
   where id=v_job_id and tenant_id=v_tenant and status in ('failed','cancelled')
   returning * into v_job;
  if not found then raise exception 'retryable job not found in tenant'; end if;

  insert into public.notifications_logs (tenant_id,job_id,event_id,channel,status,response_json)
  values (v_tenant,v_job.id,v_job.event_id,v_job.channel,'queued',jsonb_build_object('source','retry'));
  return jsonb_build_object('status','ok','job',to_jsonb(v_job));
end;
$$;

grant execute on function public.notifications_enqueue_from_event(jsonb) to authenticated;
grant execute on function public.notifications_enqueue_from_event(jsonb) to service_role;
grant execute on function public.notifications_pull_event_inboxes(jsonb) to authenticated;
grant execute on function public.notifications_pull_event_inboxes(jsonb) to service_role;
grant execute on function public.notifications_scan_low_stock(jsonb) to authenticated;
grant execute on function public.notifications_scan_low_stock(jsonb) to service_role;
grant execute on function public.notifications_claim_pending(jsonb) to authenticated;
grant execute on function public.notifications_claim_pending(jsonb) to service_role;
grant execute on function public.notifications_mark_job_result(jsonb) to authenticated;
grant execute on function public.notifications_mark_job_result(jsonb) to service_role;
grant execute on function public.notifications_retry_job(jsonb) to authenticated;
grant execute on function public.notifications_retry_job(jsonb) to service_role;

commit;
