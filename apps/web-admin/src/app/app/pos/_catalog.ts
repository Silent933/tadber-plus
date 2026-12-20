import "server-only";
import { createClient } from "@/lib/supabase/server";

export type SaleVariant = {
  variant_id: string;
  product_id: string;
  product_name: string;
  variant_name: string;
  barcode: string;
  sku: string;
  unit_id: string | null;
  price: number | null;
  currency_code: string | null;
  track_stock: boolean | null;
};

/** Loads active sale variants with their base price and primary barcode. */
export async function loadSaleCatalog(tenantId: string): Promise<{ variants: SaleVariant[]; warnings: string[] }> {
  const supabase = createClient();
  const [productsRes, variantsRes, pricesRes, barcodesRes] = await Promise.all([
    supabase.from("products").select("id,name_ar,name_en,is_active,track_stock,base_unit_id")
      .eq("tenant_id", tenantId).eq("is_active", true).order("name_ar", { ascending: true }).limit(2000),
    supabase.from("product_variants").select("id,product_id,name_ar,name_en,barcode_primary,sku,unit_id,is_active")
      .eq("tenant_id", tenantId).eq("is_active", true).limit(5000),
    supabase.from("product_prices").select("variant_id,unit_id,base_price,base_currency_code,price_list_id,is_active")
      .eq("tenant_id", tenantId).eq("is_active", true).limit(10000),
    supabase.from("product_barcodes").select("variant_id,barcode,is_primary")
      .eq("tenant_id", tenantId).limit(10000),
  ]);

  const warnings = [productsRes.error?.message, variantsRes.error?.message, pricesRes.error?.message, barcodesRes.error?.message].filter(Boolean) as string[];
  const products = new Map((productsRes.data ?? []).map((p: any) => [p.id, p]));
  const variants = (variantsRes.data ?? []) as any[];
  const prices = (pricesRes.data ?? []) as any[];
  const barcodes = (barcodesRes.data ?? []) as any[];

  // Prefer default price list, then any active list; first row wins per (variant, unit).
  const priceByVariant = new Map<string, any>();
  for (const p of prices) {
    const key = `${p.variant_id}|${p.unit_id ?? ""}`;
    const existing = priceByVariant.get(key);
    if (!existing) { priceByVariant.set(key, p); continue; }
    if (p.price_list_id == null && existing.price_list_id != null) priceByVariant.set(key, p);
  }
  const extraBarcode = new Map<string, string>();
  for (const b of barcodes) {
    if (b.barcode && !extraBarcode.has(b.variant_id)) extraBarcode.set(b.variant_id, String(b.barcode));
  }

  const out: SaleVariant[] = [];
  for (const v of variants) {
    const product: any = products.get(v.product_id);
    if (!product) continue;
    const unitId = v.unit_id || product.base_unit_id || null;
    const price = priceByVariant.get(`${v.id}|${unitId ?? ""}`) ?? priceByVariant.get(`${v.id}|`);
    out.push({
      variant_id: v.id,
      product_id: product.id,
      product_name: product.name_ar || product.name_en || product.id.slice(0, 8),
      variant_name: v.name_ar || v.name_en || "",
      barcode: v.barcode_primary || extraBarcode.get(v.id) || "",
      sku: v.sku || "",
      unit_id: unitId,
      price: price?.base_price != null ? Number(price.base_price) : null,
      currency_code: price?.base_currency_code ?? null,
      track_stock: product.track_stock,
    });
  }
  out.sort((a, b) => a.product_name.localeCompare(b.product_name, "ar") || a.variant_name.localeCompare(b.variant_name, "ar"));
  return { variants: out, warnings };
}
