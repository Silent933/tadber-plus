-- Tadber (tadber) - P4 Accounting RPCs (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P4-A2 (journals/vouchers/period close) - additive only.
-- Assumes: 202612220001_p4_accounting_schema_draft.sql applied.
-- Design:
--   - SECURITY INVOKER (RLS-aware). Tenant/role checks inside functions.
--   - No UPDATE/DELETE of posted journals; reversals only.
--   - Balanced journal required for posting.
--   - Period must be open for posting/creating posted entries.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.accounting__current_user_id(p_tenant uuid)
returns uuid
language sql stable security invoker set search_path = public
as $$
  select id from public.users where tenant_id = p_tenant and auth_user_id = auth.uid() limit 1;
$$;

create or replace function public.accounting__assert_period_open(p_tenant uuid, p_period_id uuid, p_entry_date date)
returns uuid
language plpgsql security invoker set search_path = public
as $$
declare
  v_period public.fiscal_periods%rowtype;
begin
  if p_period_id is not null then
    select * into v_period from public.fiscal_periods where id = p_period_id and tenant_id = p_tenant;
    if not found then raise exception 'fiscal period not found in tenant'; end if;
    if v_period.status <> 'open' then raise exception 'fiscal period is not open'; end if;
    if p_entry_date < v_period.start_date or p_entry_date > v_period.end_date then
      raise exception 'entry date is outside selected fiscal period';
    end if;
    return v_period.id;
  end if;

  select * into v_period
  from public.fiscal_periods
  where tenant_id = p_tenant and status = 'open' and p_entry_date between start_date and end_date
  order by start_date desc
  limit 1;
  if found then return v_period.id; end if;
  return null; -- allowed when no period configured yet (MVP); posting checks can tighten later
end;
$$;

-- Create manual journal (draft)
create or replace function public.accounting_create_journal(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_period uuid := nullif(p->>'period_id','')::uuid;
  v_entry_date date := coalesce(nullif(p->>'entry_date','')::date, current_date);
  v_description text := nullif(p->>'description','');
  v_currency char(3) := coalesce(nullif(p->>'currency_code','')::char(3), 'USD');
  v_rate numeric(18,6) := coalesce(nullif(p->>'exchange_rate','')::numeric, 1);
  v_source_type text := coalesce(nullif(p->>'source_type',''), 'manual');
  v_source_id uuid := nullif(p->>'source_id','')::uuid;
  v_lines jsonb := coalesce(p->'lines','[]'::jsonb);
  v_line jsonb;
  v_entry_id uuid;
  v_total_debit numeric(14,2) := 0;
  v_total_credit numeric(14,2) := 0;
  v_debit numeric(14,2);
  v_credit numeric(14,2);
  v_account uuid;
  v_line_no int := 0;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to create journal';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) < 2 then
    raise exception 'at least 2 journal lines are required';
  end if;
  if v_rate <= 0 then raise exception 'exchange_rate must be > 0'; end if;
  v_period := public.accounting__assert_period_open(v_tenant, v_period, v_entry_date);

  insert into public.journal_entries (
    tenant_id, branch_id, period_id, entry_date, source_type, source_id, description,
    currency_code, exchange_rate, status, created_by, updated_by
  ) values (
    v_tenant, v_branch, v_period, v_entry_date, v_source_type, v_source_id, v_description,
    v_currency, v_rate, 'draft', v_user, v_user
  ) returning id into v_entry_id;

  for v_line in select value from jsonb_array_elements(v_lines)
  loop
    v_line_no := v_line_no + 1;
    v_account := nullif(v_line->>'account_id','')::uuid;
    v_debit := coalesce(nullif(v_line->>'debit','')::numeric, 0);
    v_credit := coalesce(nullif(v_line->>'credit','')::numeric, 0);
    if v_account is null then raise exception 'line %: account_id is required', v_line_no; end if;
    if v_debit < 0 or v_credit < 0 then raise exception 'line %: debit/credit must be >= 0', v_line_no; end if;
    if v_debit > 0 and v_credit > 0 then raise exception 'line %: cannot have both debit and credit', v_line_no; end if;
    if v_debit = 0 and v_credit = 0 then raise exception 'line %: debit or credit required', v_line_no; end if;
    if not exists (select 1 from public.accounts a where a.id = v_account and a.tenant_id = v_tenant and a.is_active) then
      raise exception 'line %: account not found/active in tenant', v_line_no;
    end if;

    insert into public.journal_lines (
      tenant_id, entry_id, account_id, line_no, party_type, party_id, cost_center_id,
      debit, credit, currency_amount, note
    ) values (
      v_tenant, v_entry_id, v_account, coalesce(nullif(v_line->>'line_no','')::int, v_line_no),
      nullif(v_line->>'party_type',''), nullif(v_line->>'party_id','')::uuid, nullif(v_line->>'cost_center_id','')::uuid,
      v_debit, v_credit, nullif(v_line->>'currency_amount','')::numeric, nullif(v_line->>'note','')
    );
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  end loop;

  if round(v_total_debit,2) <> round(v_total_credit,2) then
    raise exception 'journal is not balanced (debit %, credit %)', v_total_debit, v_total_credit;
  end if;

  return jsonb_build_object('status','ok','journal_entry_id',v_entry_id,'debit',v_total_debit,'credit',v_total_credit);
end $$;

-- Post draft journal
create or replace function public.accounting_post_journal(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_entry_id uuid := nullif(p->>'journal_entry_id','')::uuid;
  v_entry public.journal_entries%rowtype;
  v_total_debit numeric(14,2);
  v_total_credit numeric(14,2);
begin
  if v_tenant is null or v_entry_id is null then raise exception 'tenant_id and journal_entry_id are required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to post journal';
  end if;

  select * into v_entry from public.journal_entries where id = v_entry_id and tenant_id = v_tenant for update;
  if not found then raise exception 'journal entry not found'; end if;
  if v_entry.status = 'posted' then
    return jsonb_build_object('status','duplicate','journal_entry_id',v_entry.id,'posted_at',v_entry.posted_at);
  end if;
  if v_entry.status <> 'draft' then raise exception 'only draft journal can be posted'; end if;

  perform public.accounting__assert_period_open(v_tenant, v_entry.period_id, v_entry.entry_date);

  select coalesce(sum(debit),0), coalesce(sum(credit),0) into v_total_debit, v_total_credit
  from public.journal_lines where tenant_id = v_tenant and entry_id = v_entry.id;
  if v_total_debit <= 0 or v_total_credit <= 0 or round(v_total_debit,2) <> round(v_total_credit,2) then
    raise exception 'journal is not balanced';
  end if;

  update public.journal_entries
  set status='posted', posted_at=now(), posted_by=v_user, updated_at=now(), updated_by=v_user
  where id = v_entry.id and tenant_id = v_tenant and status='draft';

  return jsonb_build_object('status','ok','journal_entry_id',v_entry.id,'posted_at',now(),'debit',v_total_debit,'credit',v_total_credit);
end $$;

-- Reverse posted journal (creates a posted reversal entry)
create or replace function public.accounting_reverse_journal(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_entry_id uuid := nullif(p->>'journal_entry_id','')::uuid;
  v_reason text := nullif(p->>'reason','');
  v_date date := coalesce(nullif(p->>'entry_date','')::date, current_date);
  v_entry public.journal_entries%rowtype;
  v_existing uuid;
  v_rev_id uuid;
  v_period uuid;
begin
  if v_tenant is null or v_entry_id is null then raise exception 'tenant_id and journal_entry_id are required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to reverse journal';
  end if;

  select * into v_entry from public.journal_entries where id = v_entry_id and tenant_id = v_tenant for update;
  if not found then raise exception 'journal entry not found'; end if;
  if v_entry.status <> 'posted' then raise exception 'only posted journal can be reversed'; end if;

  select id into v_existing from public.journal_entries
  where tenant_id = v_tenant and reversal_of_entry_id = v_entry.id and status in ('draft','posted')
  limit 1;
  if v_existing is not null then
    return jsonb_build_object('status','duplicate','journal_entry_id',v_entry.id,'reversal_entry_id',v_existing);
  end if;

  v_period := public.accounting__assert_period_open(v_tenant, null, v_date);
  insert into public.journal_entries (
    tenant_id, branch_id, period_id, entry_date, source_type, source_id, description,
    currency_code, exchange_rate, status, posted_at, posted_by, reversal_of_entry_id, created_by, updated_by
  ) values (
    v_tenant, v_entry.branch_id, coalesce(v_period, v_entry.period_id), v_date, 'adjustment', v_entry.id,
    coalesce('Reversal: ' || coalesce(v_entry.description,''), 'Reversal') || case when v_reason is null then '' else ' - ' || v_reason end,
    v_entry.currency_code, v_entry.exchange_rate, 'posted', now(), v_user, v_entry.id, v_user, v_user
  ) returning id into v_rev_id;

  insert into public.journal_lines (tenant_id, entry_id, account_id, line_no, party_type, party_id, cost_center_id, debit, credit, currency_amount, note)
  select tenant_id, v_rev_id, account_id, line_no, party_type, party_id, cost_center_id, credit, debit, currency_amount, note
  from public.journal_lines where tenant_id = v_tenant and entry_id = v_entry.id order by line_no;

  update public.journal_entries set void_reason = coalesce(v_reason, void_reason), updated_at = now(), updated_by = v_user
  where id = v_entry.id;

  return jsonb_build_object('status','ok','journal_entry_id',v_entry.id,'reversal_entry_id',v_rev_id);
end $$;

-- Create voucher (draft or posted). Posted voucher also creates a balanced journal.
create or replace function public.accounting_create_voucher(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_branch uuid := nullif(p->>'branch_id','')::uuid;
  v_type text := nullif(p->>'voucher_type',''); -- receipt|payment
  v_date date := coalesce(nullif(p->>'voucher_date','')::date, current_date);
  v_account uuid := nullif(p->>'account_id','')::uuid; -- cash/bank
  v_counter uuid := nullif(p->>'counterparty_account_id','')::uuid;
  v_amount numeric(14,2) := nullif(p->>'amount','')::numeric;
  v_currency char(3) := coalesce(nullif(p->>'currency_code','')::char(3), 'USD');
  v_rate numeric(18,6) := coalesce(nullif(p->>'exchange_rate','')::numeric, 1);
  v_method uuid := nullif(p->>'payment_method_id','')::uuid;
  v_reference text := nullif(p->>'reference_no','');
  v_desc text := nullif(p->>'description','');
  v_status text := coalesce(nullif(p->>'status',''), 'posted');
  v_period uuid := nullif(p->>'period_id','')::uuid;
  v_voucher_id uuid;
  v_entry_id uuid;
  v_debit_account uuid;
  v_credit_account uuid;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to create voucher';
  end if;
  if v_type not in ('receipt','payment') then raise exception 'voucher_type must be receipt or payment'; end if;
  if v_account is null or v_counter is null then raise exception 'account_id and counterparty_account_id are required'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'amount must be > 0'; end if;
  if v_status not in ('draft','posted') then raise exception 'status must be draft or posted'; end if;
  if v_rate <= 0 then raise exception 'exchange_rate must be > 0'; end if;
  if not exists (select 1 from public.accounts a where a.id=v_account and a.tenant_id=v_tenant and a.is_active) then raise exception 'account not found/active'; end if;
  if not exists (select 1 from public.accounts a where a.id=v_counter and a.tenant_id=v_tenant and a.is_active) then raise exception 'counterparty account not found/active'; end if;

  v_period := public.accounting__assert_period_open(v_tenant, v_period, v_date);

  insert into public.vouchers (
    tenant_id, branch_id, period_id, voucher_type, voucher_date, account_id, counterparty_account_id,
    party_type, party_id, amount, currency_code, exchange_rate, payment_method_id, reference_no, description,
    status, created_by, updated_by
  ) values (
    v_tenant, v_branch, v_period, v_type, v_date, v_account, v_counter,
    nullif(p->>'party_type',''), nullif(p->>'party_id','')::uuid, v_amount, v_currency, v_rate, v_method, v_reference, v_desc,
    v_status, v_user, v_user
  ) returning id into v_voucher_id;

  if v_status = 'posted' then
    if v_type = 'receipt' then v_debit_account := v_account; v_credit_account := v_counter;
    else v_debit_account := v_counter; v_credit_account := v_account; end if;

    insert into public.journal_entries (
      tenant_id, branch_id, period_id, entry_date, source_type, source_id, description, currency_code, exchange_rate,
      status, posted_at, posted_by, created_by, updated_by
    ) values (
      v_tenant, v_branch, v_period, v_date, 'manual', v_voucher_id, coalesce(v_desc, v_type || ' voucher'), v_currency, v_rate,
      'posted', now(), v_user, v_user, v_user
    ) returning id into v_entry_id;

    insert into public.journal_lines (tenant_id, entry_id, account_id, line_no, debit, credit, note)
    values
      (v_tenant, v_entry_id, v_debit_account, 1, v_amount, 0, v_desc),
      (v_tenant, v_entry_id, v_credit_account, 2, 0, v_amount, v_desc);

    update public.vouchers set journal_entry_id = v_entry_id, posted_at = now(), posted_by = v_user, updated_at = now(), updated_by = v_user
    where id = v_voucher_id;
  end if;

  return jsonb_build_object('status','ok','voucher_id',v_voucher_id,'journal_entry_id',v_entry_id,'voucher_status',v_status);
end $$;

create or replace function public.accounting_close_period(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_period_id uuid := nullif(p->>'period_id','')::uuid;
  v_period public.fiscal_periods%rowtype;
begin
  if v_tenant is null or v_period_id is null then raise exception 'tenant_id and period_id are required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to close period';
  end if;
  select * into v_period from public.fiscal_periods where id = v_period_id and tenant_id = v_tenant for update;
  if not found then raise exception 'period not found'; end if;
  if v_period.status <> 'open' then
    return jsonb_build_object('status','duplicate','period_id',v_period.id,'period_status',v_period.status);
  end if;
  update public.fiscal_periods set status='closed', closed_at=now(), closed_by=v_user, updated_at=now(), updated_by=v_user
  where id = v_period.id;
  return jsonb_build_object('status','ok','period_id',v_period.id,'period_status','closed');
end $$;

commit;
