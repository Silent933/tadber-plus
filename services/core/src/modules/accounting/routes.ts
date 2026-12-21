import type { IncomingMessage, ServerResponse } from "node:http";
import { json, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canReadAccounting, canManageAccounting } from "../../auth/rbac.ts";
import { createAccount, listAccounts, listFiscalPeriods, listJournalEntries, listVouchers, runAccountingReport } from "./repository.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

function paging(url: URL): { limit: number; offset: number } {
  const rawLimit = Number(url.searchParams.get("limit") || "50");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
  const rawCursor = url.searchParams.get("cursor");
  const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  return { limit, offset };
}
function boolParam(url: URL, name: string): boolean | undefined {
  const v = url.searchParams.get(name);
  if (v === null) return undefined;
  return v === "1" || v.toLowerCase() === "true";
}
function handleReadError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: "Accounting database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).", trace_id: requestId } });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, { error: { code: "DB_QUERY_FAILED", message: "Accounting query failed.", details: { status: err.status, detail: err.detail }, trace_id: requestId } });
    return true;
  }
  return false;
}
function startDbAccess(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext, actionLabel: string): { token: string; tenantId: string } | null {
  if (!isDbConfigured(env)) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: "Accounting database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).", trace_id: rc.requestId } });
    return null;
  }
  if (!rc.tenantId) {
    json(res, 400, { error: { code: "TENANT_CONTEXT_REQUIRED", message: `A tenant context is required for ${actionLabel}.`, trace_id: rc.requestId } });
    return null;
  }
  const token = getUserToken(req);
  if (!token) {
    json(res, 401, { error: { code: "UNAUTHORIZED", message: `A Supabase access token is required for ${actionLabel}.`, trace_id: rc.requestId } });
    return null;
  }
  return { token, tenantId: rc.tenantId };
}

export function registerAccountingRoutes(add: AddRoute) {
  add("GET", "/api/v1/accounting/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "accounting", status: "scaffold" });
  }, { public: true });

  const reportNames = ["trial-balance", "general-ledger", "income-statement"] as const;
  for (const report of reportNames) {
    add("GET", `/api/v1/accounting/reports/${report}`, async (req, res, ctx, _p, rc) => {
      if (!canReadAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const v = await validateRequest(req, res, { query: { allowed: ["date_from", "date_to", "period_id", "branch_id", "account_id"] } }); if (!v) return;
      const dateFrom = url.searchParams.get("date_from") || undefined;
      const dateTo = url.searchParams.get("date_to") || undefined;
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      if ((dateFrom && !datePattern.test(dateFrom)) || (dateTo && !datePattern.test(dateTo))) {
        json(res, 400, { error: { code: "INVALID_DATE", message: "Dates must use YYYY-MM-DD.", trace_id: rc.requestId } });
        return;
      }
      const s = startDbAccess(req, res, ctx.env, rc, "accounting reports"); if (!s) return;
      try {
        const result = await runAccountingReport(ctx.env, s.token, s.tenantId, report, {
          date_from: dateFrom,
          date_to: dateTo,
          period_id: url.searchParams.get("period_id") || undefined,
          branch_id: url.searchParams.get("branch_id") || undefined,
          account_id: url.searchParams.get("account_id") || undefined,
        });
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
    });
  }

  add("GET", "/api/v1/accounting/accounts", async (req, res, ctx, _p, rc) => {
    if (!canReadAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["q", "is_active", "type", "limit", "cursor"], booleans: ["is_active"], integers: ["limit"], enums: { type: ["asset","liability","equity","revenue","expense"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "accounting reads"); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listAccounts(ctx.env, s.token, s.tenantId, { limit, offset, q: url.searchParams.get("q") || undefined, is_active: boolParam(url, "is_active"), type: url.searchParams.get("type") || undefined });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/accounting/accounts", async (req, res, ctx, _p, rc) => {
    if (!canManageAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["code", "name_ar", "type", "normal_balance"], allowed: ["code","name_ar","name_en","type","normal_balance","parent_id","statement_type","currency_code","cost_center_required","is_system","is_active","notes"], enums: { type: ["asset","liability","equity","revenue","expense"], normal_balance: ["debit","credit"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "accounting writes"); if (!s) return;
    try {
      const body = v.body || {};
      const row = await createAccount(ctx.env, s.token, { tenant_id: s.tenantId, ...body });
      json(res, 201, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  add("GET", "/api/v1/accounting/periods", async (req, res, ctx, _p, rc) => {
    if (!canReadAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["status", "limit", "cursor"], integers: ["limit"], enums: { status: ["open","closed","locked"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "accounting reads"); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listFiscalPeriods(ctx.env, s.token, s.tenantId, { limit, offset, status: url.searchParams.get("status") || undefined });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  add("GET", "/api/v1/accounting/vouchers", async (req, res, ctx, _p, rc) => {
    if (!canReadAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["voucher_type", "status", "limit", "cursor"], integers: ["limit"], enums: { voucher_type: ["receipt","payment"], status: ["draft","posted","void"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "accounting reads"); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listVouchers(ctx.env, s.token, s.tenantId, { limit, offset, voucher_type: url.searchParams.get("voucher_type") || undefined, status: url.searchParams.get("status") || undefined });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  add("GET", "/api/v1/accounting/journals", async (req, res, ctx, _p, rc) => {
    if (!canReadAccounting(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["status", "source_type", "limit", "cursor"], integers: ["limit"], enums: { status: ["draft","posted","void"], source_type: ["manual","pos","purchase","payroll","adjustment","opening","inventory"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "accounting reads"); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listJournalEntries(ctx.env, s.token, s.tenantId, { limit, offset, status: url.searchParams.get("status") || undefined, source_type: url.searchParams.get("source_type") || undefined });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
}
