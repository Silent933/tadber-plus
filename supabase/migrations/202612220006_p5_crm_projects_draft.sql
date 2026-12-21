-- Tadber (tadber) - P5 CRM & Projects schema + RLS + RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P5 full (contacts, leads/pipeline, tasks, activities, quotes, projects).
-- Isolation model:
--   - Logical isolation inside the same Supabase/Postgres project (same as P1-P4).
--   - CRM tables use the crm_ prefix and always carry tenant_id.
--   - No foreign keys from CRM to accounting/POS tables. Cross-module links are
--     stored as UUID references only; quote-to-invoice conversion is explicit
--     and idempotent through an RPC.
--   - Additive only; no destructive changes to existing tables.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.can_manage_crm(p_tenant_id uuid)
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
      and lower(r.name) in ('owner', 'admin', 'manager', 'sales', 'crm user', 'crm_user')
  );
$$;

-- -----------------------------------------------------------------------------
-- Pipeline
-- -----------------------------------------------------------------------------
create table if not exists public.crm_pipelines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_pipelines_name_not_blank check (btrim(name) <> '')
);

create unique index if not exists uq_crm_pipelines_tenant_name on public.crm_pipelines(tenant_id, lower(name));

create table if not exists public.crm_pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  pipeline_id uuid not null references public.crm_pipelines(id) on delete cascade,
  name text not null,
  order_no integer not null,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_pipeline_stages_name_not_blank check (btrim(name) <> ''),
  constraint crm_pipeline_stages_order_positive check (order_no > 0)
);

create unique index if not exists uq_crm_pipeline_stages_pipeline_order on public.crm_pipeline_stages(pipeline_id, order_no);
create unique index if not exists uq_crm_pipeline_stages_pipeline_name on public.crm_pipeline_stages(pipeline_id, lower(name));
create index if not exists idx_crm_pipeline_stages_tenant_pipeline on public.crm_pipeline_stages(tenant_id, pipeline_id, order_no);

-- -----------------------------------------------------------------------------
-- Contacts and leads
-- -----------------------------------------------------------------------------
create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  core_customer_id uuid,
  name text not null,
  phone text,
  email text,
  company_name text,
  type text not null default 'lead', -- lead|customer
  source text,
  status text not null default 'new', -- new|contacted|qualified|customer|lost
  owner_user_id uuid references public.users(id) on delete set null,
  branch_id uuid,
  notes text,
  converted_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_contacts_name_not_blank check (btrim(name) <> ''),
  constraint crm_contacts_type_check check (type in ('lead', 'customer')),
  constraint crm_contacts_status_check check (status in ('new', 'contacted', 'qualified', 'customer', 'lost'))
);

create unique index if not exists uq_crm_contacts_tenant_phone on public.crm_contacts(tenant_id, phone) where phone is not null;
create unique index if not exists uq_crm_contacts_tenant_customer on public.crm_contacts(tenant_id, core_customer_id) where core_customer_id is not null;
create index if not exists idx_crm_contacts_tenant_owner on public.crm_contacts(tenant_id, owner_user_id, status);

create table if not exists public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  contact_id uuid not null references public.crm_contacts(id) on delete cascade,
  pipeline_id uuid not null references public.crm_pipelines(id) on delete restrict,
  stage_id uuid not null references public.crm_pipeline_stages(id) on delete restrict,
  title text not null,
  expected_value numeric(14,2) not null default 0,
  currency_code char(3) not null default 'USD',
  status text not null default 'open', -- open|won|lost
  lost_reason text,
  next_follow_up_at timestamptz,
  owner_user_id uuid references public.users(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_leads_title_not_blank check (btrim(title) <> ''),
  constraint crm_leads_status_check check (status in ('open', 'won', 'lost')),
  constraint crm_leads_expected_value_non_negative check (expected_value >= 0)
);

create index if not exists idx_crm_leads_tenant_stage_status on public.crm_leads(tenant_id, stage_id, status);
create index if not exists idx_crm_leads_tenant_follow_up on public.crm_leads(tenant_id, next_follow_up_at);

-- -----------------------------------------------------------------------------
-- Activities, tasks and appointments (meeting activity)
-- -----------------------------------------------------------------------------
create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  contact_id uuid references public.crm_contacts(id) on delete cascade,
  lead_id uuid references public.crm_leads(id) on delete cascade,
  project_id uuid,
  type text not null default 'note', -- call|whatsapp|email|sms|meeting|note
  subject text not null,
  body text,
  due_at timestamptz,
  done_at timestamptz,
  owner_user_id uuid references public.users(id) on delete set null,
  outcome text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_activities_subject_not_blank check (btrim(subject) <> ''),
  constraint crm_activities_type_check check (type in ('call', 'whatsapp', 'email', 'sms', 'meeting', 'note'))
);

create index if not exists idx_crm_activities_tenant_owner_due on public.crm_activities(tenant_id, owner_user_id, due_at);
create index if not exists idx_crm_activities_tenant_contact on public.crm_activities(tenant_id, contact_id, created_at desc);

create table if not exists public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid,
  lead_id uuid references public.crm_leads(id) on delete cascade,
  contact_id uuid references public.crm_contacts(id) on delete cascade,
  title text not null,
  description text,
  assignee_user_id uuid references public.users(id) on delete set null,
  due_at timestamptz,
  priority text not null default 'medium', -- low|medium|high
  status text not null default 'todo', -- todo|doing|done|cancelled
  completed_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_tasks_title_not_blank check (btrim(title) <> ''),
  constraint crm_tasks_priority_check check (priority in ('low', 'medium', 'high')),
  constraint crm_tasks_status_check check (status in ('todo', 'doing', 'done', 'cancelled'))
);

create index if not exists idx_crm_tasks_tenant_assignee_status on public.crm_tasks(tenant_id, assignee_user_id, status, due_at);

-- -----------------------------------------------------------------------------
-- Quotes
-- -----------------------------------------------------------------------------
create table if not exists public.crm_quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_no text not null,
  contact_id uuid references public.crm_contacts(id) on delete set null,
  lead_id uuid references public.crm_leads(id) on delete set null,
  currency_code char(3) not null default 'USD',
  exchange_rate numeric(18,8) not null default 1,
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  status text not null default 'draft', -- draft|sent|accepted|rejected|expired|converted
  valid_until date,
  invoice_id uuid,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_quotes_no_not_blank check (btrim(quote_no) <> ''),
  constraint crm_quotes_status_check check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'converted')),
  constraint crm_quotes_totals_non_negative check (subtotal >= 0 and discount_total >= 0 and tax_total >= 0 and total >= 0)
);

create unique index if not exists uq_crm_quotes_tenant_no on public.crm_quotes(tenant_id, lower(quote_no));
create index if not exists idx_crm_quotes_tenant_contact on public.crm_quotes(tenant_id, contact_id, created_at desc);

create table if not exists public.crm_quote_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.crm_quotes(id) on delete cascade,
  variant_id uuid,
  name_snapshot text not null,
  qty numeric(18,6) not null,
  unit_price numeric(14,4) not null default 0,
  discount numeric(14,2) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  constraint crm_quote_lines_name_not_blank check (btrim(name_snapshot) <> ''),
  constraint crm_quote_lines_qty_positive check (qty > 0),
  constraint crm_quote_lines_amounts_non_negative check (unit_price >= 0 and discount >= 0 and tax_amount >= 0 and line_total >= 0)
);

create index if not exists idx_crm_quote_lines_tenant_quote on public.crm_quote_lines(tenant_id, quote_id);

-- -----------------------------------------------------------------------------
-- Projects
-- -----------------------------------------------------------------------------
create table if not exists public.crm_projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid references public.crm_contacts(id) on delete set null,
  name text not null,
  code text not null,
  status text not null default 'planned', -- planned|active|on_hold|completed|cancelled
  start_date date,
  due_date date,
  budget numeric(14,2) not null default 0,
  manager_user_id uuid references public.users(id) on delete set null,
  branch_id uuid,
  notes text,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_projects_name_not_blank check (btrim(name) <> ''),
  constraint crm_projects_code_not_blank check (btrim(code) <> ''),
  constraint crm_projects_status_check check (status in ('planned', 'active', 'on_hold', 'completed', 'cancelled')),
  constraint crm_projects_budget_non_negative check (budget >= 0)
);

create unique index if not exists uq_crm_projects_tenant_code on public.crm_projects(tenant_id, lower(code));
create index if not exists idx_crm_projects_tenant_status on public.crm_projects(tenant_id, status, due_date);

create table if not exists public.crm_project_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.crm_projects(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text,
  created_at timestamptz not null default now(),
  constraint crm_project_members_role_not_blank check (role is null or btrim(role) <> '')
);

create unique index if not exists uq_crm_project_members_project_user on public.crm_project_members(project_id, user_id);

create table if not exists public.crm_project_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.crm_projects(id) on delete cascade,
  note text not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint crm_project_notes_note_not_blank check (btrim(note) <> '')
);

create index if not exists idx_crm_project_notes_tenant_project on public.crm_project_notes(tenant_id, project_id, created_at desc);

create table if not exists public.crm_attachments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  file_url text not null,
  file_name text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint crm_attachments_entity_not_blank check (btrim(entity_type) <> ''),
  constraint crm_attachments_url_not_blank check (btrim(file_url) <> '')
);

create index if not exists idx_crm_attachments_tenant_entity on public.crm_attachments(tenant_id, entity_type, entity_id);

create table if not exists public.crm_event_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'received',
  error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint crm_event_inbox_event_type_not_blank check (btrim(event_type) <> '')
);

create unique index if not exists uq_crm_event_inbox_tenant_event on public.crm_event_inbox(tenant_id, event_id);

-- -----------------------------------------------------------------------------
-- Updated-at triggers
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

drop trigger if exists trg_crm_pipelines_set_updated_at on public.crm_pipelines;
create trigger trg_crm_pipelines_set_updated_at before update on public.crm_pipelines for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_pipeline_stages_set_updated_at on public.crm_pipeline_stages;
create trigger trg_crm_pipeline_stages_set_updated_at before update on public.crm_pipeline_stages for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_contacts_set_updated_at on public.crm_contacts;
create trigger trg_crm_contacts_set_updated_at before update on public.crm_contacts for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_leads_set_updated_at on public.crm_leads;
create trigger trg_crm_leads_set_updated_at before update on public.crm_leads for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_activities_set_updated_at on public.crm_activities;
create trigger trg_crm_activities_set_updated_at before update on public.crm_activities for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_tasks_set_updated_at on public.crm_tasks;
create trigger trg_crm_tasks_set_updated_at before update on public.crm_tasks for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_quotes_set_updated_at on public.crm_quotes;
create trigger trg_crm_quotes_set_updated_at before update on public.crm_quotes for each row execute function public.set_updated_at();
drop trigger if exists trg_crm_projects_set_updated_at on public.crm_projects;
create trigger trg_crm_projects_set_updated_at before update on public.crm_projects for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- RPCs
-- -----------------------------------------------------------------------------
create or replace function public.crm_ensure_default_pipeline(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_actor uuid;
  v_pipeline uuid;
  v_stage record;
begin
  if v_tenant is null or not public.can_manage_crm(v_tenant) then
    raise exception 'not authorized for crm pipeline';
  end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.crm_pipelines (tenant_id, name, is_default, created_by, updated_by)
  values (v_tenant, 'خط المبيعات الافتراضي', true, v_actor, v_actor)
  on conflict (tenant_id, lower(name))
  do update set is_default = true, updated_by = excluded.updated_by, updated_at = now()
  returning id into v_pipeline;

  for v_stage in
    select * from (values
      (1, 'جديد', false),
      (2, 'تم التواصل', false),
      (3, 'عرض سعر', false),
      (4, 'تفاوض', false),
      (5, 'تم الفوز', true),
      (6, 'تم الخسارة', true)
    ) as s(order_no, name, is_closed)
  loop
    insert into public.crm_pipeline_stages (tenant_id, pipeline_id, name, order_no, is_closed)
    values (v_tenant, v_pipeline, v_stage.name, v_stage.order_no, v_stage.is_closed)
    on conflict (pipeline_id, order_no)
    do update set name = excluded.name, is_closed = excluded.is_closed, updated_at = now();
  end loop;

  return v_pipeline;
end;
$$;

create or replace function public.crm_move_lead_stage(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_lead_id uuid := (p->>'lead_id')::uuid;
  v_stage_id uuid := (p->>'stage_id')::uuid;
  v_status text := coalesce(nullif(p->>'status', ''), 'open');
  v_actor uuid;
  v_lead public.crm_leads%rowtype;
  v_stage public.crm_pipeline_stages%rowtype;
  v_duplicate boolean := false;
begin
  if v_tenant is null or not public.can_manage_crm(v_tenant) then
    raise exception 'not authorized for crm lead update';
  end if;
  if v_status not in ('open', 'won', 'lost') then
    raise exception 'invalid lead status';
  end if;
  select * into v_lead from public.crm_leads where id = v_lead_id and tenant_id = v_tenant;
  if not found then raise exception 'lead not found in tenant'; end if;
  select * into v_stage from public.crm_pipeline_stages where id = v_stage_id and tenant_id = v_tenant;
  if not found then raise exception 'stage not found in tenant'; end if;
  if v_stage.pipeline_id <> v_lead.pipeline_id then
    raise exception 'stage does not belong to lead pipeline';
  end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  v_duplicate := v_lead.stage_id = v_stage_id and v_lead.status = v_status;

  update public.crm_leads
     set stage_id = v_stage_id,
         status = v_status,
         lost_reason = case when v_status = 'lost' then coalesce(nullif(p->>'lost_reason', ''), v_lead.lost_reason) else null end,
         next_follow_up_at = nullif(p->>'next_follow_up_at', '')::timestamptz,
         updated_by = v_actor,
         updated_at = now()
   where id = v_lead_id and tenant_id = v_tenant
   returning * into v_lead;

  if not v_duplicate then
    insert into public.crm_activities (tenant_id, lead_id, contact_id, type, subject, body, owner_user_id, created_by)
    values (v_tenant, v_lead_id, v_lead.contact_id, 'note', 'تغيير مرحلة', coalesce(nullif(p->>'note', ''), v_stage.name), v_actor, v_actor);
  end if;

  return jsonb_build_object(
    'status', case when v_duplicate then 'duplicate' else 'ok' end,
    'lead', to_jsonb(v_lead)
  );
end;
$$;

create or replace function public.crm_complete_task(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_task_id uuid := (p->>'task_id')::uuid;
  v_actor uuid;
  v_task public.crm_tasks%rowtype;
begin
  if v_tenant is null or not public.can_manage_crm(v_tenant) then
    raise exception 'not authorized for crm task update';
  end if;
  select * into v_task from public.crm_tasks where id = v_task_id and tenant_id = v_tenant;
  if not found then raise exception 'task not found in tenant'; end if;
  if v_task.status = 'done' then
    return jsonb_build_object('status', 'duplicate', 'task', to_jsonb(v_task));
  end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  update public.crm_tasks
     set status = 'done', completed_at = now(), updated_by = v_actor, updated_at = now()
   where id = v_task_id and tenant_id = v_tenant
   returning * into v_task;

  insert into public.crm_activities (tenant_id, contact_id, lead_id, project_id, type, subject, body, owner_user_id, created_by)
  values (v_tenant, v_task.contact_id, v_task.lead_id, v_task.project_id, 'note', 'إكمال مهمة', v_task.title, v_actor, v_actor);

  return jsonb_build_object('status', 'ok', 'task', to_jsonb(v_task));
end;
$$;

create or replace function public.crm_accept_quote(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_quote_id uuid := (p->>'quote_id')::uuid;
  v_actor uuid;
  v_quote public.crm_quotes%rowtype;
begin
  if v_tenant is null or not public.can_manage_crm(v_tenant) then
    raise exception 'not authorized for crm quote update';
  end if;
  select * into v_quote from public.crm_quotes where id = v_quote_id and tenant_id = v_tenant;
  if not found then raise exception 'quote not found in tenant'; end if;
  if v_quote.status = 'accepted' then
    return jsonb_build_object('status', 'duplicate', 'quote', to_jsonb(v_quote));
  end if;
  if v_quote.status = 'converted' then
    raise exception 'quote already converted to invoice';
  end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  update public.crm_quotes
     set status = 'accepted', updated_by = v_actor, updated_at = now()
   where id = v_quote_id and tenant_id = v_tenant
   returning * into v_quote;

  insert into public.crm_activities (tenant_id, contact_id, lead_id, type, subject, body, owner_user_id, created_by)
  values (v_tenant, v_quote.contact_id, v_quote.lead_id, 'note', 'قبول عرض سعر', v_quote.quote_no, v_actor, v_actor);

  return jsonb_build_object('status', 'ok', 'quote', to_jsonb(v_quote));
end;
$$;

create or replace function public.crm_convert_quote_to_invoice(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_quote_id uuid := (p->>'quote_id')::uuid;
  v_branch_id uuid := (p->>'branch_id')::uuid;
  v_warehouse_id uuid := (p->>'warehouse_id')::uuid;
  v_actor uuid;
  v_quote public.crm_quotes%rowtype;
  v_invoice uuid;
  v_customer_id uuid;
  v_idem text;
  v_missing_lines integer := 0;
  v_ok integer := 0;
begin
  if v_tenant is null or not public.can_manage_crm(v_tenant) then
    raise exception 'not authorized for crm quote conversion';
  end if;
  if v_branch_id is null or v_warehouse_id is null then
    raise exception 'branch_id and warehouse_id are required';
  end if;
  select * into v_quote from public.crm_quotes where id = v_quote_id and tenant_id = v_tenant;
  if not found then raise exception 'quote not found in tenant'; end if;

  select 1 into v_ok from public.branches where id = v_branch_id and tenant_id = v_tenant;
  if not found then raise exception 'branch not found in tenant'; end if;
  select 1 into v_ok from public.warehouses where id = v_warehouse_id and tenant_id = v_tenant;
  if not found then raise exception 'warehouse not found in tenant'; end if;

  select count(*) into v_missing_lines
    from public.crm_quote_lines
   where quote_id = v_quote_id and tenant_id = v_tenant and variant_id is null;
  if v_missing_lines > 0 then
    raise exception 'every quote line must have a linked variant before conversion';
  end if;

  v_idem := 'crm-quote-' || v_quote_id::text;
  select id into v_invoice from public.sales_invoices where tenant_id = v_tenant and idempotency_key = v_idem;

  if v_invoice is not null then
    update public.crm_quotes set status = 'converted', invoice_id = v_invoice, updated_at = now()
      where id = v_quote_id and tenant_id = v_tenant;
    return jsonb_build_object('status', 'duplicate', 'invoice_id', v_invoice);
  end if;

  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;
  select core_customer_id into v_customer_id from public.crm_contacts where id = v_quote.contact_id and tenant_id = v_tenant;

  insert into public.sales_invoices (
    tenant_id, branch_id, warehouse_id, customer_id, status, currency_code, exchange_rate,
    subtotal, discount_total, tax_total, total, paid_total, balance_due, note,
    idempotency_key, source, posted_at, created_by
  ) values (
    v_tenant, v_branch_id, v_warehouse_id, v_customer_id, 'draft', v_quote.currency_code, v_quote.exchange_rate,
    v_quote.subtotal, v_quote.discount_total, v_quote.tax_total, v_quote.total, 0, v_quote.total,
    'CRM quote ' || v_quote.quote_no, v_idem, 'crm', now(), v_actor
  ) returning id into v_invoice;

  insert into public.sales_invoice_lines (
    tenant_id, invoice_id, line_no, variant_id, qty, unit_price, discount_amount, tax_amount, line_total, metadata
  )
  select
    ql.tenant_id,
    v_invoice,
    (row_number() over (order by ql.created_at, ql.id))::integer,
    ql.variant_id,
    ql.qty,
    ql.unit_price,
    ql.discount,
    ql.tax_amount,
    ql.line_total,
    jsonb_build_object('quote_line_id', ql.id, 'name_snapshot', ql.name_snapshot)
  from public.crm_quote_lines ql
  where ql.quote_id = v_quote_id and ql.tenant_id = v_tenant;

  update public.crm_quotes
     set status = 'converted', invoice_id = v_invoice, updated_by = v_actor, updated_at = now()
   where id = v_quote_id and tenant_id = v_tenant;

  return jsonb_build_object('status', 'ok', 'invoice_id', v_invoice);
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.crm_pipelines enable row level security;
alter table public.crm_pipeline_stages enable row level security;
alter table public.crm_contacts enable row level security;
alter table public.crm_leads enable row level security;
alter table public.crm_activities enable row level security;
alter table public.crm_tasks enable row level security;
alter table public.crm_quotes enable row level security;
alter table public.crm_quote_lines enable row level security;
alter table public.crm_projects enable row level security;
alter table public.crm_project_members enable row level security;
alter table public.crm_project_notes enable row level security;
alter table public.crm_attachments enable row level security;
alter table public.crm_event_inbox enable row level security;

drop policy if exists crm_pipelines_select_member on public.crm_pipelines;
create policy crm_pipelines_select_member on public.crm_pipelines for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_pipelines_write_manager on public.crm_pipelines;
create policy crm_pipelines_write_manager on public.crm_pipelines for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_pipeline_stages_select_member on public.crm_pipeline_stages;
create policy crm_pipeline_stages_select_member on public.crm_pipeline_stages for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_pipeline_stages_write_manager on public.crm_pipeline_stages;
create policy crm_pipeline_stages_write_manager on public.crm_pipeline_stages for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_contacts_select_member on public.crm_contacts;
create policy crm_contacts_select_member on public.crm_contacts for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_contacts_write_manager on public.crm_contacts;
create policy crm_contacts_write_manager on public.crm_contacts for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_leads_select_member on public.crm_leads;
create policy crm_leads_select_member on public.crm_leads for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_leads_write_manager on public.crm_leads;
create policy crm_leads_write_manager on public.crm_leads for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_activities_select_member on public.crm_activities;
create policy crm_activities_select_member on public.crm_activities for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_activities_write_manager on public.crm_activities;
create policy crm_activities_write_manager on public.crm_activities for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_tasks_select_member on public.crm_tasks;
create policy crm_tasks_select_member on public.crm_tasks for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_tasks_write_manager on public.crm_tasks;
create policy crm_tasks_write_manager on public.crm_tasks for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_quotes_select_member on public.crm_quotes;
create policy crm_quotes_select_member on public.crm_quotes for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_quotes_write_manager on public.crm_quotes;
create policy crm_quotes_write_manager on public.crm_quotes for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_quote_lines_select_member on public.crm_quote_lines;
create policy crm_quote_lines_select_member on public.crm_quote_lines for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_quote_lines_write_manager on public.crm_quote_lines;
create policy crm_quote_lines_write_manager on public.crm_quote_lines for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_projects_select_member on public.crm_projects;
create policy crm_projects_select_member on public.crm_projects for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_projects_write_manager on public.crm_projects;
create policy crm_projects_write_manager on public.crm_projects for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_project_members_select_member on public.crm_project_members;
create policy crm_project_members_select_member on public.crm_project_members for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_project_members_write_manager on public.crm_project_members;
create policy crm_project_members_write_manager on public.crm_project_members for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_project_notes_select_member on public.crm_project_notes;
create policy crm_project_notes_select_member on public.crm_project_notes for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_project_notes_write_manager on public.crm_project_notes;
create policy crm_project_notes_write_manager on public.crm_project_notes for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_attachments_select_member on public.crm_attachments;
create policy crm_attachments_select_member on public.crm_attachments for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_attachments_write_manager on public.crm_attachments;
create policy crm_attachments_write_manager on public.crm_attachments for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

drop policy if exists crm_event_inbox_select_member on public.crm_event_inbox;
create policy crm_event_inbox_select_member on public.crm_event_inbox for select to authenticated using (public.is_tenant_member(tenant_id));
drop policy if exists crm_event_inbox_write_manager on public.crm_event_inbox;
create policy crm_event_inbox_write_manager on public.crm_event_inbox for all to authenticated using (public.can_manage_crm(tenant_id)) with check (public.can_manage_crm(tenant_id));

commit;
