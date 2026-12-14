import type { AppEnv } from "../../config/env.ts";
import { restSelect } from "../../db/supabase-rest.ts";

const CATEGORY_SELECT = "id,tenant_id,parent_id,name_ar,name_en,is_active,sort_order,created_at,updated_at";
const UNIT_SELECT = "id,tenant_id,name_ar,name_en,code,is_active,created_at,updated_at";
const PRICE_LIST_SELECT = "id,tenant_id,name_ar,name_en,is_default,is_active,created_at,updated_at";
const PRODUCT_SELECT =
  "id,tenant_id,category_id,type,name_ar,name_en,description,has_variants,track_stock,track_batches,is_expirable,base_unit_id,default_cost_method,allow_negative_stock,is_active,created_at,updated_at";

export type PageParams = { limit: number; offset: number };

export type CategoriesQuery = PageParams & {
  parent_id?: string;
  q?: string;
  is_active?: boolean;
};

export type ProductsQuery = PageParams & {
  q?: string;
  category_id?: string;
  type?: string;
  is_active?: boolean;
  barcode?: string;
  sku?: string;
};

export type ProductsPage<T> = { rows: T[]; total: number | null; limit: number; offset: number };

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

export async function listCategories<T = unknown>(env: AppEnv, token: string, tenantId: string, q: CategoriesQuery) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: CATEGORY_SELECT,
    tenant_id: "eq." + tenantId,
    order: "sort_order.asc,name_ar.asc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.parent_id) params.parent_id = "eq." + q.parent_id;
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.q) params.or = "(name_ar.ilike.*" + q.q + "*,name_en.ilike.*" + q.q + "*)";

  const result = await restSelect<T>(env, token, "categories", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

async function resolveProductIdsBySku(env: AppEnv, token: string, tenantId: string, sku: string): Promise<string[]> {
  const variants = await restSelect<{ product_id: string }>(env, token, "product_variants", {
    select: "product_id",
    tenant_id: "eq." + tenantId,
    sku: "eq." + sku,
    limit: 50,
  });
  return Array.from(new Set(variants.rows.map((r) => r.product_id)));
}

async function resolveProductIdsByBarcode(env: AppEnv, token: string, tenantId: string, barcode: string): Promise<string[]> {
  const codes = await restSelect<{ variant_id: string }>(env, token, "product_barcodes", {
    select: "variant_id",
    tenant_id: "eq." + tenantId,
    barcode: "eq." + barcode,
    limit: 50,
  });
  if (codes.rows.length === 0) return [];
  const variantIds = Array.from(new Set(codes.rows.map((r) => r.variant_id)));
  const variants = await restSelect<{ product_id: string }>(env, token, "product_variants", {
    select: "product_id",
    tenant_id: "eq." + tenantId,
    id: "in.(" + variantIds.join(",") + ")",
    limit: 50,
  });
  return Array.from(new Set(variants.rows.map((r) => r.product_id)));
}

export async function listProducts<T = unknown>(env: AppEnv, token: string, tenantId: string, q: ProductsQuery): Promise<ProductsPage<T>> {
  const params: Record<string, string | number | boolean | undefined> = {
    select: PRODUCT_SELECT,
    tenant_id: "eq." + tenantId,
    order: "created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.category_id) params.category_id = "eq." + q.category_id;
  if (q.type) params.type = "eq." + q.type;
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.q) params.or = "(name_ar.ilike.*" + q.q + "*,name_en.ilike.*" + q.q + "*,description.ilike.*" + q.q + "*)";

  // SKU / barcode require resolving product ids across variants first.
  if (q.sku || q.barcode) {
    let ids: string[] = [];
    if (q.sku) ids = await resolveProductIdsBySku(env, token, tenantId, q.sku);
    if (q.barcode) {
      const byBarcode = await resolveProductIdsByBarcode(env, token, tenantId, q.barcode);
      ids = q.sku ? ids.filter((id) => byBarcode.includes(id)) : byBarcode;
    }
    if (ids.length === 0) {
      return { rows: [], total: 0, limit: q.limit, offset: q.offset };
    }
    params.id = "in.(" + ids.join(",") + ")";
  }

  const result = await restSelect<T>(env, token, "products", params);
  return { rows: result.rows, total: result.total, limit: q.limit, offset: q.offset };
}

export async function getProductById<T = unknown>(env: AppEnv, token: string, tenantId: string, productId: string): Promise<T | null> {
  const result = await restSelect<T>(env, token, "products", {
    select: PRODUCT_SELECT + ",product_variants(*)",
    tenant_id: "eq." + tenantId,
    id: "eq." + productId,
    limit: 1,
  });
  return result.rows[0] ?? null;
}

export async function listUnits<T = unknown>(env: AppEnv, token: string, tenantId: string, q: PageParams & { q?: string; is_active?: boolean }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: UNIT_SELECT,
    tenant_id: "eq." + tenantId,
    order: "name_ar.asc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.q) params.or = "(name_ar.ilike.*" + q.q + "*,name_en.ilike.*" + q.q + "*,code.ilike.*" + q.q + "*)";

  const result = await restSelect<T>(env, token, "units", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function listPriceLists<T = unknown>(env: AppEnv, token: string, tenantId: string, q: PageParams & { q?: string; is_active?: boolean }) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: PRICE_LIST_SELECT,
    tenant_id: "eq." + tenantId,
    order: "is_default.desc,name_ar.asc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.is_active !== undefined) params.is_active = "eq." + q.is_active;
  if (q.q) params.or = "(name_ar.ilike.*" + q.q + "*,name_en.ilike.*" + q.q + "*)";

  const result = await restSelect<T>(env, token, "price_lists", params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}
