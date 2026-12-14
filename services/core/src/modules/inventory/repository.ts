import type { AppEnv } from "../../config/env.ts";
import { restSelect } from "../../db/supabase-rest.ts";

export type PageParams = { limit: number; offset: number };
export type PageResult<T> = { rows: T[]; meta: { total: number | null; limit: number; offset: number; next_offset: number | null } };

const WAREHOUSE_SELECT = "id,tenant_id,branch_id,name_ar,name_en,code,is_default,allow_negative_stock,is_active,created_at,updated_at";
const STOCK_ITEM_SELECT = "id,tenant_id,warehouse_id,variant_id,on_hand_qty,reserved_qty,avg_cost,last_cost,min_qty,currency_code,updated_at";
const MOVEMENT_SELECT = "id,tenant_id,warehouse_id,variant_id,batch_id,movement_type,qty_in_base,unit_cost,currency_code,reference_type,reference_id,reason,allow_negative_override,actor_user_id,occurred_at,created_at";
const BATCH_SELECT = "id,tenant_id,variant_id,warehouse_id,batch_no,expiry_date,manufacture_date,received_at,qty_on_hand,qty_reserved,unit_cost,currency_code,is_active,created_at,updated_at";

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

function ilikeOr(fields: string[], q: string): string {
  const esc = q.replace(/[%*(),.]/g, " ").trim();
  const v = esc || q;
  return "(" + fields.map((f) => `${f}.ilike.*${v}*`).join(",") + ")";
}

export async function listWarehouses<T = unknown>(env: AppEnv, token: string, tenantId: string, q: PageParams & { q?: string; branch_id?: string; is_active?: boolean }): Promise<PageResult<T>> {
  const params: Record<string, string | number | boolean | undefined> = {
    select: WAREHOUSE_SELECT,
    tenant_id: "eq." + tenantId,
    order: "is_default.desc,name_ar.asc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.branch_id) params.branch_id = "eq." + q.branch_id;
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.q) params.or = ilikeOr(["name_ar", "name_en", "code"], q.q);

  const result = await restSelect<T>(env, token, "warehouses", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

async function resolveVariantIdsByProductSearch(env: AppEnv, token: string, tenantId: string, q: string): Promise<string[]> {
  // Best-effort helper for stock-items?q=... (matches variant sku/name or product name)
  const byVariant = await restSelect<{ id: string }>(env, token, "product_variants", {
    select: "id",
    tenant_id: "eq." + tenantId,
    or: ilikeOr(["sku", "name_ar", "name_en", "barcode_primary"], q),
    limit: 100,
  });
  const ids = new Set(byVariant.rows.map((r) => r.id));
  const products = await restSelect<{ id: string }>(env, token, "products", {
    select: "id",
    tenant_id: "eq." + tenantId,
    or: ilikeOr(["name_ar", "name_en", "description"], q),
    limit: 50,
  });
  if (products.rows.length > 0) {
    const productIds = products.rows.map((r) => r.id);
    const variants = await restSelect<{ id: string }>(env, token, "product_variants", {
      select: "id",
      tenant_id: "eq." + tenantId,
      product_id: "in.(" + productIds.join(",") + ")",
      limit: 200,
    });
    for (const v of variants.rows) ids.add(v.id);
  }
  return Array.from(ids);
}

export type StockItemsQuery = PageParams & {
  warehouse_id?: string;
  variant_id?: string;
  q?: string;
  low_stock?: boolean;
  negative?: boolean;
};

export async function listStockItems<T = unknown>(env: AppEnv, token: string, tenantId: string, q: StockItemsQuery): Promise<PageResult<T>> {
  const params: Record<string, string | number | boolean | undefined> = {
    select: STOCK_ITEM_SELECT,
    tenant_id: "eq." + tenantId,
    order: "updated_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.warehouse_id) params.warehouse_id = "eq." + q.warehouse_id;
  if (q.variant_id) params.variant_id = "eq." + q.variant_id;
  if (q.negative === true) params.on_hand_qty = "lt.0";
  if (q.low_stock === true) {
    // Simple server-side approximation: low when on_hand <= min_qty.
    // PostgREST can't compare two columns directly; we fetch min_stock candidates client-side in a follow-up if needed.
    // For now use lte.0 on on_hand as a conservative fallback when min_qty is null in many rows.
    // Better filter is applied in code below when rows are returned.
  }
  if (q.q) {
    const ids = await resolveVariantIdsByProductSearch(env, token, tenantId, q.q);
    if (ids.length === 0) return { rows: [], meta: pageMeta(0, q.limit, q.offset) };
    params.variant_id = "in.(" + ids.slice(0, 200).join(",") + ")";
  }

  const result = await restSelect<T & { on_hand_qty?: number | string; min_qty?: number | string | null }>(env, token, "stock_items", params);
  let rows = result.rows as (T & { on_hand_qty?: number | string; min_qty?: number | string | null })[];
  if (q.low_stock === true) {
    rows = rows.filter((r) => {
      const onHand = Number(r.on_hand_qty ?? 0);
      const minQty = r.min_qty === null || r.min_qty === undefined ? null : Number(r.min_qty);
      return minQty !== null && !Number.isNaN(minQty) && onHand <= minQty;
    });
  }
  if (q.negative === true) {
    rows = rows.filter((r) => Number(r.on_hand_qty ?? 0) < 0);
  }
  const total = q.low_stock === true || q.negative === true ? rows.length : result.total;
  return { rows: rows as unknown as T[], meta: pageMeta(total, q.limit, q.offset) };
}

export async function getStockSummary(env: AppEnv, token: string, tenantId: string, variantId: string) {
  const result = await restSelect<{ warehouse_id: string; variant_id: string; on_hand_qty: number | string; reserved_qty: number | string; avg_cost: number | string | null; last_cost: number | string | null; currency_code: string | null; updated_at: string }>(env, token, "stock_items", {
    select: "warehouse_id,variant_id,on_hand_qty,reserved_qty,avg_cost,last_cost,currency_code,updated_at",
    tenant_id: "eq." + tenantId,
    variant_id: "eq." + variantId,
    order: "warehouse_id.asc",
    limit: 500,
  });
  const rows = result.rows;
  const byWarehouse = rows.map((r) => ({
    ...r,
    on_hand_qty: Number(r.on_hand_qty ?? 0),
    reserved_qty: Number(r.reserved_qty ?? 0),
    available_qty: Number(r.on_hand_qty ?? 0) - Number(r.reserved_qty ?? 0),
    avg_cost: r.avg_cost == null ? null : Number(r.avg_cost),
    last_cost: r.last_cost == null ? null : Number(r.last_cost),
  }));
  const totals = byWarehouse.reduce((acc, r) => {
    acc.on_hand_qty += r.on_hand_qty;
    acc.reserved_qty += r.reserved_qty;
    acc.available_qty += r.available_qty;
    return acc;
  }, { on_hand_qty: 0, reserved_qty: 0, available_qty: 0 });
  return { variant_id: variantId, totals, by_warehouse: byWarehouse };
}

export type MovementsQuery = PageParams & {
  warehouse_id?: string;
  variant_id?: string;
  type?: string;
  from?: string;
  to?: string;
};

export async function listMovements<T = unknown>(env: AppEnv, token: string, tenantId: string, q: MovementsQuery): Promise<PageResult<T>> {
  const params: Record<string, string | number | boolean | undefined> = {
    select: MOVEMENT_SELECT,
    tenant_id: "eq." + tenantId,
    order: "occurred_at.desc,created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.warehouse_id) params.warehouse_id = "eq." + q.warehouse_id;
  if (q.variant_id) params.variant_id = "eq." + q.variant_id;
  if (q.type) params.movement_type = "eq." + q.type;
  if (q.from) params["occurred_at"] = "gte." + q.from; // may be overwritten if both from/to; handled below
  if (q.from && q.to) {
    // PostgREST supports multiple filters via repeated keys not possible with plain object.
    // Use and=(...) expression for date range.
    delete params["occurred_at"];
    params.and = `(occurred_at.gte.${q.from},occurred_at.lte.${q.to})`;
  } else if (q.to) {
    params["occurred_at"] = "lte." + q.to;
  }

  const result = await restSelect<T>(env, token, "stock_movements", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export type BatchesQuery = PageParams & {
  warehouse_id?: string;
  variant_id?: string;
  expiring_in_days?: number;
  expired?: boolean;
};

export async function listBatches<T = unknown>(env: AppEnv, token: string, tenantId: string, q: BatchesQuery): Promise<PageResult<T>> {
  const params: Record<string, string | number | boolean | undefined> = {
    select: BATCH_SELECT,
    tenant_id: "eq." + tenantId,
    order: "expiry_date.asc.nullslast,received_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.warehouse_id) params.warehouse_id = "eq." + q.warehouse_id;
  if (q.variant_id) params.variant_id = "eq." + q.variant_id;
  if (q.expired === true) {
    const today = new Date().toISOString().slice(0, 10);
    params.expiry_date = "lt." + today;
  } else if (q.expiring_in_days !== undefined) {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const end = new Date(now.getTime() + q.expiring_in_days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    params.and = `(expiry_date.gte.${today},expiry_date.lte.${end})`;
  }
  const result = await restSelect<T>(env, token, "product_batches", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}
