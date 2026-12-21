-- Tadber (tadber) - P4 Accounting auto-posting (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P4-B2 - tenant-scoped posting rules + idempotent event consumer.
-- Assumes: 202612220001 schema + 202612220002 RPCs applied.
-- Design:
--   - source_type uses existing allowed value 'pos' (not 'pos_invoice' from docs).
--   - Idempotency: accounting_event_inbox(tenant_id,event_id) and
--     journal_entries(tenant_id,source_type,source_id).
--   - Failed events are recorded with status='failed' (no exception to caller).
-- -----------------------------------------------------------------------------

begin;

create table if not exists public.accounting_posting_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_type text not null,
  debit_account_id uuid not null references public.accounts(id) on delete restrict,
  credit_account_id uuid not null references public.accounts(id) on delete restrict,
  source_type text not null default 'pos',
  description text,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounting_posting_rules_event_type_check check (length(trim(event_type)) > 0),
  constraint accounting_posting_rules_source_type_check check (source_type in ('pos','purchase','payroll','inventory'))
);

create unique index if not exists uq_accounting_posting_rules_tenant_event on public.accounting_posting_rules(tenant_id, lower(event_type));
create index if not exists idx_accounting_posting_rules_tenant_active on public.accounting_posting_rules(tenant_id, is_active, event_type);

drop trigger if exists trg_accounting_posting_rules_set_updated_at on public.accounting_posting_rules;
create trigger trg_accounting_posting_rules_set_updated_at before update on public.accounting_posting_rules
for each row execute function public.set_updated_at();

alter table public.accounting_event_inbox add column if not exists journal_entry_id uuid references public.journal_entries(id) on delete set null;

alter table public.accounting_posting_rules enable row level security;
drop policy if exists accounting_posting_rules_select_member on public.accounting_posting_rules;
drop policy if exists accounting_posting_rules_write_manager on public.accounting_posting_rules;
create policy accounting_posting_rules_select_member on public.accounting_posting_rules
for select to authenticated using (public.is_tenant_member(tenant_id));
create policy accounting_posting_rules_write_manager on public.accounting_posting_rules
for all to authenticated
using (public.can_manage_accounting(tenant_id))
with check (public.can_manage_accounting(tenant_id));

-- Consume one accounting event. Returns status ok|duplicate|ignored|failed.
create or replace function public.accounting_process_event(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_event_id uuid := nullif(p->>'event_id','')::uuid;
  v_event_type text := nullif(trim(p->>'event_type'),'');
  v_source text := coalesce(nullif(p->>'source',''), 'manual');
  v_occurred date := coalesce(nullif(p->>'occurred_at','')::date, current_date);
  v_amount numeric(14,2) := nullif(p->>'amount','')::numeric;
  v_currency char(3) := coalesce(nullif(p->>'currency_code','')::char(3), 'USD');
  v_description text := nullif(p->>'description','');
  v_source_id uuid := coalesce(nullif(p->>'source_id','')::uuid, v_event_id);
  v_rule public.accounting_posting_rules%rowtype;
  v_inbox public.accounting_event_inbox%rowtype;
  v_journal_id uuid;
  v_journal_status text;
  v_created jsonb;
  v_posted jsonb;
begin
  if v_tenant is null then raise exception 'tenant_id is required'; end if;
  if v_event_id is null then raise exception 'event_id is required'; end if;
  if v_event_type is null then raise exception 'event_type is required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin','Manager','Accountant']) then
    raise exception 'not authorized to post accounting events';
  end if;
  if v_amount is null or v_amount <= 0 then raise exception 'amount must be > 0'; end if;

  insert into public.accounting_event_inbox (tenant_id, event_id, event_type, source, payload_json)
  values (v_tenant, v_event_id, v_event_type, v_source, coalesce(p->'payload', '{}'::jsonb))
  on conflict (tenant_id, event_id) do nothing;

  select * into v_inbox from public.accounting_event_inbox
  where tenant_id = v_tenant and event_id = v_event_id;

  if v_inbox.status = 'processed' then
    return jsonb_build_object('status','duplicate','event_id',v_event_id,'journal_entry_id',v_inbox.journal_entry_id);
  end if;

  begin
    select * into v_rule from public.accounting_posting_rules
    where tenant_id = v_tenant and lower(event_type) = lower(v_event_type) and is_active
    order by created_at desc limit 1;
    if not found then
      update public.accounting_event_inbox
      set status = 'ignored', processed_at = now(), error = 'no active posting rule'
      where id = v_inbox.id;
      return jsonb_build_object('status','ignored','event_id',v_event_id,'error','no active posting rule');
    end if;

    select id, status into v_journal_id, v_journal_status from public.journal_entries
    where tenant_id = v_tenant and source_type = v_rule.source_type and source_id = v_source_id
    limit 1;
    if found then
      if v_journal_status = 'draft' then
        v_posted := public.accounting_post_journal(jsonb_build_object(
          'tenant_id', v_tenant, 'journal_entry_id', v_journal_id
        ));
        update public.accounting_event_inbox
        set status = 'processed', processed_at = now(), journal_entry_id = v_journal_id, error = null
        where id = v_inbox.id;
        return jsonb_build_object('status','ok','event_id',v_event_id,'journal_entry_id',v_journal_id,'recovered','draft');
      elsif v_journal_status = 'posted' then
        update public.accounting_event_inbox
        set status = 'processed', processed_at = now(), journal_entry_id = v_journal_id, error = null
        where id = v_inbox.id;
        return jsonb_build_object('status','duplicate','event_id',v_event_id,'journal_entry_id',v_journal_id);
      end if;
      raise exception 'journal for event is void';
    end if;

    if not exists (select 1 from public.accounts where id=v_rule.debit_account_id and tenant_id=v_tenant and is_active) then
      raise exception 'debit account not found/active in tenant';
    end if;
    if not exists (select 1 from public.accounts where id=v_rule.credit_account_id and tenant_id=v_tenant and is_active) then
      raise exception 'credit account not found/active in tenant';
    end if;

    v_created := public.accounting_create_journal(jsonb_build_object(
      'tenant_id', v_tenant,
      'entry_date', v_occurred,
      'description', coalesce(v_description, v_event_type),
      'currency_code', v_currency,
      'source_type', v_rule.source_type,
      'source_id', v_source_id,
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', v_rule.debit_account_id, 'debit', v_amount, 'credit', 0, 'note', v_event_type),
        jsonb_build_object('account_id', v_rule.credit_account_id, 'debit', 0, 'credit', v_amount, 'note', v_event_type)
      )
    ));
    v_journal_id := (v_created->>'journal_entry_id')::uuid;

    v_posted := public.accounting_post_journal(jsonb_build_object(
      'tenant_id', v_tenant, 'journal_entry_id', v_journal_id
    ));

    update public.accounting_event_inbox
    set status = 'processed', processed_at = now(), journal_entry_id = v_journal_id, error = null
    where id = v_inbox.id;

    return jsonb_build_object(
      'status', 'ok', 'event_id', v_event_id, 'journal_entry_id', v_journal_id,
      'debit', v_amount, 'credit', v_amount
    );
  exception when others then
    update public.accounting_event_inbox
    set status = 'failed', processed_at = now(), error = sqlerrm
    where id = v_inbox.id;
    return jsonb_build_object('status', 'failed', 'event_id', v_event_id, 'error', sqlerrm);
  end;
end;
$$;

commit;
