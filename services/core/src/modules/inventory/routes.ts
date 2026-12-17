import type { IncomingMessage, ServerResponse } from "node:http";
import { json, notImplemented, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import { listWarehouses, listStockItems, getStockSummary, listMovements, listBatches, createWarehouse, updateWarehouse, postOpeningBalance, postAdjustment, listTransfers, getTransferById, listTransferLines, createTransfer, postTransferComplete, updateTransfer, listInventoryCounts, createInventoryCount, getInventoryCountById, listInventoryCountLines, upsertInventoryCountLines, updateInventoryCount, postInventoryCountApprove, postDamageExpiry, postOpeningStockImportCommit } from "./repository.ts";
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

function startDbAccess(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext, actionLabel: string): { token: string; tenantId: string } | null {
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
      error: { code: "TENANT_CONTEXT_REQUIRED", message: `A tenant context is required for ${actionLabel}.`, trace_id: rc.requestId },
    });
    return null;
  }
  const token = getUserToken(req);
  if (!token) {
    json(res, 401, {
      error: { code: "UNAUTHORIZED", message: `A Supabase access token is required for ${actionLabel}.`, trace_id: rc.requestId },
    });
    return null;
  }
  return { token, tenantId: rc.tenantId };
}
function startRead(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext): { token: string; tenantId: string } | null {
  return startDbAccess(req, res, env, rc, "inventory reads");
}
function startWrite(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext): { token: string; tenantId: string } | null {
  return startDbAccess(req, res, env, rc, "inventory writes");
}


function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { field += '"'; i++; continue; }
      if (ch === '"') { inQuotes = false; continue; }
      field += ch; continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { row.push(field); field = ""; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ""; continue; }
    field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  const clean = rows.filter(r => r.some(c => String(c ?? '').trim() !== ''));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map((h) => String(h || '').trim().replace(/^\uFEFF/, ''));
  const data = clean.slice(1).map((r) => {
    const out: Record<string,string> = {};
    headers.forEach((h, i) => { out[h] = String(r[i] ?? '').trim(); });
    return out;
  });
  return { headers, rows: data };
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
  add("POST", "/api/v1/inventory/warehouses", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["name_ar"], allowed: ["name_ar","name_en","code","branch_id","is_default","allow_negative_stock","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createWarehouse(ctx.env, s.token, { tenant_id: s.tenantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/inventory/warehouses/:id", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "Warehouse id");
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["name_ar","name_en","code","branch_id","is_default","allow_negative_stock","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await updateWarehouse(ctx.env, s.token, s.tenantId, params.id, { ...(v.body || {}) });
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Warehouse not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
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
  add("POST", "/api/v1/inventory/movements/opening-balance", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty"], allowed:["warehouse_id","variant_id","batch_id","unit_id","qty","unit_cost","currency_code","note","occurred_at"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    if (!UUID_RE.test(String(b.warehouse_id || ""))) return badUuid(res, rc.requestId, "warehouse_id");
    if (!UUID_RE.test(String(b.variant_id || ""))) return badUuid(res, rc.requestId, "variant_id");
    if (b.batch_id && !UUID_RE.test(String(b.batch_id))) return badUuid(res, rc.requestId, "batch_id");
    if (b.unit_id && !UUID_RE.test(String(b.unit_id))) return badUuid(res, rc.requestId, "unit_id");
    const qty = Number(b.qty);
    if (!Number.isFinite(qty) || qty <= 0) { json(res, 400, { error: { code: "VALIDATION_ERROR", message: "qty must be > 0", trace_id: rc.requestId } }); return; }
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postOpeningBalance(ctx.env, s.token, {
        tenant_id: s.tenantId,
        warehouse_id: b.warehouse_id,
        variant_id: b.variant_id,
        batch_id: b.batch_id ?? null,
        unit_id: b.unit_id ?? null,
        qty,
        unit_cost: b.unit_cost === undefined || b.unit_cost === null || b.unit_cost === "" ? null : Number(b.unit_cost),
        currency_code: b.currency_code ?? null,
        note: b.note ?? null,
        occurred_at: b.occurred_at ?? null,
        idempotency_key: idempotencyKey,
      });
      json(res, 201, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/movements/adjustment", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty_delta_in_base","reason"], allowed:["warehouse_id","variant_id","batch_id","qty_delta_in_base","reason","allow_negative_override","occurred_at","unit_cost","currency_code"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    if (!UUID_RE.test(String(b.warehouse_id || ""))) return badUuid(res, rc.requestId, "warehouse_id");
    if (!UUID_RE.test(String(b.variant_id || ""))) return badUuid(res, rc.requestId, "variant_id");
    if (b.batch_id && !UUID_RE.test(String(b.batch_id))) return badUuid(res, rc.requestId, "batch_id");
    const qtyDelta = Number(b.qty_delta_in_base);
    if (!Number.isFinite(qtyDelta) || qtyDelta === 0) { json(res, 400, { error: { code: "VALIDATION_ERROR", message: "qty_delta_in_base must be a non-zero number", trace_id: rc.requestId } }); return; }
    const reason = String(b.reason || "").trim();
    if (!reason) { json(res, 400, { error: { code: "VALIDATION_ERROR", message: "reason is required", trace_id: rc.requestId } }); return; }
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postAdjustment(ctx.env, s.token, {
        tenant_id: s.tenantId,
        warehouse_id: b.warehouse_id,
        variant_id: b.variant_id,
        batch_id: b.batch_id ?? null,
        qty_delta_in_base: qtyDelta,
        reason,
        allow_negative_override: Boolean(b.allow_negative_override),
        occurred_at: b.occurred_at ?? null,
        unit_cost: b.unit_cost === undefined || b.unit_cost === null || b.unit_cost === "" ? null : Number(b.unit_cost),
        currency_code: b.currency_code ?? null,
        idempotency_key: idempotencyKey,
      });
      json(res, 201, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/movements/damage-expiry", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","variant_id","qty","reason"], allowed:["warehouse_id","variant_id","batch_id","qty","reason","movement_type","occurred_at","unit_id"], enums:{ movement_type:["damage","expired"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    if (!UUID_RE.test(String(b.warehouse_id || ""))) return badUuid(res, rc.requestId, "warehouse_id");
    if (!UUID_RE.test(String(b.variant_id || ""))) return badUuid(res, rc.requestId, "variant_id");
    if (b.batch_id && !UUID_RE.test(String(b.batch_id))) return badUuid(res, rc.requestId, "batch_id");
    const qty = Number(b.qty);
    if (!Number.isFinite(qty) || qty <= 0) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"qty must be > 0", trace_id: rc.requestId } }); return; }
    const reason = String(b.reason || "").trim();
    if (!reason) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"reason is required", trace_id: rc.requestId } }); return; }
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postDamageExpiry(ctx.env, s.token, {
        tenant_id: s.tenantId,
        warehouse_id: b.warehouse_id,
        variant_id: b.variant_id,
        batch_id: b.batch_id ?? null,
        qty,
        reason,
        movement_type: b.movement_type === "expired" ? "expired" : "damage",
        occurred_at: b.occurred_at ?? null,
        idempotency_key: idempotencyKey,
      });
      json(res, 201, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Transfers
  add("GET", "/api/v1/inventory/transfers", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed:["status","warehouse_id","limit","cursor"], integers:["limit"], enums:{ status:["draft","in_transit","completed","cancelled"] } } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listTransfers(ctx.env, s.token, s.tenantId, {
        limit, offset,
        status: url.searchParams.get("status") || undefined,
        warehouse_id: url.searchParams.get("warehouse_id") || undefined,
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("GET", "/api/v1/inventory/transfers/:id", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "transfer id");
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const transfer = await getTransferById(ctx.env, s.token, s.tenantId, params.id);
      if (!transfer) { json(res, 404, { error: { code: "NOT_FOUND", message: "Transfer not found.", trace_id: rc.requestId } }); return; }
      const lines = await listTransferLines(ctx.env, s.token, s.tenantId, params.id);
      json(res, 200, { data: { ...(transfer as any), lines } });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/transfers", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required:["from_warehouse_id","to_warehouse_id"], allowed:["from_warehouse_id","to_warehouse_id","reference_no","notes","lines"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    if (!UUID_RE.test(String(b.from_warehouse_id || ""))) return badUuid(res, rc.requestId, "from_warehouse_id");
    if (!UUID_RE.test(String(b.to_warehouse_id || ""))) return badUuid(res, rc.requestId, "to_warehouse_id");
    if (String(b.from_warehouse_id) === String(b.to_warehouse_id)) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"from_warehouse_id and to_warehouse_id must differ", trace_id: rc.requestId } }); return; }
    const lines = Array.isArray(b.lines) ? b.lines : [];
    if (lines.length === 0) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"lines is required (at least one line)", trace_id: rc.requestId } }); return; }
    for (const [i, line] of lines.entries()) {
      if (!line || typeof line !== 'object') { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`lines[${i}] must be an object`, trace_id: rc.requestId } }); return; }
      const l:any = line;
      if (!UUID_RE.test(String(l.variant_id || ""))) return badUuid(res, rc.requestId, `lines[${i}].variant_id`);
      if (l.batch_id && !UUID_RE.test(String(l.batch_id))) return badUuid(res, rc.requestId, `lines[${i}].batch_id`);
      if (l.unit_id && !UUID_RE.test(String(l.unit_id))) return badUuid(res, rc.requestId, `lines[${i}].unit_id`);
      const qty = Number(l.qty);
      if (!Number.isFinite(qty) || qty <= 0) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`lines[${i}].qty must be > 0`, trace_id: rc.requestId } }); return; }
      if (l.qty_in_base !== undefined && (!Number.isFinite(Number(l.qty_in_base)) || Number(l.qty_in_base) <= 0)) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`lines[${i}].qty_in_base must be > 0`, trace_id: rc.requestId } }); return; }
    }
    try {
      const data = await createTransfer<any>(ctx.env, s.token, {
        tenant_id: s.tenantId,
        from_warehouse_id: b.from_warehouse_id,
        to_warehouse_id: b.to_warehouse_id,
        reference_no: b.reference_no ?? null,
        notes: b.notes ?? null,
        status: "draft",
        lines: lines.map((l:any) => ({
          variant_id: l.variant_id,
          batch_id: l.batch_id ?? null,
          unit_id: l.unit_id ?? null,
          qty: Number(l.qty),
          qty_in_base: l.qty_in_base === undefined ? Number(l.qty) : Number(l.qty_in_base),
        })),
      });
      json(res, 201, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/transfers/:id/submit", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "transfer id");
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["notes"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const existing = await getTransferById<any>(ctx.env, s.token, s.tenantId, params.id);
      if (!existing) { json(res, 404, { error: { code:"NOT_FOUND", message:"Transfer not found.", trace_id: rc.requestId } }); return; }
      if (existing.status === "completed" || existing.status === "cancelled") { json(res, 409, { error: { code:"INVALID_STATE", message:`Transfer cannot be submitted from status ${existing.status}.`, trace_id: rc.requestId } }); return; }
      const b = (v.body || {}) as any;
      const row = await updateTransfer(ctx.env, s.token, s.tenantId, params.id, { status: "in_transit", ...(b.notes !== undefined ? { notes: b.notes } : {}) });
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/transfers/:id/complete", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "transfer id");
    const v = await validateRequest(req, res, { idempotency: true, body: { allowEmpty:true, allowed:["notes","occurred_at"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postTransferComplete(ctx.env, s.token, {
        tenant_id: s.tenantId,
        transfer_id: params.id,
        occurred_at: b.occurred_at ?? null,
        notes: b.notes ?? null,
        idempotency_key: idempotencyKey,
      });
      json(res, 200, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/transfers/:id/cancel", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "transfer id");
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["reason","notes"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const existing = await getTransferById<any>(ctx.env, s.token, s.tenantId, params.id);
      if (!existing) { json(res, 404, { error: { code:"NOT_FOUND", message:"Transfer not found.", trace_id: rc.requestId } }); return; }
      if (existing.status === "completed") { json(res, 409, { error: { code:"INVALID_STATE", message:"Completed transfer cannot be cancelled.", trace_id: rc.requestId } }); return; }
      if (existing.status === "cancelled") { json(res, 200, { data: existing }); return; }
      const b = (v.body || {}) as any;
      const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
      const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : (reason ? [existing.notes, `cancel: ${reason}`].filter(Boolean).join(" | ") : existing.notes ?? null);
      const row = await updateTransfer(ctx.env, s.token, s.tenantId, params.id, { status: "cancelled", notes });
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Counts
  add("GET", "/api/v1/inventory/counts", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed:["warehouse_id","status","limit","cursor"], integers:["limit"], enums:{ status:["draft","in_progress","submitted","approved","cancelled"] } } }); if (!v) return;
    const sctx = startRead(req, res, ctx.env, rc); if (!sctx) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listInventoryCounts(ctx.env, sctx.token, sctx.tenantId, { limit, offset, warehouse_id: url.searchParams.get("warehouse_id") || undefined, status: url.searchParams.get("status") || undefined });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("GET", "/api/v1/inventory/counts/:id", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "count id");
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    const sctx = startRead(req, res, ctx.env, rc); if (!sctx) return;
    try {
      const count = await getInventoryCountById(ctx.env, sctx.token, sctx.tenantId, params.id);
      if (!count) { json(res, 404, { error: { code:"NOT_FOUND", message:"Inventory count not found.", trace_id: rc.requestId } }); return; }
      const lines = await listInventoryCountLines(ctx.env, sctx.token, sctx.tenantId, params.id);
      json(res, 200, { data: { ...(count as any), lines } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("POST", "/api/v1/inventory/counts", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required:["warehouse_id"], allowed:["warehouse_id","notes","counted_at"] } }); if (!v) return;
    const sctx = startWrite(req, res, ctx.env, rc); if (!sctx) return;
    const b = (v.body || {}) as any;
    if (!UUID_RE.test(String(b.warehouse_id || ""))) return badUuid(res, rc.requestId, "warehouse_id");
    try {
      const row = await createInventoryCount(ctx.env, sctx.token, { tenant_id: sctx.tenantId, warehouse_id: b.warehouse_id, counted_at: b.counted_at ?? null, notes: b.notes ?? null, status: "draft" });
      json(res, 201, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("POST", "/api/v1/inventory/counts/:id/lines", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "count id");
    const v = await validateRequest(req, res, { body: { required:["items"], allowed:["items"] } }); if (!v) return;
    const sctx = startWrite(req, res, ctx.env, rc); if (!sctx) return;
    const b = (v.body || {}) as any;
    const items = Array.isArray(b.items) ? b.items : [];
    if (!items.length) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"items is required", trace_id: rc.requestId } }); return; }
    try {
      const count = await getInventoryCountById<any>(ctx.env, sctx.token, sctx.tenantId, params.id);
      if (!count) { json(res, 404, { error: { code:"NOT_FOUND", message:"Inventory count not found.", trace_id: rc.requestId } }); return; }
      if (["approved","cancelled"].includes(String(count.status))) { json(res, 409, { error: { code:"INVALID_STATE", message:`Count cannot be edited in status ${count.status}.`, trace_id: rc.requestId } }); return; }
      const payload = items.map((it:any) => {
        if (!UUID_RE.test(String(it?.variant_id || ""))) throw Object.assign(new Error("bad variant"), { badVariant: true, value: it?.variant_id });
        const expected = it.expected_qty === "" || it.expected_qty === undefined || it.expected_qty === null ? 0 : Number(it.expected_qty);
        const counted = it.counted_qty === "" || it.counted_qty === undefined || it.counted_qty === null ? null : Number(it.counted_qty);
        const diff = it.difference_qty !== undefined && it.difference_qty !== null && it.difference_qty !== "" ? Number(it.difference_qty) : (counted === null ? null : counted - expected);
        return { tenant_id: sctx.tenantId, count_id: params.id, variant_id: it.variant_id, batch_id: it.batch_id ?? null, expected_qty: expected, counted_qty: counted, difference_qty: diff, unit_id: it.unit_id ?? null, note: it.note ?? null };
      });
      const rows = await upsertInventoryCountLines(ctx.env, sctx.token, payload);
      if (String(count.status) === "draft") await updateInventoryCount(ctx.env, sctx.token, sctx.tenantId, params.id, { status: "in_progress" });
      json(res, 200, { data: rows, meta: { count: rows.length } });
    } catch (err: any) {
      if (err?.badVariant) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"Each item.variant_id must be a UUID", trace_id: rc.requestId } }); return; }
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/inventory/counts/:id/submit", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "count id");
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["notes"] } }); if (!v) return;
    const sctx = startWrite(req, res, ctx.env, rc); if (!sctx) return;
    try {
      const existing = await getInventoryCountById<any>(ctx.env, sctx.token, sctx.tenantId, params.id);
      if (!existing) { json(res, 404, { error: { code:"NOT_FOUND", message:"Inventory count not found.", trace_id: rc.requestId } }); return; }
      if (["approved","cancelled"].includes(String(existing.status))) { json(res, 409, { error: { code:"INVALID_STATE", message:`Count cannot be submitted from status ${existing.status}.`, trace_id: rc.requestId } }); return; }
      const b = (v.body || {}) as any;
      const row = await updateInventoryCount(ctx.env, sctx.token, sctx.tenantId, params.id, { status: "submitted", ...(b.notes !== undefined ? { notes: b.notes } : {}) });
      json(res, 200, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("POST", "/api/v1/inventory/counts/:id/approve", async (req, res, ctx, params, rc) => {
    if (!canApproveInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "count id");
    const v = await validateRequest(req, res, { idempotency: true, body: { allowEmpty:true, allowed:["notes","approved_at"] } }); if (!v) return;
    const sctx = startWrite(req, res, ctx.env, rc); if (!sctx) return;
    const b = (v.body || {}) as any;
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postInventoryCountApprove(ctx.env, sctx.token, { tenant_id: sctx.tenantId, count_id: params.id, notes: b.notes ?? null, approved_at: b.approved_at ?? null, idempotency_key: idempotencyKey });
      json(res, 200, { data });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("POST", "/api/v1/inventory/counts/:id/cancel", async (req, res, ctx, params, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) return badUuid(res, rc.requestId, "count id");
    const v = await validateRequest(req, res, { body: { allowEmpty:true, allowed:["reason","notes"] } }); if (!v) return;
    const sctx = startWrite(req, res, ctx.env, rc); if (!sctx) return;
    try {
      const existing = await getInventoryCountById<any>(ctx.env, sctx.token, sctx.tenantId, params.id);
      if (!existing) { json(res, 404, { error: { code:"NOT_FOUND", message:"Inventory count not found.", trace_id: rc.requestId } }); return; }
      if (String(existing.status) === "approved") { json(res, 409, { error: { code:"INVALID_STATE", message:"Approved count cannot be cancelled.", trace_id: rc.requestId } }); return; }
      if (String(existing.status) === "cancelled") { json(res, 200, { data: existing }); return; }
      const b = (v.body || {}) as any;
      const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
      const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : (reason ? [existing.notes, `cancel: ${reason}`].filter(Boolean).join(" | ") : (existing.notes ?? null));
      const row = await updateInventoryCount(ctx.env, sctx.token, sctx.tenantId, params.id, { status: "cancelled", notes });
      json(res, 200, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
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

  // Opening stock CSV import (MVP)
  add("POST", "/api/v1/inventory/import/opening-stock/dry-run", async (req, res, _ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["file_name","csv_text","options"] } }); if (!v) return;
    const b = (v.body || {}) as any;
    const csvText = String(b.csv_text || "");
    if (!csvText.trim()) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"csv_text is required", trace_id: rc.requestId } }); return; }
    const parsed = parseCsv(csvText);
    if (!parsed.headers.length) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"CSV header row is required", trace_id: rc.requestId } }); return; }
    const required = ["variant_id","qty"];
    const missing = required.filter((h) => !parsed.headers.includes(h));
    if (missing.length) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`Missing required CSV columns: ${missing.join(", ")}. (Web-admin supports sku/barcode mapping; API dry-run currently requires resolved variant_id.)`, details:{ required, found: parsed.headers }, trace_id: rc.requestId } }); return; }
    const rows: any[] = [];
    const errors: any[] = [];
    parsed.rows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const variant_id = String(r.variant_id || "").trim();
      const qty = Number(String(r.qty || "").trim());
      const unit_cost_raw = String(r.unit_cost ?? "").trim();
      const unit_cost = unit_cost_raw === "" ? null : Number(unit_cost_raw);
      const batch_id = String(r.batch_id ?? "").trim() || null;
      const warehouse_id = String(r.warehouse_id ?? "").trim() || null;
      const note = String(r.note ?? "").trim() || null;
      if (!UUID_RE.test(variant_id)) errors.push({ row: rowNum, field: "variant_id", message: "variant_id must be UUID" });
      if (!Number.isFinite(qty) || qty <= 0) errors.push({ row: rowNum, field: "qty", message: "qty must be > 0" });
      if (unit_cost !== null && (!Number.isFinite(unit_cost) || unit_cost < 0)) errors.push({ row: rowNum, field: "unit_cost", message: "unit_cost must be >= 0" });
      if (batch_id && !UUID_RE.test(batch_id)) errors.push({ row: rowNum, field: "batch_id", message: "batch_id must be UUID" });
      if (warehouse_id && !UUID_RE.test(warehouse_id)) errors.push({ row: rowNum, field: "warehouse_id", message: "warehouse_id must be UUID" });
      rows.push({ row: rowNum, variant_id, qty, unit_cost, batch_id, warehouse_id, note });
    });
    json(res, 200, { data: { file_name: b.file_name ?? null, total_rows: rows.length, valid_rows: rows.length - new Set(errors.map(e=>e.row)).size, error_count: errors.length, errors: errors.slice(0, 200), preview: rows.slice(0, 50), rows } });
  });
  add("POST", "/api/v1/inventory/import/opening-stock/commit", async (req, res, ctx, _p, rc) => {
    if (!canManageInventory(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { idempotency: true, body: { required:["warehouse_id","rows"], allowed:["import_id","warehouse_id","rows","options"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const b = (v.body || {}) as any;
    const warehouseId = String(b.warehouse_id || "");
    if (!UUID_RE.test(warehouseId)) return badUuid(res, rc.requestId, "warehouse_id");
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"rows is required (use dry-run result.rows)", trace_id: rc.requestId } }); return; }
    for (const [i, r] of rows.entries()) {
      if (!UUID_RE.test(String(r?.variant_id || ""))) return badUuid(res, rc.requestId, `rows[${i}].variant_id`);
      const qty = Number(r?.qty);
      if (!Number.isFinite(qty) || qty <= 0) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`rows[${i}].qty must be > 0`, trace_id: rc.requestId } }); return; }
      if (r?.batch_id && !UUID_RE.test(String(r.batch_id))) return badUuid(res, rc.requestId, `rows[${i}].batch_id`);
      if (r?.warehouse_id !== undefined && r?.warehouse_id !== null && String(r.warehouse_id).trim() !== "") {
        const rowWh = String(r.warehouse_id).trim();
        if (!UUID_RE.test(rowWh)) return badUuid(res, rc.requestId, `rows[${i}].warehouse_id`);
        if (rowWh !== warehouseId) {
          json(res, 400, { error: { code:"VALIDATION_ERROR", message:`rows[${i}].warehouse_id must match request warehouse_id (multi-warehouse import not supported in this MVP commit)`, trace_id: rc.requestId } });
          return;
        }
      }
      if (r?.unit_cost !== undefined && r?.unit_cost !== null && r?.unit_cost !== "" && (!Number.isFinite(Number(r.unit_cost)) || Number(r.unit_cost) < 0)) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:`rows[${i}].unit_cost must be >= 0`, trace_id: rc.requestId } }); return; }
    }
    const idempotencyKey = (req.headers["idempotency-key"] as string | undefined)?.trim() || "";
    try {
      const data = await postOpeningStockImportCommit(ctx.env, s.token, {
        tenant_id: s.tenantId,
        warehouse_id: warehouseId,
        rows: rows.map((r:any) => ({ variant_id: r.variant_id, qty: Number(r.qty), unit_cost: r.unit_cost === undefined || r.unit_cost === null || r.unit_cost === "" ? null : Number(r.unit_cost), batch_id: r.batch_id ?? null, note: r.note ?? null })),
        idempotency_key: idempotencyKey,
      });
      json(res, 200, { data });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
}
