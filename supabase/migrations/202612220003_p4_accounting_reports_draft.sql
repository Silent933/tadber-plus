-- Tadber (tadber) - P4 Accounting reports (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P4-B1 - read-only reports over posted journals.
-- Assumes: 202612220001 schema + 202612220002 RPCs applied.
-- All functions: SECURITY INVOKER, tenant-scoped, read roles only.
-- No data changes; no schema changes.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.accounting__assert_report_access(p_tenant uuid)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if p_tenant is null then raise exception 'tenant_id is required'; end if;
  if not public.is_tenant_member(p_tenant) then raise exception 'not authorized to read accounting reports'; end if;
  if not public.has_tenant_role(p_tenant, array['Owner','Admin','Manager','Accountant','Viewer']) then
    raise exception 'not authorized to read accounting reports';
  end if;
end;
$$;

-- Trial balance: opening / period debit / period credit / closing per account.
create or replace function public.accounting_trial_balance(p jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_from date := coalesce(nullif(p->>'date_from','')::date, date '1900-01-01');
  v_to date := coalesce(nullif(p->>'date_to','')::date, current_date);
  v_period uuid := nullif(p->>'period_id','')::uuid;
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_account uuid := nullif(p->>'account_id','')::uuid;
  v_result jsonb;
begin
  perform public.accounting__assert_report_access(v_tenant);
  if v_from > v_to then raise exception 'date_from must be <= date_to'; end if;

  with posted as (
    select l.account_id, l.debit, l.credit, e.entry_date
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
    where e.tenant_id = v_tenant
      and e.status = 'posted'
      and e.entry_date <= v_to
      and (v_period is null or e.period_id = v_period)
      and (v_branch is null or e.branch_id = v_branch)
      and (v_account is null or l.account_id = v_account)
  ), agg as (
    select a.id, a.code, a.name_ar, a.type, a.normal_balance,
      coalesce(sum(case when p.entry_date < v_from then p.debit - p.credit else 0 end), 0) as opening,
      coalesce(sum(case when p.entry_date >= v_from then p.debit else 0 end), 0) as period_debit,
      coalesce(sum(case when p.entry_date >= v_from then p.credit else 0 end), 0) as period_credit
    from public.accounts a
    left join posted p on p.account_id = a.id
    where a.tenant_id = v_tenant and a.is_active
    group by a.id, a.code, a.name_ar, a.type, a.normal_balance
  )
  select jsonb_build_object(
    'meta', jsonb_build_object(
      'date_from', v_from, 'date_to', v_to,
      'total_debit', (select coalesce(sum(period_debit),0) from agg),
      'total_credit', (select coalesce(sum(period_credit),0) from agg),
      'balanced', abs((select coalesce(sum(period_debit),0) from agg) - (select coalesce(sum(period_credit),0) from agg)) < 0.005
    ),
    'rows', coalesce(jsonb_agg(
      jsonb_build_object(
        'account_id', id, 'code', code, 'name_ar', name_ar, 'type', type,
        'normal_balance', normal_balance,
        'opening', opening,
        'period_debit', period_debit,
        'period_credit', period_credit,
        'closing', opening + period_debit - period_credit
      ) order by code
    ) filter (where opening <> 0 or period_debit > 0 or period_credit > 0), '[]'::jsonb)
  ) into v_result
  from agg;

  return v_result;
end;
$$;

-- General ledger: one account, running balance from the opening date.
create or replace function public.accounting_general_ledger(p jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_account uuid := nullif(p->>'account_id','')::uuid;
  v_from date := coalesce(nullif(p->>'date_from','')::date, date '1900-01-01');
  v_to date := coalesce(nullif(p->>'date_to','')::date, current_date);
  v_period uuid := nullif(p->>'period_id','')::uuid;
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_result jsonb;
begin
  perform public.accounting__assert_report_access(v_tenant);
  if v_account is null then raise exception 'account_id is required'; end if;
  if v_from > v_to then raise exception 'date_from must be <= date_to'; end if;
  if not exists (select 1 from public.accounts where id = v_account and tenant_id = v_tenant) then
    raise exception 'account not found in tenant';
  end if;

  with posted as (
    select e.entry_date, e.description, e.source_type, e.entry_no, l.debit, l.credit
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
    where e.tenant_id = v_tenant and e.status = 'posted'
      and e.entry_date <= v_to and l.account_id = v_account
      and (v_period is null or e.period_id = v_period)
      and (v_branch is null or e.branch_id = v_branch)
  ), opening as (
    select coalesce(sum(debit - credit),0) as amount from posted where entry_date < v_from
  ), movement as (
    select entry_date, description, source_type, entry_no, debit, credit,
      sum(debit - credit) over (order by entry_date, description) as signed_movement
    from posted where entry_date >= v_from
  )
  select jsonb_build_object(
    'meta', jsonb_build_object(
      'account_id', v_account,
      'code', (select code from public.accounts where id = v_account),
      'name_ar', (select name_ar from public.accounts where id = v_account),
      'date_from', v_from, 'date_to', v_to,
      'opening', (select amount from opening)
    ),
    'rows', coalesce(jsonb_agg(
      jsonb_build_object(
        'entry_date', entry_date, 'description', description, 'source_type', source_type,
        'entry_no', entry_no, 'debit', debit, 'credit', credit,
        'balance', (select amount from opening) + signed_movement
      ) order by entry_date
    ), '[]'::jsonb)
  ) into v_result
  from movement;

  return v_result;
end;
$$;

-- Income statement: revenue and expense accounts for the selected period.
create or replace function public.accounting_income_statement(p jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_from date := coalesce(nullif(p->>'date_from','')::date, date '1900-01-01');
  v_to date := coalesce(nullif(p->>'date_to','')::date, current_date);
  v_period uuid := nullif(p->>'period_id','')::uuid;
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_result jsonb;
begin
  perform public.accounting__assert_report_access(v_tenant);
  if v_from > v_to then raise exception 'date_from must be <= date_to'; end if;

  with posted_lines as (
    select l.account_id, l.debit, l.credit
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
    where e.tenant_id = v_tenant and e.status = 'posted'
      and e.entry_date between v_from and v_to
      and (v_period is null or e.period_id = v_period)
      and (v_branch is null or e.branch_id = v_branch)
  ), agg as (
    select a.id, a.code, a.name_ar, a.type,
      coalesce(sum(p.credit),0) as credit,
      coalesce(sum(p.debit),0) as debit
    from public.accounts a
    left join posted_lines p on p.account_id = a.id
    where a.tenant_id = v_tenant and a.is_active and a.type in ('revenue','expense')
    group by a.id, a.code, a.name_ar, a.type
  )
  select jsonb_build_object(
    'meta', jsonb_build_object(
      'date_from', v_from, 'date_to', v_to,
      'total_revenue', coalesce((select sum(case when type='revenue' then credit - debit else 0 end) from agg),0),
      'total_expense', coalesce((select sum(case when type='expense' then debit - credit else 0 end) from agg),0),
      'net_income', coalesce((select sum(case when type='revenue' then credit - debit else -(debit - credit) end) from agg),0)
    ),
    'rows', coalesce(jsonb_agg(
      jsonb_build_object(
        'account_id', id, 'code', code, 'name_ar', name_ar, 'type', type,
        'amount', case when type = 'revenue' then credit - debit else debit - credit end
      ) order by type, code
    ) filter (where credit <> 0 or debit <> 0), '[]'::jsonb)
  ) into v_result
  from agg;

  return v_result;
end;
$$;

commit;
