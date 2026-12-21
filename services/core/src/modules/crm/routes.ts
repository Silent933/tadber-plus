import type { IncomingMessage, ServerResponse } from "node:http";
import { json, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canReadCrm, canManageCrm } from "../../auth/rbac.ts";
import { callCrmRpc, createCrm, listCrm, patchCrm, type CrmListQuery, type CrmTable } from "./repository.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

type Resource = {
  path: string;
  table: CrmTable;
  required: string[];
  allowed: string[];
  enums?: Record<string, string[]>;
  queryAllowed?: string[];
  queryEnums?: Record<string, string[]>;
  fixedType?: string;
};

const RESOURCES: Resource[] = [
  {
    path: "contacts", table: "crm_contacts",
    required: ["name"],
    allowed: ["name", "phone", "email", "company_name", "type", "source", "status", "owner_user_id", "branch_id", "notes", "core_customer_id"],
    enums: { type: ["lead", "customer"], status: ["new", "contacted", "qualified", "customer", "lost"] },
    queryAllowed: ["q", "status", "type", "limit", "cursor", "owner_user_id"],
    queryEnums: { status: ["new", "contacted", "qualified", "customer", "lost"], type: ["lead", "customer"] },
  },
  {
    path: "leads", table: "crm_leads",
    required: ["contact_id", "title"],
    allowed: ["contact_id", "pipeline_id", "stage_id", "title", "expected_value", "currency_code", "status", "owner_user_id", "next_follow_up_at"],
    enums: { status: ["open", "won", "lost"] },
    queryAllowed: ["q", "status", "limit", "cursor", "pipeline_id", "stage_id", "owner_user_id"],
    queryEnums: { status: ["open", "won", "lost"] },
  },
  {
    path: "tasks", table: "crm_tasks",
    required: ["title"],
    allowed: ["title", "description", "project_id", "lead_id", "contact_id", "assignee_user_id", "due_at", "priority", "status"],
    enums: { priority: ["low", "medium", "high"], status: ["todo", "doing", "done", "cancelled"] },
    queryAllowed: ["q", "status", "limit", "cursor", "project_id", "lead_id", "contact_id", "assignee_user_id"],
    queryEnums: { status: ["todo", "doing", "done", "cancelled"] },
  },
  {
    path: "activities", table: "crm_activities",
    required: ["subject"],
    allowed: ["subject", "body", "contact_id", "lead_id", "project_id", "type", "due_at", "owner_user_id", "outcome"],
    enums: { type: ["call", "whatsapp", "email", "sms", "meeting", "note"] },
    queryAllowed: ["q", "type", "limit", "cursor", "contact_id", "lead_id", "project_id"],
    queryEnums: { type: ["call", "whatsapp", "email", "sms", "meeting", "note"] },
  },
  {
    path: "appointments", table: "crm_activities", fixedType: "meeting",
    required: ["subject"],
    allowed: ["subject", "body", "contact_id", "lead_id", "project_id", "due_at", "owner_user_id"],
    queryAllowed: ["q", "limit", "cursor", "contact_id", "lead_id", "project_id"],
  },
  {
    path: "quotes", table: "crm_quotes",
    required: ["quote_no"],
    allowed: ["quote_no", "contact_id", "lead_id", "currency_code", "exchange_rate", "subtotal", "discount_total", "tax_total", "total", "status", "valid_until", "notes"],
    enums: { status: ["draft", "sent", "accepted", "rejected", "expired", "converted"] },
    queryAllowed: ["q", "status", "limit", "cursor", "contact_id", "lead_id"],
    queryEnums: { status: ["draft", "sent", "accepted", "rejected", "expired", "converted"] },
  },
  {
    path: "projects", table: "crm_projects",
    required: ["name", "code"],
    allowed: ["name", "code", "customer_id", "status", "start_date", "due_date", "budget", "manager_user_id", "branch_id", "notes"],
    enums: { status: ["planned", "active", "on_hold", "completed", "cancelled"] },
    queryAllowed: ["q", "status", "limit", "cursor", "manager_user_id"],
    queryEnums: { status: ["planned", "active", "on_hold", "completed", "cancelled"] },
  },
];

function paging(url: URL): { limit: number; offset: number } {
  const rawLimit = Number(url.searchParams.get("limit") || "50");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
  const rawCursor = url.searchParams.get("cursor");
  const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  return { limit, offset };
}

function listQuery(url: URL, allowed: string[]): CrmListQuery {
  const { limit, offset } = paging(url);
  const q: CrmListQuery = { limit, offset };
  for (const key of ["q", "status", "type", "contact_id", "lead_id", "project_id", "assignee_user_id", "pipeline_id", "stage_id", "owner_user_id"]) {
    const v = url.searchParams.get(key);
    if (v && allowed.includes(key)) (q as Record<string, unknown>)[key] = v;
  }
  if (q.assignee_user_id) (q as Record<string, unknown>).assignee_user_id = q.assignee_user_id;
  return q;
}

function handleCrmError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: "CRM database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).", trace_id: requestId } });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, { error: { code: "DB_QUERY_FAILED", message: "CRM query failed.", details: { status: err.status, detail: err.detail }, trace_id: requestId } });
    return true;
  }
  return false;
}

function startDbAccess(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext, actionLabel: string): { token: string; tenantId: string } | null {
  if (!isDbConfigured(env)) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: `CRM database is not configured for ${actionLabel}.`, trace_id: rc.requestId } });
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

export function registerCrmRoutes(add: AddRoute) {
  add("GET", "/api/v1/crm/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "crm", status: "scaffold" });
  }, { public: true });

  add("POST", "/api/v1/crm/pipeline/ensure-default", async (req, res, ctx, _p, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM pipeline setup"); if (!s) return;
    try {
      const pipelineId = await callCrmRpc<string>(ctx.env, s.token, "crm_ensure_default_pipeline", { tenant_id: s.tenantId });
      json(res, 200, { data: { pipeline_id: pipelineId } });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  for (const resource of RESOURCES) {
    add("GET", `/api/v1/crm/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canReadCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const allowed = resource.queryAllowed ?? [];
      const v = await validateRequest(req, res, { query: { allowed: [...allowed, "limit", "cursor"], enums: resource.queryEnums, integers: ["limit"] } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "CRM reads"); if (!s) return;
      try {
        const query = listQuery(url, allowed);
        if (resource.fixedType) query.type = resource.fixedType;
        const result = await listCrm(ctx.env, s.token, resource.table, s.tenantId, query);
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
    });

    add("POST", `/api/v1/crm/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { required: resource.required, allowed: resource.allowed, enums: resource.enums } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "CRM writes"); if (!s) return;
      try {
        const payload = { tenant_id: s.tenantId, ...(resource.fixedType ? { type: resource.fixedType } : {}), ...(v.body ?? {}) };
        const row = await createCrm(ctx.env, s.token, resource.table, payload);
        json(res, 201, { data: row });
      } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
    });
  }

  add("PATCH", "/api/v1/crm/leads/:id/stage", async (req, res, ctx, params, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["stage_id"], allowed: ["stage_id", "status", "note", "next_follow_up_at", "lost_reason"], enums: { status: ["open", "won", "lost"] } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM lead stage update"); if (!s) return;
    try {
      const result = await callCrmRpc<{ status?: string }>(ctx.env, s.token, "crm_move_lead_stage", { tenant_id: s.tenantId, lead_id: params.id, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("PATCH", "/api/v1/crm/tasks/:id/complete", async (req, res, ctx, params, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM task completion"); if (!s) return;
    try {
      const result = await callCrmRpc<{ status?: string }>(ctx.env, s.token, "crm_complete_task", { tenant_id: s.tenantId, task_id: params.id });
      json(res, 200, { data: result });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("GET", "/api/v1/crm/quotes/:id/lines", async (req, res, ctx, params, rc) => {
    if (!canReadCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["limit", "cursor"], integers: ["limit"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM quote lines"); if (!s) return;
    try {
      const result = await listCrm(ctx.env, s.token, "crm_quote_lines", s.tenantId, { ...paging(url), quote_id: params.id });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/crm/quotes/:id/lines", async (req, res, ctx, params, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["name_snapshot", "qty", "unit_price"], allowed: ["name_snapshot", "variant_id", "qty", "unit_price", "discount", "tax_amount", "line_total"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM quote line writes"); if (!s) return;
    try {
      const row = await createCrm(ctx.env, s.token, "crm_quote_lines", { tenant_id: s.tenantId, quote_id: params.id, ...(v.body ?? {}) });
      json(res, 201, { data: row });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/crm/quotes/:id/accept", async (req, res, ctx, params, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM quote acceptance"); if (!s) return;
    try {
      const result = await callCrmRpc<{ status?: string }>(ctx.env, s.token, "crm_accept_quote", { tenant_id: s.tenantId, quote_id: params.id });
      json(res, 200, { data: result });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/crm/quotes/:id/convert-to-invoice", async (req, res, ctx, params, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["branch_id", "warehouse_id"], allowed: ["branch_id", "warehouse_id"], idempotency: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM quote conversion"); if (!s) return;
    try {
      const result = await callCrmRpc<{ status?: string; invoice_id?: string }>(ctx.env, s.token, "crm_convert_quote_to_invoice", { tenant_id: s.tenantId, quote_id: params.id, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  const projectSubresources: Array<{ path: string; table: CrmTable; required: string[]; allowed: string[]; enums?: Record<string, string[]> }> = [
    { path: "members", table: "crm_project_members", required: ["user_id"], allowed: ["user_id", "role"] },
    { path: "tasks", table: "crm_tasks", required: ["title"], allowed: ["title", "description", "assignee_user_id", "due_at", "priority", "status"], enums: { priority: ["low", "medium", "high"], status: ["todo", "doing", "done", "cancelled"] } },
    { path: "notes", table: "crm_project_notes", required: ["note"], allowed: ["note"] },
  ];

  for (const sub of projectSubresources) {
    add("GET", `/api/v1/crm/projects/:id/${sub.path}`, async (req, res, ctx, params, rc) => {
      if (!canReadCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const v = await validateRequest(req, res, { query: { allowed: ["limit", "cursor"], integers: ["limit"] } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "CRM project reads"); if (!s) return;
      try {
        const result = await listCrm(ctx.env, s.token, sub.table, s.tenantId, { ...paging(url), project_id: params.id });
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
    });

    add("POST", `/api/v1/crm/projects/:id/${sub.path}`, async (req, res, ctx, params, rc) => {
      if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { required: sub.required, allowed: sub.allowed, enums: sub.enums } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "CRM project writes"); if (!s) return;
      try {
        const row = await createCrm(ctx.env, s.token, sub.table, { tenant_id: s.tenantId, project_id: params.id, ...(v.body ?? {}) });
        json(res, 201, { data: row });
      } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
    });
  }

  add("GET", "/api/v1/crm/attachments", async (req, res, ctx, _p, rc) => {
    if (!canReadCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["entity_type", "entity_id", "limit", "cursor"], integers: ["limit"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM attachment reads"); if (!s) return;
    try {
      const result = await listCrm(ctx.env, s.token, "crm_attachments", s.tenantId, paging(url));
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/crm/attachments", async (req, res, ctx, _p, rc) => {
    if (!canManageCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["entity_type", "entity_id", "file_url"], allowed: ["entity_type", "entity_id", "file_url", "file_name"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM attachment writes"); if (!s) return;
    try {
      const row = await createCrm(ctx.env, s.token, "crm_attachments", { tenant_id: s.tenantId, ...(v.body ?? {}) });
      json(res, 201, { data: row });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });

  add("GET", "/api/v1/crm/event-inbox", async (req, res, ctx, _p, rc) => {
    if (!canReadCrm(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["limit", "cursor"], integers: ["limit"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "CRM event inbox"); if (!s) return;
    try {
      const result = await listCrm(ctx.env, s.token, "crm_event_inbox", s.tenantId, paging(url));
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleCrmError(res, err, rc.requestId)) throw err; }
  });
}
