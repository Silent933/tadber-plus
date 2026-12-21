import type { IncomingMessage, ServerResponse } from "node:http";
import { json, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canReadHr, canManageHr, canApproveHr, canManagePayroll } from "../../auth/rbac.ts";
import { callHrRpc, createHr, listHr, patchHr, type HrListQuery, type HrTable } from "./repository.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

type Resource = {
  path: string;
  table: HrTable;
  required: string[];
  allowed: string[];
  enums?: Record<string, string[]>;
  queryAllowed?: string[];
  queryEnums?: Record<string, string[]>;
  readOnly?: boolean;
  payroll?: boolean;
};

const RESOURCES: Resource[] = [
  {
    path: "employees", table: "hr_employees",
    required: ["employee_code", "full_name"],
    allowed: ["employee_code", "full_name", "user_id", "branch_id", "phone", "email", "job_title", "hire_date", "status", "base_salary", "currency_code", "notes"],
    enums: { status: ["active", "inactive", "terminated"] },
    queryAllowed: ["q", "status", "branch_id", "limit", "cursor"],
    queryEnums: { status: ["active", "inactive", "terminated"] },
  },
  {
    path: "contracts", table: "hr_employment_contracts",
    required: ["employee_id"],
    allowed: ["employee_id", "contract_type", "start_date", "end_date", "salary_amount", "allowances_json", "deductions_json", "status"],
    enums: { contract_type: ["permanent", "temporary", "probation", "contractor"], status: ["active", "ended", "cancelled"] },
    queryAllowed: ["employee_id", "status", "limit", "cursor"],
    queryEnums: { status: ["active", "ended", "cancelled"] },
  },
  {
    path: "shifts", table: "hr_work_shifts",
    required: ["name", "start_time", "end_time"],
    allowed: ["name", "branch_id", "start_time", "end_time", "break_minutes", "grace_minutes", "working_days_json", "is_active"],
    queryAllowed: ["q", "branch_id", "limit", "cursor"],
  },
  {
    path: "schedules", table: "hr_employee_schedules",
    required: ["employee_id", "shift_id", "effective_from"],
    allowed: ["employee_id", "shift_id", "effective_from", "effective_to"],
    queryAllowed: ["employee_id", "limit", "cursor"],
  },
  {
    path: "attendance/logs", table: "hr_attendance_logs",
    required: [], allowed: [], readOnly: true,
    queryAllowed: ["employee_id", "branch_id", "work_date", "method", "status", "limit", "cursor"],
    queryEnums: { method: ["manual", "qr", "pin", "biometric", "device"], status: ["valid", "suspect", "approved"] },
  },
  {
    path: "attendance/days", table: "hr_attendance_days",
    required: [], allowed: [], readOnly: true,
    queryAllowed: ["employee_id", "work_date", "status", "limit", "cursor"],
    queryEnums: { status: ["present", "absent", "leave", "partial"] },
  },
  {
    path: "leave-types", table: "hr_leave_types",
    required: ["name", "code"],
    allowed: ["name", "code", "is_paid", "annual_quota", "is_active"],
    queryAllowed: ["q", "limit", "cursor"],
  },
  {
    path: "leaves", table: "hr_leave_requests",
    required: ["employee_id", "leave_type_id", "start_date", "end_date"],
    allowed: ["employee_id", "leave_type_id", "start_date", "end_date", "reason"],
    queryAllowed: ["employee_id", "leave_type_id", "status", "limit", "cursor"],
    queryEnums: { status: ["pending", "approved", "rejected", "cancelled"] },
  },
  {
    path: "advances", table: "hr_employee_advances",
    required: ["employee_id", "amount"],
    allowed: ["employee_id", "amount", "currency_code", "advance_date", "status", "note"],
    enums: { status: ["active", "settled", "cancelled"] },
    queryAllowed: ["employee_id", "status", "limit", "cursor"],
    queryEnums: { status: ["active", "settled", "cancelled"] },
  },
  {
    path: "documents", table: "hr_documents",
    required: ["employee_id", "doc_type", "file_url"],
    allowed: ["employee_id", "doc_type", "file_name", "file_url", "expires_at"],
    queryAllowed: ["employee_id", "limit", "cursor"],
  },
  {
    path: "devices", table: "hr_attendance_devices",
    required: ["name"],
    allowed: ["name", "branch_id", "type", "provider", "config_ref", "is_active"],
    enums: { type: ["qr", "pin", "biometric", "nfc"] },
    queryAllowed: ["q", "branch_id", "limit", "cursor"],
    queryEnums: { type: ["qr", "pin", "biometric", "nfc"] },
  },
  {
    path: "payroll-runs", table: "hr_payroll_runs",
    required: [], allowed: [], readOnly: true, payroll: true,
    queryAllowed: ["status", "limit", "cursor"],
    queryEnums: { status: ["draft", "reviewed", "approved", "paid", "void"] },
  },
];

function paging(url: URL): { limit: number; offset: number } {
  const rawLimit = Number(url.searchParams.get("limit") || "50");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
  const rawCursor = url.searchParams.get("cursor");
  const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  return { limit, offset };
}

function listQuery(url: URL, allowed: string[]): HrListQuery {
  const { limit, offset } = paging(url);
  const q: HrListQuery = { limit, offset };
  for (const key of ["q", "status", "type", "employee_id", "branch_id", "leave_type_id", "payroll_run_id", "work_date", "method"]) {
    const v = url.searchParams.get(key);
    if (v && allowed.includes(key)) (q as Record<string, unknown>)[key] = v;
  }
  return q;
}

function handleHrError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: "HR database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).", trace_id: requestId } });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, { error: { code: "DB_QUERY_FAILED", message: "HR query failed.", details: { status: err.status, detail: err.detail }, trace_id: requestId } });
    return true;
  }
  return false;
}

function startDbAccess(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext, actionLabel: string): { token: string; tenantId: string } | null {
  if (!isDbConfigured(env)) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: `HR database is not configured for ${actionLabel}.`, trace_id: rc.requestId } });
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

export function registerHrRoutes(add: AddRoute) {
  add("GET", "/api/v1/hr/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "hr", status: "scaffold" });
  }, { public: true });

  for (const resource of RESOURCES) {
    add("GET", `/api/v1/hr/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canReadHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const allowed = resource.queryAllowed ?? [];
      const v = await validateRequest(req, res, { query: { allowed: [...allowed, "limit", "cursor"], enums: resource.queryEnums, integers: ["limit"] } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "HR reads"); if (!s) return;
      try {
        const result = await listHr(ctx.env, s.token, resource.table, s.tenantId, listQuery(url, allowed));
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
    });

    if (resource.readOnly) continue;

    add("POST", `/api/v1/hr/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (resource.payroll ? !canManagePayroll(rc) : !canManageHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { required: resource.required, allowed: resource.allowed, enums: resource.enums } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "HR writes"); if (!s) return;
      try {
        const row = await createHr(ctx.env, s.token, resource.table, { tenant_id: s.tenantId, ...(v.body ?? {}) });
        json(res, 201, { data: row });
      } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
    });
  }

  add("GET", "/api/v1/hr/payroll-runs/:id/items", async (req, res, ctx, params, rc) => {
    if (!canReadHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["limit", "cursor"], integers: ["limit"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR payroll items"); if (!s) return;
    try {
      const result = await listHr(ctx.env, s.token, "hr_payroll_items", s.tenantId, { ...paging(url), payroll_run_id: params.id });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  add("PATCH", "/api/v1/hr/advances/:id", async (req, res, ctx, params, rc) => {
    if (!canManageHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["status"], allowed: ["status"], enums: { status: ["active", "settled", "cancelled"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR advance update"); if (!s) return;
    try {
      const row = await patchHr(ctx.env, s.token, "hr_employee_advances", s.tenantId, params.id, v.body ?? {});
      json(res, 200, { data: row });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/hr/leave-types/ensure-default", async (req, res, ctx, _p, rc) => {
    if (!canManageHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR leave type setup"); if (!s) return;
    try {
      const result = await callHrRpc(ctx.env, s.token, "hr_ensure_default_leave_types", { tenant_id: s.tenantId });
      json(res, 200, { data: result });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/hr/attendance/check-in", async (req, res, ctx, _p, rc) => {
    if (!canManageHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["employee_id"], allowed: ["employee_id", "branch_id", "work_date", "occurred_at", "method", "device_id", "source_ref", "note"], enums: { method: ["manual", "qr", "pin", "biometric", "device"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR check-in"); if (!s) return;
    try {
      const result = await callHrRpc(ctx.env, s.token, "hr_attendance_check_in", { tenant_id: s.tenantId, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/hr/attendance/check-out", async (req, res, ctx, _p, rc) => {
    if (!canManageHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowed: ["log_id", "employee_id", "work_date", "occurred_at", "note"], allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR check-out"); if (!s) return;
    try {
      const result = await callHrRpc(ctx.env, s.token, "hr_attendance_check_out", { tenant_id: s.tenantId, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  for (const decision of ["approve", "reject"] as const) {
    add("POST", `/api/v1/hr/leaves/:id/${decision}`, async (req, res, ctx, params, rc) => {
      if (!canApproveHr(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { allowed: ["reason"], allowEmpty: true } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "HR leave decision"); if (!s) return;
      try {
        const fn = decision === "approve" ? "hr_approve_leave" : "hr_reject_leave";
        const result = await callHrRpc(ctx.env, s.token, fn, { tenant_id: s.tenantId, request_id: params.id, ...(v.body ?? {}) });
        json(res, 200, { data: result });
      } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
    });
  }

  add("POST", "/api/v1/hr/payroll-runs/generate", async (req, res, ctx, _p, rc) => {
    if (!canManagePayroll(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["period_month"], allowed: ["period_month", "branch_id", "currency_code", "notes"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "HR payroll generation"); if (!s) return;
    try {
      const result = await callHrRpc(ctx.env, s.token, "hr_generate_payroll", { tenant_id: s.tenantId, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
  });

  for (const decision of ["approve", "post"] as const) {
    add("POST", `/api/v1/hr/payroll-runs/:id/${decision}`, async (req, res, ctx, params, rc) => {
      if (!canManagePayroll(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { allowed: decision === "post" ? ["event_id"] : [], allowEmpty: true } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "HR payroll decision"); if (!s) return;
      try {
        const fn = decision === "approve" ? "hr_approve_payroll" : "hr_post_payroll";
        const result = await callHrRpc(ctx.env, s.token, fn, { tenant_id: s.tenantId, run_id: params.id, ...(v.body ?? {}) });
        json(res, 200, { data: result });
      } catch (err) { if (!handleHrError(res, err, rc.requestId)) throw err; }
    });
  }
}
