import type { AppEnv } from "../../config/env.ts";
import { restSelect, restInsert, restPatch, restDelete } from "../../db/supabase-rest.ts";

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

export async function createProduct<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "products", payload, { select: PRODUCT_SELECT });
  return rows[0] ?? null;
}

export async function updateProduct<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "products", { tenant_id: "eq." + tenantId, id: "eq." + id, select: PRODUCT_SELECT }, payload);
  return rows[0] ?? null;
}

export async function createVariant<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "product_variants", payload, { select: "*" });
  return rows[0] ?? null;
}

export async function updateVariant<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "product_variants", { tenant_id: "eq." + tenantId, id: "eq." + id, select: "*" }, payload);
  return rows[0] ?? null;
}

const BARCODE_SELECT = "id,tenant_id,variant_id,unit_id,barcode,barcode_type,is_primary,created_at,updated_at";
const PRICE_SELECT = "id,tenant_id,price_list_id,variant_id,unit_id,base_price,base_currency_code,min_price,cost_price,is_active,created_at,updated_at";
const CONVERSION_SELECT = "id,tenant_id,product_id,unit_id,to_base_factor,is_base,is_sell_unit,is_purchase_unit,is_default_sell_unit,is_default_purchase_unit,created_at,updated_at";

export async function listVariantBarcodes<T = unknown>(env: AppEnv, token: string, tenantId: string, variantId: string) {
  return restSelect<T>(env, token, "product_barcodes", {
    select: BARCODE_SELECT,
    tenant_id: "eq." + tenantId,
    variant_id: "eq." + variantId,
    order: "is_primary.desc,created_at.desc",
    limit: 200,
  });
}
export async function createVariantBarcode<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "product_barcodes", payload, { select: BARCODE_SELECT });
  return rows[0] ?? null;
}
export async function deleteVariantBarcode<T = unknown>(env: AppEnv, token: string, tenantId: string, variantId: string, barcodeId: string) {
  const rows = await restDelete<T>(env, token, "product_barcodes", { tenant_id: "eq." + tenantId, variant_id: "eq." + variantId, id: "eq." + barcodeId, select: BARCODE_SELECT });
  return rows[0] ?? null;
}

export async function listVariantPrices<T = unknown>(env: AppEnv, token: string, tenantId: string, variantId: string, priceListId?: string) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: PRICE_SELECT,
    tenant_id: "eq." + tenantId,
    variant_id: "eq." + variantId,
    order: "created_at.desc",
    limit: 200,
  };
  if (priceListId) params.price_list_id = "eq." + priceListId;
  return restSelect<T>(env, token, "product_prices", params);
}
export async function createVariantPrice<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "product_prices", payload, { select: PRICE_SELECT });
  return rows[0] ?? null;
}
export async function updateVariantPrice<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "product_prices", { tenant_id: "eq." + tenantId, id: "eq." + id, select: PRICE_SELECT }, payload);
  return rows[0] ?? null;
}

export async function listProductUnitConversions<T = unknown>(env: AppEnv, token: string, tenantId: string, productId: string) {
  return restSelect<T>(env, token, "product_unit_conversions", {
    select: CONVERSION_SELECT,
    tenant_id: "eq." + tenantId,
    product_id: "eq." + productId,
    order: "is_base.desc,to_base_factor.asc",
    limit: 200,
  });
}
export async function upsertProductUnitConversion<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "product_unit_conversions", payload, { select: CONVERSION_SELECT, on_conflict: "tenant_id,product_id,unit_id" }, { upsert: true });
  return rows[0] ?? null;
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


export async function createCategory<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "categories", payload, { select: CATEGORY_SELECT });
  return rows[0] ?? null;
}

export async function updateCategory<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "categories", { tenant_id: "eq." + tenantId, id: "eq." + id, select: CATEGORY_SELECT }, payload);
  return rows[0] ?? null;
}

export async function listUnitsRaw<T = unknown>(env: AppEnv, token: string, tenantId: string, q: PageParams & { q?: string; is_active?: boolean }) {
  return listUnits<T>(env, token, tenantId, q);
}

export async function createUnit<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "units", payload, { select: UNIT_SELECT });
  return rows[0] ?? null;
}

export async function updateUnit<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "units", { tenant_id: "eq." + tenantId, id: "eq." + id, select: UNIT_SELECT }, payload);
  return rows[0] ?? null;
}

export async function createPriceList<T = unknown>(env: AppEnv, token: string, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, "price_lists", payload, { select: PRICE_LIST_SELECT });
  return rows[0] ?? null;
}

export async function updatePriceList<T = unknown>(env: AppEnv, token: string, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, "price_lists", { tenant_id: "eq." + tenantId, id: "eq." + id, select: PRICE_LIST_SELECT }, payload);
  return rows[0] ?? null;
}
