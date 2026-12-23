-- Tadber (tadber) - P7 Notifications & Integrations schema + RLS + RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P7 full (A: DB/queue/templates/subscriptions/logs; B: provider adapters
--        and webhook callbacks; C: event consumption from CRM/HR/accounting/POS
--        outbox + low-stock scan + retry/backoff).
-- Isolation model:
--   - Logical isolation inside the same Supabase/Postgres project (same as P1-P6).
--   - notifications_* tables always carry tenant_id.
--   - No foreign keys into accounting/POS/CRM/HR tables (UUID references only).
--   - Event consumption never updates other modules' inbox tables; it records its
--     own cursor in notifications_event_inbox.
--   - config_json holds NON-SECRET metadata only. Real provider credentials stay
--     in server environment variables (never in DB, code, or logs).
--   - Additive only; no destructive changes to existing tables.
-- -----------------------------------------------------------------------------

begin;

-- -----------------------------------------------------------------------------
-- Role helpers (same pattern as P5/P6)
-- -----------------------------------------------------------------------------
create or replace function public.can_read_notifications(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id and r.tenant_id = u.tenant_id
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and u.status = 'active'
      and lower(r.name) in ('owner','admin','manager','accountant','sales','hr manager','hr_manager','viewer')
  );
$$;

create or replace function public.can_manage_notifications(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id and r.tenant_id = u.tenant_id
    where u.auth_user_id = auth.uid()
      and u.tenant_id = p_tenant_id
      and u.status = 'active'
      and lower(r.name) in ('owner','admin','manager')
  );
$$;

-- Deterministic UUID from a seed (used for idempotent daily low-stock events).
create or replace function public.notifications_uuid_from_seed(p_seed text)
returns uuid
language sql immutable as $$
  select (
    substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-' || substr(h, 13, 4) || '-' ||
    substr(h, 17, 4) || '-' || substr(h, 21, 12)
  )::uuid
  from (select md5(p_seed) as h) s;
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table if not exists public.notifications_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  channel text not null,
  subject text,
  body text not null,
  variables_json jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_templates_name_not_blank check (btrim(name) <> ''),
  constraint notifications_templates_body_not_blank check (btrim(body) <> ''),
  constraint notifications_templates_channel_check check (channel in ('whatsapp','email','sms','in_app'))
);
create unique index if not exists uq_notifications_templates_tenant_name_channel
  on public.notifications_templates(tenant_id, lower(name), channel);
create index if not exists idx_notifications_templates_tenant_active
  on public.notifications_templates(tenant_id, is_active);

create table if not exists public.notifications_providers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null,
  name text not null,
  provider_type text not null default 'stub',
  config_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_providers_name_not_blank check (btrim(name) <> ''),
  constraint notifications_providers_channel_check check (channel in ('whatsapp','email','sms','in_app')),
  constraint notifications_providers_type_check check (provider_type in ('stub','in_app','meta_whatsapp','resend_email','twilio_sms','http_webhook'))
);
create unique index if not exists uq_notifications_providers_tenant_name
  on public.notifications_providers(tenant_id, lower(name));

create table if not exists public.notifications_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_type text not null,
  channel text not null,
  template_id uuid references public.notifications_templates(id) on delete set null,
  provider_id uuid references public.notifications_providers(id) on delete set null,
  is_active boolean not null default true,
  conditions_json jsonb not null default '{}'::jsonb,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_subscriptions_event_not_blank check (btrim(event_type) <> ''),
  constraint notifications_subscriptions_channel_check check (channel in ('whatsapp','email','sms','in_app'))
);
create index if not exists idx_notifications_subscriptions_tenant_event
  on public.notifications_subscriptions(tenant_id, lower(event_type), is_active);

create table if not exists public.notifications_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid,
  subscription_id uuid references public.notifications_subscriptions(id) on delete set null,
  channel text not null,
  provider_id uuid references public.notifications_providers(id) on delete set null,
  template_id uuid references public.notifications_templates(id) on delete set null,
  recipient text,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  last_error text,
  idempotency_key text,
  scheduled_at timestamptz not null default now(),
  next_attempt_at timestamptz default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_jobs_channel_check check (channel in ('whatsapp','email','sms','in_app')),
  constraint notifications_jobs_status_check check (status in ('queued','processing','sent','failed','cancelled')),
  constraint notifications_jobs_max_attempts_check check (max_attempts between 1 and 10)
);
-- Safe idempotent repair for databases where an earlier draft had NOT NULL here.
alter table public.notifications_jobs alter column next_attempt_at drop not null;

create unique index if not exists uq_notifications_jobs_tenant_idempotency
  on public.notifications_jobs(tenant_id, idempotency_key) where idempotency_key is not null;
create index if not exists idx_notifications_jobs_tenant_queue
  on public.notifications_jobs(tenant_id, status, next_attempt_at, scheduled_at);

create table if not exists public.notifications_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  job_id uuid references public.notifications_jobs(id) on delete set null,
  event_id uuid,
  channel text not null,
  status text not null,
  provider_message_id text,
  response_json jsonb not null default '{}'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  constraint notifications_logs_channel_check check (channel in ('whatsapp','email','sms','in_app')),
  constraint notifications_logs_status_check check (status in ('queued','processing','sent','failed','delivered','received','cancelled'))
);
create index if not exists idx_notifications_logs_tenant_created
  on public.notifications_logs(tenant_id, created_at desc);

create table if not exists public.notifications_webhook_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider_id uuid references public.notifications_providers(id) on delete set null,
  provider_message_id text,
  event_id uuid,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'received',
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_webhook_status_check check (status in ('received','processed','failed','duplicate'))
);
-- NULL provider_id must still deduplicate (Postgres treats NULLs as distinct in unique indexes).
drop index if exists uq_notifications_webhook_tenant_provider_msg;
create unique index if not exists uq_notifications_webhook_tenant_provider_msg
  on public.notifications_webhook_inbox(tenant_id, coalesce(provider_id, '00000000-0000-0000-0000-000000000000'::uuid), provider_message_id)
  where provider_message_id is not null;
create index if not exists idx_notifications_webhook_tenant_created
  on public.notifications_webhook_inbox(tenant_id, created_at desc);

create table if not exists public.notifications_event_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  source text not null,
  source_id text,
  event_id uuid not null,
  event_type text not null,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'received',
  error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_event_inbox_event_not_blank check (btrim(event_type) <> '')
);
create unique index if not exists uq_notifications_event_inbox_tenant_source_event
  on public.notifications_event_inbox(tenant_id, source, event_id);
create index if not exists idx_notifications_event_inbox_tenant_created
  on public.notifications_event_inbox(tenant_id, created_at desc);

-- -----------------------------------------------------------------------------
-- updated_at triggers (set_updated_at() exists from earlier drafts; redefine idempotently)
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists trg_notifications_templates_updated_at on public.notifications_templates;
create trigger trg_notifications_templates_updated_at before update on public.notifications_templates for each row execute function public.set_updated_at();
drop trigger if exists trg_notifications_providers_updated_at on public.notifications_providers;
create trigger trg_notifications_providers_updated_at before update on public.notifications_providers for each row execute function public.set_updated_at();
drop trigger if exists trg_notifications_subscriptions_updated_at on public.notifications_subscriptions;
create trigger trg_notifications_subscriptions_updated_at before update on public.notifications_subscriptions for each row execute function public.set_updated_at();
drop trigger if exists trg_notifications_jobs_updated_at on public.notifications_jobs;
create trigger trg_notifications_jobs_updated_at before update on public.notifications_jobs for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Template rendering (simple {{key}} substitution; no secrets)
-- -----------------------------------------------------------------------------
create or replace function public.notifications_render_template(p_body text, p_payload jsonb)
returns text
language plpgsql immutable as $$
declare
  v_vars jsonb := coalesce(p_payload, '{}'::jsonb);
  v_out text := coalesce(p_body, '');
  r record;
begin
  if jsonb_typeof(v_vars->'payload') = 'object' then
    v_vars := v_vars || (v_vars->'payload');
  end if;
  for r in select key, value from jsonb_each_text(v_vars) loop
    v_out := replace(v_out, '{{' || r.key || '}}', coalesce(r.value, ''));
  end loop;
  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- Defaults (idempotent): default in_app provider + templates + low-stock subscription
-- -----------------------------------------------------------------------------
create or replace function public.notifications_ensure_defaults(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_actor uuid;
  v_provider_id uuid;
  v_template_id uuid;
begin
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.notifications_providers (tenant_id, channel, name, provider_type, config_json, is_active, created_by)
  values (v_tenant, 'in_app', 'داخل التطبيق', 'in_app', '{}'::jsonb, true, v_actor)
  on conflict (tenant_id, lower(name)) do nothing;
  select id into v_provider_id from public.notifications_providers
   where tenant_id = v_tenant and lower(name) = lower('داخل التطبيق') limit 1;

  insert into public.notifications_templates (tenant_id, name, channel, subject, body, variables_json, created_by)
  values
    (v_tenant, 'نقص المخزون', 'in_app', 'تنبيه نقص مخزون',
     'تنبيه نقص مخزون: {{product}} في {{warehouse}} — الرصيد {{qty}} (الحد الأدنى {{min_qty}}).',
     '["product","warehouse","qty","min_qty"]'::jsonb, v_actor),
    (v_tenant, 'نقص المخزون واتساب', 'whatsapp', 'تنبيه نقص مخزون',
     'تنبيه نقص مخزون: {{product}} في {{warehouse}} — الرصيد {{qty}} (الحد الأدنى {{min_qty}}).',
     '["product","warehouse","qty","min_qty"]'::jsonb, v_actor),
    (v_tenant, 'ترحيل مسير الرواتب', 'in_app', 'مسير رواتب',
     'تم ترحيل مسير الرواتب {{month}} للموظف {{employee}} بمبلغ {{amount}}.',
     '["month","employee","amount"]'::jsonb, v_actor),
    (v_tenant, 'عميل محتمل جديد', 'in_app', 'عميل محتمل',
     'عميل محتمل جديد: {{lead}} ({{status}}).',
     '["lead","status"]'::jsonb, v_actor),
    (v_tenant, 'فاتورة نقطة بيع', 'in_app', 'عملية بيع',
     'تم تسجيل عملية بيع {{invoice_no}} بقيمة {{amount}}.',
     '["invoice_no","amount"]'::jsonb, v_actor)
  on conflict (tenant_id, lower(name), channel) do nothing;

  select id into v_template_id from public.notifications_templates
   where tenant_id = v_tenant and lower(name) = lower('نقص المخزون') and channel = 'in_app' limit 1;

  insert into public.notifications_subscriptions (tenant_id, event_type, channel, template_id, provider_id, is_active, created_by)
  values (v_tenant, 'inventory.stock.low', 'in_app', v_template_id, v_provider_id, true, v_actor)
  on conflict do nothing;

  return jsonb_build_object('status','ok','provider_id',v_provider_id,'template_id',v_template_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Enqueue helpers
-- -----------------------------------------------------------------------------
create or replace function public.notifications_enqueue_test(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_channel text := coalesce(nullif(p->>'channel',''), 'in_app');
  v_recipient text := nullif(p->>'recipient','');
  v_template uuid := (p->>'template_id')::uuid;
  v_provider uuid := (p->>'provider_id')::uuid;
  v_event uuid := coalesce((p->>'event_id')::uuid, gen_random_uuid());
  v_actor uuid;
  v_job public.notifications_jobs%rowtype;
  v_idem text := coalesce(nullif(p->>'idempotency_key',''), 'test:' || v_event::text || ':' || v_channel);
  v_message text := coalesce(nullif(p->>'message',''), 'تجربة إشعار من تَدبير');
begin
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;
  if v_channel not in ('whatsapp','email','sms','in_app') then raise exception 'invalid channel'; end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.notifications_jobs
    (tenant_id,event_id,channel,provider_id,template_id,recipient,payload_json,status,idempotency_key,created_by)
  values
    (v_tenant,v_event,v_channel,v_provider,v_template,v_recipient,
     jsonb_build_object('kind','test','message',v_message,'requested_by',v_actor),
     'queued',v_idem,v_actor)
  on conflict (tenant_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_job;

  if v_job.id is null then
    select * into v_job from public.notifications_jobs where tenant_id=v_tenant and idempotency_key=v_idem;
    return jsonb_build_object('status','duplicate','job',to_jsonb(v_job));
  end if;

  insert into public.notifications_logs (tenant_id,job_id,event_id,channel,status,response_json)
  values (v_tenant,v_job.id,v_event,v_channel,'queued',jsonb_build_object('source','test'));
  return jsonb_build_object('status','ok','job',to_jsonb(v_job));
end;
$$;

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
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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

-- -----------------------------------------------------------------------------
-- Event consumption (C): read-only on other modules' tables
-- -----------------------------------------------------------------------------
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
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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

-- Low-stock scan: turns current stock_items below min_qty into idempotent daily events.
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
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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

-- -----------------------------------------------------------------------------
-- Job processing / retry / webhooks (B)
-- -----------------------------------------------------------------------------
create or replace function public.notifications_claim_pending(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_limit integer := greatest(1, least(coalesce((p->>'limit')::int, 20), 100));
  v_jobs jsonb;
begin
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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
  if v_tenant is null or not public.can_manage_notifications(v_tenant) then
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

create or replace function public.notifications_capture_webhook(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_provider uuid := (p->>'provider_id')::uuid;
  v_msg text := nullif(p->>'provider_message_id','');
  v_row public.notifications_webhook_inbox%rowtype;
begin
  -- Authenticated tenant managers OR trusted service_role webhook receiver only.
  if auth.role() = 'service_role' then
    if v_tenant is null then raise exception 'tenant_id is required'; end if;
  elsif v_tenant is null or not public.can_manage_notifications(v_tenant) then
    raise exception 'not authorized for notifications';
  end if;

  if v_msg is not null then
    select * into v_row from public.notifications_webhook_inbox
     where tenant_id = v_tenant and provider_id is not distinct from v_provider and provider_message_id = v_msg limit 1;
    if found then
      return jsonb_build_object('status','duplicate','webhook',to_jsonb(v_row));
    end if;
  end if;

  insert into public.notifications_webhook_inbox (tenant_id,provider_id,provider_message_id,event_id,payload_json,status)
  values (v_tenant,v_provider,v_msg,(p->>'event_id')::uuid,coalesce(p->'payload_json','{}'::jsonb),'received')
  on conflict (tenant_id, coalesce(provider_id, '00000000-0000-0000-0000-000000000000'::uuid), provider_message_id) where provider_message_id is not null do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.notifications_webhook_inbox
     where tenant_id = v_tenant and provider_id is not distinct from v_provider and provider_message_id = v_msg;
    return jsonb_build_object('status','duplicate','webhook',to_jsonb(v_row));
  end if;

  if (p->>'status') in ('delivered','failed') and (p->>'event_id') is not null then
    insert into public.notifications_logs (tenant_id,event_id,channel,status,provider_message_id,response_json)
    values (v_tenant, (p->>'event_id')::uuid, coalesce(nullif(p->>'channel',''), 'whatsapp'),
            p->>'status', v_msg, coalesce(p->'payload_json','{}'::jsonb));
  end if;

  update public.notifications_webhook_inbox set status='processed', processed_at=now() where id=v_row.id returning * into v_row;
  return jsonb_build_object('status','ok','webhook',to_jsonb(v_row));
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.notifications_templates enable row level security;
alter table public.notifications_providers enable row level security;
alter table public.notifications_subscriptions enable row level security;
alter table public.notifications_jobs enable row level security;
alter table public.notifications_logs enable row level security;
alter table public.notifications_webhook_inbox enable row level security;
alter table public.notifications_event_inbox enable row level security;

drop policy if exists notifications_templates_select on public.notifications_templates;
create policy notifications_templates_select on public.notifications_templates for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_templates_write on public.notifications_templates;
create policy notifications_templates_write on public.notifications_templates for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_providers_select on public.notifications_providers;
create policy notifications_providers_select on public.notifications_providers for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_providers_write on public.notifications_providers;
create policy notifications_providers_write on public.notifications_providers for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_subscriptions_select on public.notifications_subscriptions;
create policy notifications_subscriptions_select on public.notifications_subscriptions for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_subscriptions_write on public.notifications_subscriptions;
create policy notifications_subscriptions_write on public.notifications_subscriptions for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_jobs_select on public.notifications_jobs;
create policy notifications_jobs_select on public.notifications_jobs for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_jobs_write on public.notifications_jobs;
create policy notifications_jobs_write on public.notifications_jobs for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_logs_select on public.notifications_logs;
create policy notifications_logs_select on public.notifications_logs for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_logs_write on public.notifications_logs;
create policy notifications_logs_write on public.notifications_logs for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_webhook_inbox_select on public.notifications_webhook_inbox;
create policy notifications_webhook_inbox_select on public.notifications_webhook_inbox for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_webhook_inbox_write on public.notifications_webhook_inbox;
create policy notifications_webhook_inbox_write on public.notifications_webhook_inbox for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

drop policy if exists notifications_event_inbox_select on public.notifications_event_inbox;
create policy notifications_event_inbox_select on public.notifications_event_inbox for select to authenticated using (public.can_read_notifications(tenant_id));
drop policy if exists notifications_event_inbox_write on public.notifications_event_inbox;
create policy notifications_event_inbox_write on public.notifications_event_inbox for all to authenticated using (public.can_manage_notifications(tenant_id)) with check (public.can_manage_notifications(tenant_id));

commit;
