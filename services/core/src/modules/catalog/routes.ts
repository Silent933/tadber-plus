import type { IncomingMessage, ServerResponse } from "node:http";
import { json, notImplemented, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import { listCategories, listProducts, getProductById, listUnits, listPriceLists, createCategory, updateCategory, createUnit, updateUnit, createPriceList, updatePriceList, createProduct, updateProduct, createVariant, updateVariant, listVariantBarcodes, createVariantBarcode, deleteVariantBarcode, listVariantPrices, createVariantPrice, updateVariantPrice, listProductUnitConversions, upsertProductUnitConversion } from "./repository.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canRead, canManageCatalog, canImportCatalog } from "../../auth/rbac.ts";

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

function handleReadError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, {
      error: {
        code: "DB_NOT_CONFIGURED",
        message: "Catalog database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).",
        trace_id: requestId,
      },
    });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, {
      error: {
        code: "DB_QUERY_FAILED",
        message: "Catalog query failed.",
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
        message: "Catalog database is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).",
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
  return startDbAccess(req, res, env, rc, "catalog reads");
}
function startWrite(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext): { token: string; tenantId: string } | null {
  return startDbAccess(req, res, env, rc, "catalog writes");
}

export function registerCatalogRoutes(add: AddRoute) {
  add("GET", "/api/v1/catalog/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "catalog", status: "scaffold" });
  }, { public: true });

  // Categories
  add("GET", "/api/v1/catalog/categories", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["parent_id", "q", "is_active", "limit", "cursor"], booleans: ["is_active"], integers: ["limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listCategories(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        parent_id: url.searchParams.get("parent_id") || undefined,
        q: url.searchParams.get("q") || undefined,
        is_active: boolParam(url, "is_active"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/catalog/categories", async (req, res, ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["name_ar"], allowed: ["name_ar", "name_en", "parent_id", "sort_order", "is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createCategory(ctx.env, s.token, { tenant_id: s.tenantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/catalog/categories/:id", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "Category id must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["name_ar", "name_en", "parent_id", "sort_order", "is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await updateCategory(ctx.env, s.token, s.tenantId, params.id, { ...(v.body || {}) });
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Category not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Products / variants
  add("GET", "/api/v1/catalog/products", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["q","category_id","type","is_active","barcode","sku","limit","cursor"], booleans:["is_active"], integers:["limit"], enums:{ type:["product","service","bundle"] } } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listProducts(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        q: url.searchParams.get("q") || undefined,
        category_id: url.searchParams.get("category_id") || undefined,
        type: url.searchParams.get("type") || undefined,
        is_active: boolParam(url, "is_active"),
        barcode: url.searchParams.get("barcode") || undefined,
        sku: url.searchParams.get("sku") || undefined,
      });
      const next_offset = result.total !== null && offset + limit < result.total ? offset + limit : null;
      json(res, 200, { data: result.rows, meta: { total: result.total, limit, offset, next_offset } });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/catalog/products", async (req, res, ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required: ["name_ar", "type"], allowed: ["type","name_ar","name_en","description","category_id","has_variants","track_stock","track_batches","is_expirable","base_unit_id","default_cost_method","allow_negative_stock","is_active"], enums: { type:["product","service","bundle"], default_cost_method:["average","last"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createProduct(ctx.env, s.token, { tenant_id: s.tenantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("GET", "/api/v1/catalog/products/:id", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    if (!UUID_RE.test(params.id || "")) {
      json(res, 400, { error: { code: "INVALID_ID", message: "Product id must be a UUID.", trace_id: rc.requestId } });
      return;
    }
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await getProductById(ctx.env, s.token, s.tenantId, params.id);
      if (!row) {
        json(res, 404, { error: { code: "NOT_FOUND", message: "Product not found.", trace_id: rc.requestId } });
        return;
      }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/catalog/products/:id", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "Product id must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["type","name_ar","name_en","description","category_id","has_variants","track_stock","track_batches","is_expirable","base_unit_id","default_cost_method","allow_negative_stock","is_active"], enums: { type:["product","service","bundle"], default_cost_method:["average","last"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await updateProduct(ctx.env, s.token, s.tenantId, params.id, { ...(v.body || {}) });
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Product not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/catalog/products/:productId/variants", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.productId || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "productId must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["sku","name_ar","name_en","attributes","barcode_primary","cost_method","min_stock_qty","is_active"], enums: { cost_method:["average","last"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const payload = { tenant_id: s.tenantId, product_id: params.productId, ...(v.body || {}) };
      // Map API field name 'attributes' -> DB column 'attributes_json'
      if (payload.attributes !== undefined) { (payload as any).attributes_json = payload.attributes; delete (payload as any).attributes; }
      const row = await createVariant(ctx.env, s.token, payload);
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/catalog/variants/:id", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "Variant id must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty: false, allowed: ["sku","name_ar","name_en","attributes","barcode_primary","cost_method","min_stock_qty","is_active"], enums: { cost_method:["average","last"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const payload = { ...(v.body || {}) };
      if ((payload as any).attributes !== undefined) { (payload as any).attributes_json = (payload as any).attributes; delete (payload as any).attributes; }
      const row = await updateVariant(ctx.env, s.token, s.tenantId, params.id, payload);
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Variant not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });

  // Barcodes
  add("GET", "/api/v1/catalog/variants/:variantId/barcodes", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    if (!UUID_RE.test(params.variantId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"variantId must be a UUID.", trace_id: rc.requestId } }); return; }
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const result = await listVariantBarcodes(ctx.env, s.token, s.tenantId, params.variantId);
      json(res, 200, { data: result.rows, meta: { total: result.total } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("POST", "/api/v1/catalog/variants/:variantId/barcodes", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.variantId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"variantId must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { required:["barcode"], allowed:["barcode","barcode_type","unit_id","is_primary"], enums:{ barcode_type:["standard","scale_weight","scale_price"] } } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createVariantBarcode(ctx.env, s.token, { tenant_id: s.tenantId, variant_id: params.variantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("DELETE", "/api/v1/catalog/variants/:variantId/barcodes/:barcodeId", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.variantId || "") || !UUID_RE.test(params.barcodeId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"variantId/barcodeId must be UUIDs.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await deleteVariantBarcode(ctx.env, s.token, s.tenantId, params.variantId, params.barcodeId);
      if (!row) { json(res, 404, { error: { code:"NOT_FOUND", message:"Barcode not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  // Units / conversions
  add("GET", "/api/v1/catalog/units", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["q","is_active","limit","cursor"], booleans:["is_active"], integers:["limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listUnits(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        q: url.searchParams.get("q") || undefined,
        is_active: boolParam(url, "is_active"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/catalog/units", async (req, res, ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required:["name_ar"], allowed:["name_ar","name_en","code","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createUnit(ctx.env, s.token, { tenant_id: s.tenantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/catalog/units/:id", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "Unit id must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["name_ar","name_en","code","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await updateUnit(ctx.env, s.token, s.tenantId, params.id, { ...(v.body || {}) });
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Unit not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("GET", "/api/v1/catalog/products/:productId/unit-conversions", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    if (!UUID_RE.test(params.productId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"productId must be a UUID.", trace_id: rc.requestId } }); return; }
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const result = await listProductUnitConversions(ctx.env, s.token, s.tenantId, params.productId);
      json(res, 200, { data: result.rows, meta: { total: result.total } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("PUT", "/api/v1/catalog/products/:productId/unit-conversions", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.productId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"productId must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { required:["items"], allowed:["items"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const items = Array.isArray(v.body?.items) ? (v.body?.items as any[]) : null;
    if (!items) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"items must be an array.", trace_id: rc.requestId } }); return; }
    try {
      const out: unknown[] = [];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const payload = { tenant_id: s.tenantId, product_id: params.productId, ...(item as Record<string, unknown>) };
        const row = await upsertProductUnitConversion(ctx.env, s.token, payload);
        if (row) out.push(row);
      }
      json(res, 200, { data: out, meta: { count: out.length } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  // Price lists / prices
  add("GET", "/api/v1/catalog/price-lists", async (req, res, ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["q","is_active","limit","cursor"], booleans:["is_active"], integers:["limit"] } }); if (!v) return;
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const { limit, offset } = paging(url);
      const result = await listPriceLists(ctx.env, s.token, s.tenantId, {
        limit,
        offset,
        q: url.searchParams.get("q") || undefined,
        is_active: boolParam(url, "is_active"),
      });
      json(res, 200, { data: result.rows, meta: result.meta });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("POST", "/api/v1/catalog/price-lists", async (req, res, ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { required:["name_ar"], allowed:["name_ar","name_en","is_default","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await createPriceList(ctx.env, s.token, { tenant_id: s.tenantId, ...(v.body || {}) });
      json(res, 201, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("PATCH", "/api/v1/catalog/price-lists/:id", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.id || "")) { json(res, 400, { error: { code: "INVALID_ID", message: "Price list id must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["name_ar","name_en","is_default","is_active"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    try {
      const row = await updatePriceList(ctx.env, s.token, s.tenantId, params.id, { ...(v.body || {}) });
      if (!row) { json(res, 404, { error: { code: "NOT_FOUND", message: "Price list not found.", trace_id: rc.requestId } }); return; }
      json(res, 200, { data: row });
    } catch (err) {
      if (!handleReadError(res, err, rc.requestId)) throw err;
    }
  });
  add("GET", "/api/v1/catalog/variants/:variantId/prices", async (req, res, ctx, params, rc) => {
    if (!canRead(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const url = getRequestUrl(req);
    const v = await validateRequest(req, res, { query: { allowed: ["price_list_id"] } }); if (!v) return;
    if (!UUID_RE.test(params.variantId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"variantId must be a UUID.", trace_id: rc.requestId } }); return; }
    const s = startRead(req, res, ctx.env, rc); if (!s) return;
    try {
      const result = await listVariantPrices(ctx.env, s.token, s.tenantId, params.variantId, url.searchParams.get("price_list_id") || undefined);
      json(res, 200, { data: result.rows, meta: { total: result.total } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });
  add("PUT", "/api/v1/catalog/variants/:variantId/prices", async (req, res, ctx, params, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    if (!UUID_RE.test(params.variantId || "")) { json(res, 400, { error: { code:"INVALID_ID", message:"variantId must be a UUID.", trace_id: rc.requestId } }); return; }
    const v = await validateRequest(req, res, { body: { required:["items"], allowed:["items"] } }); if (!v) return;
    const s = startWrite(req, res, ctx.env, rc); if (!s) return;
    const items = Array.isArray(v.body?.items) ? (v.body?.items as any[]) : null;
    if (!items) { json(res, 400, { error: { code:"VALIDATION_ERROR", message:"items must be an array.", trace_id: rc.requestId } }); return; }
    try {
      const out: unknown[] = [];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const payload = { tenant_id: s.tenantId, variant_id: params.variantId, ...(item as Record<string, unknown>) };
        if ((payload as any).id) {
          const id = String((payload as any).id);
          delete (payload as any).id;
          const row = await updateVariantPrice(ctx.env, s.token, s.tenantId, id, payload);
          if (row) out.push(row);
        } else {
          const row = await createVariantPrice(ctx.env, s.token, payload);
          if (row) out.push(row);
        }
      }
      json(res, 200, { data: out, meta: { count: out.length } });
    } catch (err) { if (!handleReadError(res, err, rc.requestId)) throw err; }
  });

  // Images
  add("POST", "/api/v1/catalog/products/:productId/images", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["storage_path"], allowed:["storage_path","public_url","variant_id","alt_text","sort_order","is_primary"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/catalog/products/:productId/images");
  });
  add("PATCH", "/api/v1/catalog/product-images/:id", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["storage_path","public_url","variant_id","alt_text","sort_order","is_primary"] } }); if (!v) return;
    return notImplemented(res, "PATCH /api/v1/catalog/product-images/:id");
  });
  add("DELETE", "/api/v1/catalog/product-images/:id", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    return notImplemented(res, "DELETE /api/v1/catalog/product-images/:id");
  });

  // Bundles
  add("GET", "/api/v1/catalog/products/:productId/bundle", async (req, res, _ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { query: { allowed: [] } }); if (!v) return;
    return notImplemented(res, "GET /api/v1/catalog/products/:productId/bundle");
  });
  add("PUT", "/api/v1/catalog/products/:productId/bundle", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["items"], allowed:["bundle_variant_id","pricing_mode","items","is_active"], enums:{ pricing_mode:["sum_components","fixed_bundle_price"] } } }); if (!v) return;
    return notImplemented(res, "PUT /api/v1/catalog/products/:productId/bundle");
  });

  // Scale barcode rules
  add("GET", "/api/v1/catalog/scale-barcode-rules", async (req, res, _ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { query: { allowed: ["q","is_active"], booleans:["is_active"] } }); if (!v) return;
    return notImplemented(res, "GET /api/v1/catalog/scale-barcode-rules");
  });
  add("POST", "/api/v1/catalog/scale-barcode-rules", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["name_ar","prefix"], allowed:["name_ar","name_en","prefix","barcode_length","mode","item_code_start","item_code_length","value_start","value_length","value_decimals","checksum_mode","is_active"], enums:{ mode:["weight","price"], checksum_mode:["none","mod10"] } } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/catalog/scale-barcode-rules");
  });
  add("PATCH", "/api/v1/catalog/scale-barcode-rules/:id", async (req, res, _ctx, _p, rc) => {
    if (!canManageCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["name_ar","name_en","prefix","barcode_length","mode","item_code_start","item_code_length","value_start","value_length","value_decimals","checksum_mode","is_active"], enums:{ mode:["weight","price"], checksum_mode:["none","mod10"] } } }); if (!v) return;
    return notImplemented(res, "PATCH /api/v1/catalog/scale-barcode-rules/:id");
  });
  add("POST", "/api/v1/catalog/scale-barcode-rules/decode", async (req, res, _ctx, _p, rc) => {
    if (!canRead(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["barcode"], allowed:["barcode","rule_id"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/catalog/scale-barcode-rules/decode");
  });

  // CSV imports
  add("POST", "/api/v1/catalog/import/products/dry-run", async (req, res, _ctx, _p, rc) => {
    if (!canImportCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { allowEmpty:false, allowed:["file_name","csv_text","options"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/catalog/import/products/dry-run");
  });
  add("POST", "/api/v1/catalog/import/products/commit", async (req, res, _ctx, _p, rc) => {
    if (!canImportCatalog(rc)) return forbidden(res);
    const v = await validateRequest(req, res, { body: { required:["import_id"], allowed:["import_id","options"] } }); if (!v) return;
    return notImplemented(res, "POST /api/v1/catalog/import/products/commit");
  });
}
