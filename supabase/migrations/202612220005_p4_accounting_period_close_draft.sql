-- Tadber (tadber) - P4 Accounting advanced period close (DRAFT / REVIEW ONLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without review/approval.
-- Scope: P4-B3 - lock/reopen fiscal periods with superior permission + reason.
-- Assumes: 202612220001 schema + 202612220002 RPCs applied.
-- Transitions: open|closed -> locked ; closed|locked -> open (reopen).
-- 'closed' remains available to accounting roles via accounting_close_period.
-- -----------------------------------------------------------------------------

begin;

create or replace function public.accounting_lock_period(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_period_id uuid := nullif(p->>'period_id','')::uuid;
  v_reason text := nullif(trim(p->>'reason'),'');
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_period public.fiscal_periods%rowtype;
begin
  if v_tenant is null or v_period_id is null then raise exception 'tenant_id and period_id are required'; end if;
  if v_reason is null then raise exception 'reason is required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin']) then
    raise exception 'not authorized to lock fiscal period';
  end if;

  select * into v_period from public.fiscal_periods
  where id = v_period_id and tenant_id = v_tenant for update;
  if not found then raise exception 'period not found'; end if;
  if v_period.status = 'locked' then
    return jsonb_build_object('status','duplicate','period_id',v_period_id,'period_status',v_period.status);
  end if;
  if v_period.status not in ('open','closed') then raise exception 'period cannot be locked from current status'; end if;

  update public.fiscal_periods
  set status = 'locked',
      notes = concat(coalesce(v_period.notes,''), E'\n', 'locked: ', v_reason),
      updated_by = v_user
  where id = v_period_id;

  return jsonb_build_object('status','ok','period_id',v_period_id,'period_status','locked','previous_status',v_period.status);
end;
$$;

create or replace function public.accounting_reopen_period(p jsonb)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare
  v_tenant uuid := nullif(p->>'tenant_id','')::uuid;
  v_period_id uuid := nullif(p->>'period_id','')::uuid;
  v_reason text := nullif(trim(p->>'reason'),'');
  v_user uuid := public.accounting__current_user_id(v_tenant);
  v_period public.fiscal_periods%rowtype;
begin
  if v_tenant is null or v_period_id is null then raise exception 'tenant_id and period_id are required'; end if;
  if v_reason is null then raise exception 'reason is required'; end if;
  if not public.has_tenant_role(v_tenant, array['Owner','Admin']) then
    raise exception 'not authorized to reopen fiscal period';
  end if;

  select * into v_period from public.fiscal_periods
  where id = v_period_id and tenant_id = v_tenant for update;
  if not found then raise exception 'period not found'; end if;
  if v_period.status not in ('closed','locked') then
    raise exception 'period is not closed or locked';
  end if;

  update public.fiscal_periods
  set status = 'open',
      closed_at = null,
      closed_by = null,
      notes = concat(coalesce(v_period.notes,''), E'\n', 'reopened: ', v_reason),
      updated_by = v_user
  where id = v_period_id;

  return jsonb_build_object('status','ok','period_id',v_period_id,'period_status','open','previous_status',v_period.status);
end;
$$;

commit;
