import type { IncomingMessage, ServerResponse } from "node:http";
import { json, notImplemented, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import { listWarehouses, listStockItems, getStockSummary, listMovements, listBatches } from "./repository.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canRead, canManageInventory, canApproveInventory } from "../../auth/rbac.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function intParam(url: URL, name: string): number | undefined {
  const v = url.searchParams.get(name);
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) ? n : undefined;
}

function handleReadError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, {
      error: {
        code: "DB_NOT_CONFIGURED",
        message: "Inventory database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).",
        trace_id: requestId,
      },
    });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, {
      error: {
        code: "DB_QUERY_FAILED",
        message: "Inventory query failed.",
        details: { status: err.status },
        trace_id: requestId,
      },
    });
    return true;
  }
  return false;
}

function startRead(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext): { token: string; tenantId: string } | null {
  if (!isDbConfigured(env)) {
    json(res, 503, {
      error: {
        code: "DB_NOT_CONFIGURED",
        message: "Inventory database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).",
        trace_id: rc.requestId,
      },
    });
    return null;
  }
  if (!rc.tenantId) {
    json(res, 400, {
      error: { code: "TENANT_CONTEXT_REQUIRED", message: "A tenant context is required for inventory reads.", trace_id: rc.requestId },
    });
    return null;
  }
  const token = getUserToken(req);
  if (!token) {
    json(res, 401, {
      error: { code: "UNAUTHORIZED", message: "A Supabase access token is required for inventory reads.", trace_id: rc.requestId },
    });
    return null;
  }
  return { token, tenantId: rc.tenantId };
}

function badUuid(res: ServerResponse, requestId: string, label: string) {
  json(res, 400, { error: { code: "INVALID_ID", message: `${label} must be a UUID.`, trace_id: requestId } });
}

export function registerInventoryRoutes(add: AddRoute) {
  add("GET", "/api/v1/inventory/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "inventory", status: "scaffold" });
  }, { public: true });

  // Warehouses
  add("GET", "/api/v1/inventory/warehouses", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["q", "branch_id", "is_active", "limit", "cursor"], booleans: ["is_active"], integers: ["limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listWarehouses(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        q: url.searchParams.get("q") || undefined,
        branch_id: url.searchParams.get("branch_id") || undefined,
        is_active: boolParam(url, "is_active"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/warehouses", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required: ["name_ar"], allowed: ["name_ar","name_en","code","branch_id","is_default","allow_negative_stock","is_active"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/warehouses");
  });
  add("PATCH", "/api/v1/inventory/warehouses/:id", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["name_ar","name_en","code","branch_id","is_default","allow_negative_stock","is_active"] } }); if (!v) return;
    return notImplemented(res, "PATCH /api/v1/inventory/warehouses/:id");
  });

  // Stock items
  add("GET", "/api/v1/inventory/stock-items", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["warehouse_id","variant_id","q","low_stock","negative","limit","cursor"], booleans:["low_stock","negative"], integers:["limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listStockItems(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        warehouse_id: url.searchParams.get("warehouse_id") || undefined,
        variant_id: url.searchParams.get("variant_id") || undefined,
        q: url.searchParams.get("q") || undefined,
        low_stock: boolParam(url, "low_stock"),
        negative: boolParam(url, "negative"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("GET", "/api/v1/inventory/stock-items/:variantId/summary", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    if (!UUID_RE.test(params.variantId || "")) return badUuid(res, rc.requestId, "variantId");
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const summary = await getStockSummary(ctx.env, s.token, s.tenantId, params.variantId);
      json(res, 200, { data: summary });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Movements
  add("GET", "/api/v1/inventory/movements", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["warehouse_id","variant_id","type","from","to","limit","cursor"], integers:["limit"], enums: { type:["opening","in","out","adjustment","transfer_in","transfer_out","return_in","return_out","damage","expired","bundle_out","bundle_in"] } } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listMovements(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        warehouse_id: url.searchParams.get("warehouse_id") || undefined,
        variant_id: url.searchParams.get("variant_id") || undefined,
        type: url.searchParams.get("type") || undefined,
        from: url.searchParams.get("from") || undefined,
        to: url.searchParams.get("to") || undefined,
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/movements/opening-balance", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty"], allowed:["warehouse_id","variant_id","batch","unit_id","qty","unit_cost","currency_code","note","occurred_at"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/movements/opening-balance");
  });
  add("POST", "/api/v1/inventory/movements/adjustment", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty_delta_in_base","reason"], allowed:["warehouse_id","variant_id","batch_id","qty_delta_in_base","reason","allow_negative_override","occurred_at","unit_cost","currency_code"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/movements/adjustment");
  });
  add("POST", "/api/v1/inventory/movements/damage-expiry", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty","reason"], allowed:["warehouse_id","variant_id","batch_id","qty","reason","movement_type","occurred_at","unit_id"], enums:{ movement_type:["damage","expired"] } } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/movements/damage-expiry");
  });

  // Transfers
  add("GET", "/api/v1/inventory/transfers", async (req, res, _ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { query: { allowed:["status","warehouse_id","limit","cursor"], integers:["limit"], enums:{ status:["draft","in_transit","completed","cancelled"] } } }); if (!v) return;
    return notImplemented(res, "GET /api/v1/inventory/transfers");
  });
  add("POST", "/api/v1/inventory/transfers", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["from_warehouse_id","to_warehouse_id"], allowed:["from_warehouse_id","to_warehouse_id","reference_no","notes","lines"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/transfers");
  });
  add("POST", "/api/v1/inventory/transfers/:id/submit", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["notes"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/transfers/:id/submit");
  });
  add("POST", "/api/v1/inventory/transfers/:id/complete", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { allowEmpty:true, allowed:["notes","occurred_at"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/transfers/:id/complete");
  });
  add("POST", "/api/v1/inventory/transfers/:id/cancel", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["reason","notes"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/transfers/:id/cancel");
  });

  // Counts
  add("GET", "/api/v1/inventory/counts", async (req, res, _ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { query: { allowed:["warehouse_id","status","limit","cursor"], integers:["limit"], enums:{ status:["draft","in_progress","submitted","approved","cancelled"] } } }); if (!v) return;
    return notImplemented(res, "GET /api/v1/inventory/counts");
  });
  add("POST", "/api/v1/inventory/counts", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["warehouse_id"], allowed:["warehouse_id","notes","counted_at"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/counts");
  });
  add("POST", "/api/v1/inventory/counts/:id/lines", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["items"], allowed:["items"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/counts/:id/lines");
  });
  add("POST", "/api/v1/inventory/counts/:id/submit", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["notes"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/counts/:id/submit");
  });
  add("POST", "/api/v1/inventory/counts/:id/approve", async (req, res, _ctx, _p, rc) => {
    if (!canApproveInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { allowEmpty:true, allowed:["notes","approved_at"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/counts/:id/approve");
  });
  add("POST", "/api/v1/inventory/counts/:id/cancel", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["reason","notes"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/counts/:id/cancel");
  });

  // Batches
  add("GET", "/api/v1/inventory/batches", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed:["warehouse_id","variant_id","expiring_in_days","expired","limit","cursor"], booleans:["expired"], integers:["expiring_in_days","limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listBatches(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        warehouse_id: url.searchParams.get("warehouse_id") || undefined,
        variant_id: url.searchParams.get("variant_id") || undefined,
        expiring_in_days: intParam(url, "expiring_in_days"),
        expired: boolParam(url, "expired"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Opening stock CSV import
  add("POST", "/api/v1/inventory/import/opening-stock/dry-run", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["file_name","csv_text","options"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/import/opening-stock/dry-run");
  });
  add("POST", "/api/v1/inventory/import/opening-stock/commit", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["import_id"], allowed:["import_id","options"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/inventory/import/opening-stock/commit");
  });
}
