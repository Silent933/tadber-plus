import type { AppEnv } from "../../config/env.ts";
import { restInsert, restRpc, restSelect } from "../../db/supabase-rest.ts";

const ACCOUNT_SELECT = "id,tenant_id,parent_id,code,name_ar,name_en,type,normal_balance,statement_type,currency_code,cost_center_required,is_system,is_active,notes,created_at,updated_at";
const PERIOD_SELECT = "id,tenant_id,name,start_date,end_date,status,closed_at,closed_by,notes,created_at,updated_at";
const VOUCHER_SELECT = "id,tenant_id,branch_id,period_id,journal_entry_id,voucher_type,voucher_no,voucher_date,account_id,counterparty_account_id,party_type,party_id,amount,currency_code,exchange_rate,payment_method_id,reference_no,description,status,posted_at,posted_by,created_at,updated_at";
const JOURNAL_SELECT = "id,tenant_id,branch_id,period_id,entry_no,entry_date,source_type,source_id,description,currency_code,exchange_rate,status,posted_at,posted_by,voided_at,void_reason,reversal_of_entry_id,created_at,updated_at";

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

export async function listAccounts<T = unknown>(env: AppEnv, token: string, tenantId: string, q: { limit: number; offset: number; q?: string; is_active?: boolean; type?: string }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: ACCOUNT_SELECT,
    tenant_id: "eq." + tenantId,
    order: "code.asc,name_ar.asc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.type) params.type = "eq." + q.type;
  if (q.q) params.or = "(code.ilike.*" + q.q + "*,name_ar.ilike.*" + q.q + "*,name_en.ilike.*" + q.q + "*)";
  const result = await restSelect<T>(env, token, "accounts", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function createAccount<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "accounts", payload);
  return rows[0] ?? null;
}

export async function listFiscalPeriods<T = unknown>(env: AppEnv, token: string, tenantId: string, q: { limit: number; offset: number; status?: string }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: PERIOD_SELECT,
    tenant_id: "eq." + tenantId,
    order: "start_date.desc,created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.status) params.status = "eq." + q.status;
  const result = await restSelect<T>(env, token, "fiscal_periods", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function listVouchers<T = unknown>(env: AppEnv, token: string, tenantId: string, q: { limit: number; offset: number; voucher_type?: string; status?: string }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: VOUCHER_SELECT,
    tenant_id: "eq." + tenantId,
    order: "voucher_date.desc,created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.voucher_type) params.voucher_type = "eq." + q.voucher_type;
  if (q.status) params.status = "eq." + q.status;
  const result = await restSelect<T>(env, token, "vouchers", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function listJournalEntries<T = unknown>(env: AppEnv, token: string, tenantId: string, q: { limit: number; offset: number; status?: string; source_type?: string }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: JOURNAL_SELECT,
    tenant_id: "eq." + tenantId,
    order: "entry_date.desc,created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.status) params.status = "eq." + q.status;
  if (q.source_type) params.source_type = "eq." + q.source_type;
  const result = await restSelect<T>(env, token, "journal_entries", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export type ReportFilters = { date_from?: string; date_to?: string; period_id?: string; branch_id?: string; account_id?: string };

function reportPayload(tenantId: string, q: ReportFilters): Record<string, unknown> {
  return {
    tenant_id: tenantId,
    ...(q.date_from ? { date_from: q.date_from } : {}),
    ...(q.date_to ? { date_to: q.date_to } : {}),
    ...(q.period_id ? { period_id: q.period_id } : {}),
    ...(q.branch_id ? { branch_id: q.branch_id } : {}),
    ...(q.account_id ? { account_id: q.account_id } : {}),
  };
}

export async function runAccountingReport<T = unknown>(env: AppEnv, token: string, tenantId: string, report: "trial-balance" | "general-ledger" | "income-statement", q: ReportFilters): Promise<{ rows: T[]; meta: Record<string, unknown> }> {
  const fn = report === "trial-balance" ? "accounting_trial_balance" : report === "general-ledger" ? "accounting_general_ledger" : "accounting_income_statement";
  const result = await restRpc<{ rows?: T[]; meta?: Record<string, unknown> }>(env, token, fn, { p: reportPayload(tenantId, q) });
  return { rows: result?.rows ?? [], meta: result?.meta ?? {} };
}
