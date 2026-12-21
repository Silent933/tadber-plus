-- Tadber (tadber) - P6 HR schema + RLS + RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P6 full (employees, contracts, shifts, schedules, attendance, leaves,
--         advances, documents, devices, payroll runs/items, event inbox).
-- Isolation model:
--   - Logical isolation inside the same Supabase/Postgres project (same as P1-P5).
--   - HR tables use the hr_ prefix and always carry tenant_id.
--   - No foreign keys from HR to accounting/POS tables. Cross-module links
--     (user_id, branch_id, event_id) are UUID references only.
--   - Payroll posting records an event; it never writes accounting journals.
--   - Attendance proofs are adapters: method = manual|qr|pin|biometric|device.
--   - Additive only; no destructive changes to existing tables.
-- -----------------------------------------------------------------------------

begin;

-- -----------------------------------------------------------------------------
-- Role helpers (same pattern as P5 CRM helpers)
-- -----------------------------------------------------------------------------
create or replace function public.can_read_hr(p_tenant_id uuid)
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
      and lower(r.name) in ('owner', 'admin', 'manager', 'accountant', 'hr manager', 'hr_manager', 'viewer')
  );
$$;

create or replace function public.can_manage_hr(p_tenant_id uuid)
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
      and lower(r.name) in ('owner', 'admin', 'manager', 'hr manager', 'hr_manager')
  );
$$;

create or replace function public.can_approve_hr(p_tenant_id uuid)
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
      and lower(r.name) in ('owner', 'admin', 'manager', 'hr manager', 'hr_manager')
  );
$$;

create or replace function public.can_manage_payroll(p_tenant_id uuid)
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
      and lower(r.name) in ('owner', 'admin', 'hr manager', 'hr_manager')
  );
$$;

-- -----------------------------------------------------------------------------
-- Employees and contracts
-- -----------------------------------------------------------------------------
create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  branch_id uuid,
  employee_code text not null,
  full_name text not null,
  phone text,
  email text,
  job_title text,
  hire_date date not null default current_date,
  status text not null default 'active', -- active|inactive|terminated
  base_salary numeric(14,2) not null default 0,
  currency_code char(3) not null default 'USD',
  notes text,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_employees_tenant_code_key unique (tenant_id, employee_code),
  constraint hr_employees_code_not_blank check (btrim(employee_code) <> ''),
  constraint hr_employees_name_not_blank check (btrim(full_name) <> ''),
  constraint hr_employees_status_check check (status in ('active', 'inactive', 'terminated')),
  constraint hr_employees_salary_non_negative check (base_salary >= 0)
);

create index if not exists idx_hr_employees_tenant_branch_status on public.hr_employees(tenant_id, branch_id, status);

create table if not exists public.hr_employment_contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  contract_type text not null default 'permanent', -- permanent|temporary|probation|contractor
  start_date date not null default current_date,
  end_date date,
  salary_amount numeric(14,2) not null default 0,
  allowances_json jsonb not null default '{}'::jsonb,
  deductions_json jsonb not null default '{}'::jsonb,
  status text not null default 'active', -- active|ended|cancelled
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_employment_contracts_type_check check (contract_type in ('permanent', 'temporary', 'probation', 'contractor')),
  constraint hr_employment_contracts_status_check check (status in ('active', 'ended', 'cancelled')),
  constraint hr_employment_contracts_dates_check check (end_date is null or end_date >= start_date)
);

create index if not exists idx_hr_contracts_tenant_employee on public.hr_employment_contracts(tenant_id, employee_id, start_date);

-- -----------------------------------------------------------------------------
-- Shifts and schedules
-- -----------------------------------------------------------------------------
create table if not exists public.hr_work_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  name text not null,
  start_time time not null,
  end_time time not null,
  break_minutes integer not null default 0,
  grace_minutes integer not null default 0,
  working_days_json jsonb not null default '[1,2,3,4,5,6]'::jsonb, -- ISO weekdays
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_work_shifts_tenant_name_key unique (tenant_id, name),
  constraint hr_work_shifts_name_not_blank check (btrim(name) <> ''),
  constraint hr_work_shifts_break_non_negative check (break_minutes >= 0),
  constraint hr_work_shifts_grace_non_negative check (grace_minutes >= 0)
);

create table if not exists public.hr_employee_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  shift_id uuid not null references public.hr_work_shifts(id) on delete restrict,
  effective_from date not null,
  effective_to date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint hr_employee_schedules_dates_check check (effective_to is null or effective_to >= effective_from)
);

create unique index if not exists uq_hr_schedules_employee_shift_from on public.hr_employee_schedules(tenant_id, employee_id, shift_id, effective_from);
create index if not exists idx_hr_schedules_tenant_employee on public.hr_employee_schedules(tenant_id, employee_id, effective_from);

-- -----------------------------------------------------------------------------
-- Attendance raw logs and daily summary
-- -----------------------------------------------------------------------------
create table if not exists public.hr_attendance_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  branch_id uuid,
  work_date date not null default current_date,
  clock_in_at timestamptz not null default now(),
  clock_out_at timestamptz,
  method text not null default 'manual', -- manual|qr|pin|biometric|device
  device_id text,
  source_ref text,
  status text not null default 'valid', -- valid|suspect|approved
  note text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_attendance_logs_method_check check (method in ('manual', 'qr', 'pin', 'biometric', 'device')),
  constraint hr_attendance_logs_status_check check (status in ('valid', 'suspect', 'approved')),
  constraint hr_attendance_logs_times_check check (clock_out_at is null or clock_out_at >= clock_in_at)
);

create unique index if not exists uq_hr_attendance_source on public.hr_attendance_logs(tenant_id, source_ref) where source_ref is not null;
create unique index if not exists uq_hr_attendance_open_day on public.hr_attendance_logs(tenant_id, employee_id, work_date) where clock_out_at is null;
create index if not exists idx_hr_attendance_tenant_employee_date on public.hr_attendance_logs(tenant_id, employee_id, work_date, clock_in_at);

create table if not exists public.hr_attendance_days (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  work_date date not null,
  scheduled_minutes integer not null default 0,
  worked_minutes integer not null default 0,
  late_minutes integer not null default 0,
  overtime_minutes integer not null default 0,
  status text not null default 'absent', -- present|absent|leave|partial
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_attendance_days_tenant_employee_date_key unique (tenant_id, employee_id, work_date),
  constraint hr_attendance_days_status_check check (status in ('present', 'absent', 'leave', 'partial'))
);

create index if not exists idx_hr_attendance_days_tenant_date on public.hr_attendance_days(tenant_id, work_date, status);

-- -----------------------------------------------------------------------------
-- Leave types and requests
-- -----------------------------------------------------------------------------
create table if not exists public.hr_leave_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  code text not null,
  is_paid boolean not null default true,
  annual_quota numeric(5,1) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_leave_types_tenant_code_key unique (tenant_id, code),
  constraint hr_leave_types_name_not_blank check (btrim(name) <> ''),
  constraint hr_leave_types_quota_non_negative check (annual_quota >= 0)
);

create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  leave_type_id uuid not null references public.hr_leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  days_count numeric(5,1) not null,
  reason text,
  status text not null default 'pending', -- pending|approved|rejected|cancelled
  approved_by uuid references public.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_leave_requests_status_check check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  constraint hr_leave_requests_days_positive check (days_count > 0),
  constraint hr_leave_requests_dates_check check (end_date >= start_date)
);

create index if not exists idx_hr_leave_requests_tenant_employee_status on public.hr_leave_requests(tenant_id, employee_id, status, start_date);

-- -----------------------------------------------------------------------------
-- Advances, documents and attendance devices
-- -----------------------------------------------------------------------------
create table if not exists public.hr_employee_advances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  amount numeric(14,2) not null,
  currency_code char(3) not null default 'USD',
  advance_date date not null default current_date,
  status text not null default 'active', -- active|settled|cancelled
  note text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_employee_advances_status_check check (status in ('active', 'settled', 'cancelled')),
  constraint hr_employee_advances_amount_positive check (amount > 0)
);

create index if not exists idx_hr_advances_tenant_employee on public.hr_employee_advances(tenant_id, employee_id, status, advance_date);

create table if not exists public.hr_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  doc_type text not null,
  file_name text,
  file_url text not null,
  expires_at date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint hr_documents_doc_type_not_blank check (btrim(doc_type) <> '')
);

create index if not exists idx_hr_documents_tenant_employee on public.hr_documents(tenant_id, employee_id, doc_type);

create table if not exists public.hr_attendance_devices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  name text not null,
  type text not null default 'qr', -- qr|pin|biometric|nfc
  provider text,
  config_ref text, -- reference to a secret, never the secret itself
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_attendance_devices_tenant_name_key unique (tenant_id, name),
  constraint hr_attendance_devices_type_check check (type in ('qr', 'pin', 'biometric', 'nfc')),
  constraint hr_attendance_devices_name_not_blank check (btrim(name) <> '')
);

-- -----------------------------------------------------------------------------
-- Payroll runs and items (event-only posting, no accounting writes)
-- -----------------------------------------------------------------------------
create table if not exists public.hr_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period_month date not null,
  branch_id uuid,
  status text not null default 'draft', -- draft|reviewed|approved|paid|void
  currency_code char(3) not null default 'USD',
  total_gross numeric(14,2) not null default 0,
  total_allowances numeric(14,2) not null default 0,
  total_overtime numeric(14,2) not null default 0,
  total_deductions numeric(14,2) not null default 0,
  total_advances numeric(14,2) not null default 0,
  total_net numeric(14,2) not null default 0,
  notes text,
  approved_by uuid references public.users(id) on delete set null,
  approved_at timestamptz,
  posted_at timestamptz,
  event_id uuid,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_payroll_runs_status_check check (status in ('draft', 'reviewed', 'approved', 'paid', 'void')),
  constraint hr_payroll_runs_month_check check (extract(day from period_month) = 1)
);

create unique index if not exists uq_hr_payroll_runs_scope
  on public.hr_payroll_runs(tenant_id, period_month, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.hr_payroll_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payroll_run_id uuid not null references public.hr_payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.hr_employees(id) on delete restrict,
  basic_salary numeric(14,2) not null default 0,
  allowances_total numeric(14,2) not null default 0,
  overtime_total numeric(14,2) not null default 0,
  deductions_total numeric(14,2) not null default 0,
  advances_total numeric(14,2) not null default 0,
  net_salary numeric(14,2) not null default 0,
  notes_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_payroll_items_run_employee_key unique (payroll_run_id, employee_id)
);

create index if not exists idx_hr_payroll_items_tenant_run on public.hr_payroll_items(tenant_id, payroll_run_id);

create table if not exists public.hr_event_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'pending', -- pending|processed|failed|duplicate
  error text,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_hr_event_inbox_tenant_event on public.hr_event_inbox(tenant_id, event_id);
create index if not exists idx_hr_event_inbox_tenant_created on public.hr_event_inbox(tenant_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Attendance day recomputation (single source of truth = raw logs)
-- -----------------------------------------------------------------------------
create or replace function public.hr_sync_attendance_day(p_tenant uuid, p_employee uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift public.hr_work_shifts%rowtype;
  v_has_shift boolean := false;
  v_is_working_day boolean := false;
  v_scheduled integer := 0;
  v_worked integer := 0;
  v_late integer := 0;
  v_overtime integer := 0;
  v_status text := 'absent';
  v_clock_in timestamptz;
  v_on_leave boolean := false;
begin
  select s.* into v_shift
    from public.hr_employee_schedules es
    join public.hr_work_shifts s on s.id = es.shift_id
   where es.tenant_id = p_tenant
     and es.employee_id = p_employee
     and p_date >= es.effective_from
     and (es.effective_to is null or p_date <= es.effective_to)
     and s.is_active
   order by es.effective_from desc
   limit 1;
  v_has_shift := found;

  if v_has_shift then
    select exists (
      select 1 from jsonb_array_elements_text(v_shift.working_days_json) d
      where d = extract(isodow from p_date)::text
    ) into v_is_working_day;
    if v_is_working_day then
      v_scheduled := greatest(0,
        ((extract(epoch from (v_shift.end_time - v_shift.start_time +
          case when v_shift.end_time < v_shift.start_time then interval '24 hours' else interval '0' end)) / 60)::integer
        - v_shift.break_minutes));
    end if;
  end if;

  select min(l.clock_in_at),
         coalesce(sum(extract(epoch from (l.clock_out_at - l.clock_in_at)) / 60)::integer, 0)
    into v_clock_in, v_worked
    from public.hr_attendance_logs l
   where l.tenant_id = p_tenant
     and l.employee_id = p_employee
     and l.work_date = p_date
     and l.clock_out_at is not null;

  if v_worked > 0 and v_scheduled > 0 then
    v_worked := greatest(0, v_worked - v_shift.break_minutes);
  end if;

  if v_has_shift and v_scheduled > 0 and v_clock_in is not null then
    v_late := greatest(0,
      (extract(epoch from (v_clock_in::time - (v_shift.start_time + (v_shift.grace_minutes || ' minutes')::interval))) / 60)::integer);
    v_overtime := greatest(0, v_worked - v_scheduled);
  end if;

  select exists (
    select 1 from public.hr_leave_requests lr
    join public.hr_leave_types lt on lt.id = lr.leave_type_id
   where lr.tenant_id = p_tenant
     and lr.employee_id = p_employee
     and lr.status = 'approved'
     and p_date between lr.start_date and lr.end_date
  ) into v_on_leave;

  if v_on_leave then
    v_status := 'leave';
  elsif v_worked > 0 and v_scheduled > 0 and v_worked >= v_scheduled * 0.8 and v_late <= coalesce(v_shift.grace_minutes, 0) then
    v_status := 'present';
  elsif v_worked > 0 then
    v_status := 'partial';
  else
    v_status := 'absent';
  end if;

  insert into public.hr_attendance_days
    (tenant_id, employee_id, work_date, scheduled_minutes, worked_minutes, late_minutes, overtime_minutes, status, created_at, updated_at)
  values
    (p_tenant, p_employee, p_date, v_scheduled, v_worked, v_late, v_overtime, v_status, now(), now())
  on conflict (tenant_id, employee_id, work_date) do update
    set scheduled_minutes = excluded.scheduled_minutes,
        worked_minutes = excluded.worked_minutes,
        late_minutes = excluded.late_minutes,
        overtime_minutes = excluded.overtime_minutes,
        status = excluded.status,
        updated_at = now();
end;
$$;

-- -----------------------------------------------------------------------------
-- RPCs
-- -----------------------------------------------------------------------------
create or replace function public.hr_ensure_default_leave_types(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
begin
  if v_tenant is null or not public.can_manage_hr(v_tenant) then
    raise exception 'not authorized for hr leave type setup';
  end if;
  insert into public.hr_leave_types (tenant_id, name, code, is_paid, annual_quota)
  values
    (v_tenant, 'إجازة سنوية', 'vacation', true, 30),
    (v_tenant, 'إجازة مرضية', 'sick', true, 10),
    (v_tenant, 'إجازة بدون أجر', 'unpaid', false, 0)
  on conflict (tenant_id, code) do nothing;
  return jsonb_build_object('status', 'ok', 'count', (select count(*) from public.hr_leave_types where tenant_id = v_tenant and is_active));
end;
$$;

create or replace function public.hr_attendance_check_in(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_employee uuid := (p->>'employee_id')::uuid;
  v_work_date date := coalesce((p->>'work_date')::date, current_date);
  v_method text := coalesce(nullif(p->>'method', ''), 'manual');
  v_source text := nullif(p->>'source_ref', '');
  v_actor uuid;
  v_employee_row public.hr_employees%rowtype;
  v_log public.hr_attendance_logs%rowtype;
begin
  if v_tenant is null or not public.can_manage_hr(v_tenant) then
    raise exception 'not authorized for hr attendance';
  end if;
  if v_employee is null then raise exception 'employee_id is required'; end if;
  if v_method not in ('manual', 'qr', 'pin', 'biometric', 'device') then raise exception 'invalid attendance method'; end if;
  select * into v_employee_row from public.hr_employees where id = v_employee and tenant_id = v_tenant;
  if not found then raise exception 'employee not found in tenant'; end if;
  if v_employee_row.status <> 'active' then raise exception 'employee is not active'; end if;

  if v_source is not null then
    select * into v_log from public.hr_attendance_logs where tenant_id = v_tenant and source_ref = v_source;
    if found then return jsonb_build_object('status', 'duplicate', 'log', to_jsonb(v_log)); end if;
  end if;
  select * into v_log
    from public.hr_attendance_logs
   where tenant_id = v_tenant and employee_id = v_employee and work_date = v_work_date and clock_out_at is null
   limit 1;
  if found then return jsonb_build_object('status', 'duplicate', 'log', to_jsonb(v_log)); end if;

  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.hr_attendance_logs
    (tenant_id, employee_id, branch_id, work_date, clock_in_at, method, device_id, source_ref, note, created_by)
  values
    (v_tenant, v_employee, (p->>'branch_id')::uuid, v_work_date,
     coalesce((p->>'occurred_at')::timestamptz, now()), v_method,
     nullif(p->>'device_id', ''), v_source, nullif(p->>'note', ''), v_actor)
  returning * into v_log;

  perform public.hr_sync_attendance_day(v_tenant, v_employee, v_work_date);
  return jsonb_build_object('status', 'ok', 'log', to_jsonb(v_log));
end;
$$;

create or replace function public.hr_attendance_check_out(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_log_id uuid := (p->>'log_id')::uuid;
  v_employee uuid := (p->>'employee_id')::uuid;
  v_work_date date := coalesce((p->>'work_date')::date, current_date);
  v_log public.hr_attendance_logs%rowtype;
begin
  if v_tenant is null or not public.can_manage_hr(v_tenant) then
    raise exception 'not authorized for hr attendance';
  end if;

  if v_log_id is not null then
    select * into v_log from public.hr_attendance_logs where id = v_log_id and tenant_id = v_tenant;
    if not found then raise exception 'attendance log not found in tenant'; end if;
    if v_log.clock_out_at is not null then return jsonb_build_object('status', 'duplicate', 'log', to_jsonb(v_log)); end if;
  else
    if v_employee is null then raise exception 'employee_id or log_id is required'; end if;
    select * into v_log
      from public.hr_attendance_logs
     where tenant_id = v_tenant and employee_id = v_employee and work_date = v_work_date and clock_out_at is null
     order by clock_in_at desc limit 1;
    if not found then
      select * into v_log
        from public.hr_attendance_logs
       where tenant_id = v_tenant and employee_id = v_employee and work_date = v_work_date and clock_out_at is not null
       order by clock_in_at desc limit 1;
      if found then return jsonb_build_object('status', 'duplicate', 'log', to_jsonb(v_log)); end if;
      raise exception 'no open attendance log for this date';
    end if;
  end if;

  update public.hr_attendance_logs
     set clock_out_at = coalesce((p->>'occurred_at')::timestamptz, now()),
         note = coalesce(nullif(p->>'note', ''), note),
         updated_at = now()
   where id = v_log.id and tenant_id = v_tenant
   returning * into v_log;

  perform public.hr_sync_attendance_day(v_tenant, v_log.employee_id, v_log.work_date);
  return jsonb_build_object('status', 'ok', 'log', to_jsonb(v_log));
end;
$$;

create or replace function public.hr_request_leave(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_employee uuid := (p->>'employee_id')::uuid;
  v_type uuid := (p->>'leave_type_id')::uuid;
  v_start date := (p->>'start_date')::date;
  v_end date := (p->>'end_date')::date;
  v_days numeric(5,1);
  v_actor uuid;
  v_ok integer;
  v_row public.hr_leave_requests%rowtype;
begin
  if v_tenant is null or not public.can_manage_hr(v_tenant) then
    raise exception 'not authorized for hr leave request';
  end if;
  if v_employee is null or v_type is null or v_start is null or v_end is null then
    raise exception 'employee, leave type and dates are required';
  end if;
  if v_end < v_start then raise exception 'end date must not be before start date'; end if;
  select 1 into v_ok from public.hr_employees where id = v_employee and tenant_id = v_tenant;
  if not found then raise exception 'employee not found in tenant'; end if;
  select 1 into v_ok from public.hr_leave_types where id = v_type and tenant_id = v_tenant and is_active;
  if not found then raise exception 'leave type not found in tenant'; end if;

  v_days := (v_end - v_start) + 1;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.hr_leave_requests
    (tenant_id, employee_id, leave_type_id, start_date, end_date, days_count, reason, created_by, updated_by)
  values
    (v_tenant, v_employee, v_type, v_start, v_end, v_days, nullif(p->>'reason', ''), v_actor, v_actor)
  returning * into v_row;

  return jsonb_build_object('status', 'ok', 'request', to_jsonb(v_row));
end;
$$;

create or replace function public.hr_approve_leave(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_request uuid := (p->>'request_id')::uuid;
  v_row public.hr_leave_requests%rowtype;
  v_type public.hr_leave_types%rowtype;
  v_used numeric(12,1);
  v_actor uuid;
  v_day date;
begin
  if v_tenant is null or not public.can_approve_hr(v_tenant) then
    raise exception 'not authorized for hr leave approval';
  end if;
  select * into v_row from public.hr_leave_requests where id = v_request and tenant_id = v_tenant;
  if not found then raise exception 'leave request not found in tenant'; end if;
  if v_row.status = 'approved' then return jsonb_build_object('status', 'duplicate', 'request', to_jsonb(v_row)); end if;
  if v_row.status <> 'pending' then raise exception 'leave request is not pending'; end if;
  select * into v_type from public.hr_leave_types where id = v_row.leave_type_id and tenant_id = v_tenant;
  if found and v_type.annual_quota > 0 then
    select coalesce(sum(days_count), 0) into v_used
      from public.hr_leave_requests
     where tenant_id = v_tenant and employee_id = v_row.employee_id and leave_type_id = v_row.leave_type_id
       and status = 'approved' and extract(year from start_date) = extract(year from v_row.start_date);
    if v_used + v_row.days_count > v_type.annual_quota then raise exception 'leave quota exceeded'; end if;
  end if;

  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;
  update public.hr_leave_requests
     set status = 'approved', approved_by = v_actor, approved_at = now(), updated_by = v_actor, updated_at = now()
   where id = v_request and tenant_id = v_tenant
   returning * into v_row;

  v_day := v_row.start_date;
  while v_day <= v_row.end_date loop
    perform public.hr_sync_attendance_day(v_tenant, v_row.employee_id, v_day);
    v_day := v_day + 1;
  end loop;

  return jsonb_build_object('status', 'ok', 'request', to_jsonb(v_row));
end;
$$;

create or replace function public.hr_reject_leave(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_request uuid := (p->>'request_id')::uuid;
  v_row public.hr_leave_requests%rowtype;
begin
  if v_tenant is null or not public.can_approve_hr(v_tenant) then
    raise exception 'not authorized for hr leave approval';
  end if;
  select * into v_row from public.hr_leave_requests where id = v_request and tenant_id = v_tenant;
  if not found then raise exception 'leave request not found in tenant'; end if;
  if v_row.status = 'rejected' then return jsonb_build_object('status', 'duplicate', 'request', to_jsonb(v_row)); end if;
  if v_row.status <> 'pending' then raise exception 'leave request is not pending'; end if;
  update public.hr_leave_requests
     set status = 'rejected', reason = coalesce(nullif(p->>'reason', ''), reason), updated_at = now()
   where id = v_request and tenant_id = v_tenant
   returning * into v_row;
  return jsonb_build_object('status', 'ok', 'request', to_jsonb(v_row));
end;
$$;

create or replace function public.hr_generate_payroll(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_month date := (p->>'period_month')::date;
  v_branch uuid := (p->>'branch_id')::uuid;
  v_currency text := coalesce(nullif(p->>'currency_code', ''), 'USD');
  v_actor uuid;
  v_run public.hr_payroll_runs%rowtype;
  v_employee record;
  v_advance numeric(14,2);
  v_overtime_minutes integer;
  v_basic numeric(14,2);
  v_overtime numeric(14,2);
  v_net numeric(14,2);
  v_total_gross numeric(14,2) := 0;
  v_total_advances numeric(14,2) := 0;
  v_total_net numeric(14,2) := 0;
  v_count integer := 0;
begin
  if v_tenant is null or not public.can_manage_payroll(v_tenant) then
    raise exception 'not authorized for hr payroll';
  end if;
  if v_month is null or extract(day from v_month) <> 1 then
    raise exception 'period_month must be the first day of a month';
  end if;

  select * into v_run
    from public.hr_payroll_runs
   where tenant_id = v_tenant and period_month = v_month
     and coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
       = coalesce(v_branch, '00000000-0000-0000-0000-000000000000'::uuid)
   limit 1;
  if found then return jsonb_build_object('status', 'duplicate', 'run', to_jsonb(v_run)); end if;

  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;

  insert into public.hr_payroll_runs
    (tenant_id, period_month, branch_id, status, currency_code, notes, created_by, updated_by)
  values
    (v_tenant, v_month, v_branch, 'draft', v_currency, nullif(p->>'notes', ''), v_actor, v_actor)
  returning * into v_run;

  for v_employee in
    select e.id, e.base_salary
      from public.hr_employees e
     where e.tenant_id = v_tenant and e.status = 'active'
       and (v_branch is null or e.branch_id = v_branch)
     order by e.employee_code
  loop
    v_basic := v_employee.base_salary;
    select coalesce(sum(amount), 0) into v_advance
      from public.hr_employee_advances
     where tenant_id = v_tenant and employee_id = v_employee.id and status = 'active'
       and advance_date < (v_month + interval '1 month')::date;
    select coalesce(sum(overtime_minutes), 0) into v_overtime_minutes
      from public.hr_attendance_days
     where tenant_id = v_tenant and employee_id = v_employee.id
       and work_date >= v_month and work_date < (v_month + interval '1 month')::date;
    v_overtime := round(v_basic * v_overtime_minutes / (21 * 8 * 60), 2);
    v_net := v_basic + v_overtime - v_advance;

    insert into public.hr_payroll_items
      (tenant_id, payroll_run_id, employee_id, basic_salary, overtime_total, advances_total, net_salary)
    values
      (v_tenant, v_run.id, v_employee.id, v_basic, v_overtime, v_advance, v_net);

    v_total_gross := v_total_gross + v_basic + v_overtime;
    v_total_advances := v_total_advances + v_advance;
    v_total_net := v_total_net + v_net;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then raise exception 'no active employees for payroll period'; end if;

  update public.hr_payroll_runs
     set total_gross = v_total_gross, total_advances = v_total_advances, total_net = v_total_net, updated_at = now()
   where id = v_run.id and tenant_id = v_tenant
   returning * into v_run;

  return jsonb_build_object('status', 'ok', 'run', to_jsonb(v_run), 'item_count', v_count);
end;
$$;

create or replace function public.hr_approve_payroll(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_run uuid := (p->>'run_id')::uuid;
  v_row public.hr_payroll_runs%rowtype;
  v_actor uuid;
begin
  if v_tenant is null or not public.can_manage_payroll(v_tenant) then
    raise exception 'not authorized for hr payroll';
  end if;
  select * into v_row from public.hr_payroll_runs where id = v_run and tenant_id = v_tenant;
  if not found then raise exception 'payroll run not found in tenant'; end if;
  if v_row.status in ('approved', 'paid') then return jsonb_build_object('status', 'duplicate', 'run', to_jsonb(v_row)); end if;
  if v_row.status not in ('draft', 'reviewed') then raise exception 'payroll run cannot be approved'; end if;
  select id into v_actor from public.users where auth_user_id = auth.uid() and tenant_id = v_tenant limit 1;
  update public.hr_payroll_runs
     set status = 'approved', approved_by = v_actor, approved_at = now(), updated_by = v_actor, updated_at = now()
   where id = v_run and tenant_id = v_tenant
   returning * into v_row;
  return jsonb_build_object('status', 'ok', 'run', to_jsonb(v_row));
end;
$$;

create or replace function public.hr_post_payroll(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := (p->>'tenant_id')::uuid;
  v_run uuid := (p->>'run_id')::uuid;
  v_event uuid := (p->>'event_id')::uuid;
  v_row public.hr_payroll_runs%rowtype;
begin
  if v_tenant is null or not public.can_manage_payroll(v_tenant) then
    raise exception 'not authorized for hr payroll';
  end if;
  select * into v_row from public.hr_payroll_runs where id = v_run and tenant_id = v_tenant;
  if not found then raise exception 'payroll run not found in tenant'; end if;
  if v_row.status = 'paid' then return jsonb_build_object('status', 'duplicate', 'event_id', v_row.event_id, 'run', to_jsonb(v_row)); end if;
  if v_row.status <> 'approved' then raise exception 'payroll run must be approved before posting'; end if;
  v_event := coalesce(v_event, gen_random_uuid());
  update public.hr_payroll_runs
     set status = 'paid', posted_at = now(), event_id = v_event, updated_at = now()
   where id = v_run and tenant_id = v_tenant
   returning * into v_row;

  insert into public.hr_event_inbox (tenant_id, event_id, event_type, payload_json, status)
  values (v_tenant, v_event, 'hr.payroll.posted',
          jsonb_build_object('payroll_run_id', v_run, 'period_month', v_row.period_month, 'total_net', v_row.total_net),
          'pending')
  on conflict (tenant_id, event_id) do nothing;

  return jsonb_build_object('status', 'ok', 'event_id', v_event, 'run', to_jsonb(v_row));
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.hr_employees enable row level security;
alter table public.hr_employment_contracts enable row level security;
alter table public.hr_work_shifts enable row level security;
alter table public.hr_employee_schedules enable row level security;
alter table public.hr_attendance_logs enable row level security;
alter table public.hr_attendance_days enable row level security;
alter table public.hr_leave_types enable row level security;
alter table public.hr_leave_requests enable row level security;
alter table public.hr_employee_advances enable row level security;
alter table public.hr_documents enable row level security;
alter table public.hr_attendance_devices enable row level security;
alter table public.hr_payroll_runs enable row level security;
alter table public.hr_payroll_items enable row level security;
alter table public.hr_event_inbox enable row level security;

drop policy if exists hr_employees_select on public.hr_employees;
create policy hr_employees_select on public.hr_employees for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_employees_write on public.hr_employees;
create policy hr_employees_write on public.hr_employees for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_employment_contracts_select on public.hr_employment_contracts;
create policy hr_employment_contracts_select on public.hr_employment_contracts for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_employment_contracts_write on public.hr_employment_contracts;
create policy hr_employment_contracts_write on public.hr_employment_contracts for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_work_shifts_select on public.hr_work_shifts;
create policy hr_work_shifts_select on public.hr_work_shifts for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_work_shifts_write on public.hr_work_shifts;
create policy hr_work_shifts_write on public.hr_work_shifts for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_employee_schedules_select on public.hr_employee_schedules;
create policy hr_employee_schedules_select on public.hr_employee_schedules for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_employee_schedules_write on public.hr_employee_schedules;
create policy hr_employee_schedules_write on public.hr_employee_schedules for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_attendance_logs_select on public.hr_attendance_logs;
create policy hr_attendance_logs_select on public.hr_attendance_logs for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_attendance_logs_write on public.hr_attendance_logs;
create policy hr_attendance_logs_write on public.hr_attendance_logs for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_attendance_days_select on public.hr_attendance_days;
create policy hr_attendance_days_select on public.hr_attendance_days for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_attendance_days_write on public.hr_attendance_days;
create policy hr_attendance_days_write on public.hr_attendance_days for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_leave_types_select on public.hr_leave_types;
create policy hr_leave_types_select on public.hr_leave_types for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_leave_types_write on public.hr_leave_types;
create policy hr_leave_types_write on public.hr_leave_types for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_leave_requests_select on public.hr_leave_requests;
create policy hr_leave_requests_select on public.hr_leave_requests for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_leave_requests_write on public.hr_leave_requests;
create policy hr_leave_requests_write on public.hr_leave_requests for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_employee_advances_select on public.hr_employee_advances;
create policy hr_employee_advances_select on public.hr_employee_advances for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_employee_advances_write on public.hr_employee_advances;
create policy hr_employee_advances_write on public.hr_employee_advances for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_documents_select on public.hr_documents;
create policy hr_documents_select on public.hr_documents for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_documents_write on public.hr_documents;
create policy hr_documents_write on public.hr_documents for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_attendance_devices_select on public.hr_attendance_devices;
create policy hr_attendance_devices_select on public.hr_attendance_devices for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_attendance_devices_write on public.hr_attendance_devices;
create policy hr_attendance_devices_write on public.hr_attendance_devices for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

drop policy if exists hr_payroll_runs_select on public.hr_payroll_runs;
create policy hr_payroll_runs_select on public.hr_payroll_runs for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_payroll_runs_write on public.hr_payroll_runs;
create policy hr_payroll_runs_write on public.hr_payroll_runs for all to authenticated using (public.can_manage_payroll(tenant_id)) with check (public.can_manage_payroll(tenant_id));

drop policy if exists hr_payroll_items_select on public.hr_payroll_items;
create policy hr_payroll_items_select on public.hr_payroll_items for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_payroll_items_write on public.hr_payroll_items;
create policy hr_payroll_items_write on public.hr_payroll_items for all to authenticated using (public.can_manage_payroll(tenant_id)) with check (public.can_manage_payroll(tenant_id));

drop policy if exists hr_event_inbox_select on public.hr_event_inbox;
create policy hr_event_inbox_select on public.hr_event_inbox for select to authenticated using (public.can_read_hr(tenant_id));
drop policy if exists hr_event_inbox_write on public.hr_event_inbox;
create policy hr_event_inbox_write on public.hr_event_inbox for all to authenticated using (public.can_manage_hr(tenant_id)) with check (public.can_manage_hr(tenant_id));

commit;
