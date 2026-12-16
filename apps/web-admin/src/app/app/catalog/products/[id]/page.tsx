import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { AddBarcodeForm, DeleteBarcodeButton, PriceForm, UnitConversionForm, CreateVariantForm } from "./forms";

export default async function ProductDetailPage({ params }: { params: { id: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const productId = params.id;

  const { data: product } = await supabase
    .from("products")
    .select("id,name_ar,name_en,type,default_cost_method,track_stock,track_batches,is_expirable,is_active,base_unit_id")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", productId)
    .maybeSingle();
  if (!product) notFound();

  const { data: variants } = await supabase
    .from("product_variants")
    .select("id,name_ar,name_en,sku,barcode_primary,is_active,cost_method,min_stock_qty")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("product_id", productId)
    .order("created_at", { ascending: true });

  const variantIds = (variants ?? []).map((v) => v.id);
  const noVariantIds = ["00000000-0000-0000-0000-000000000000"];
  const variantIdFilter = variantIds.length ? variantIds : noVariantIds;

  const [{ data: units }, { data: priceLists }, { data: prices }, { data: conversions }, { data: barcodes }] = await Promise.all([
    supabase.from("units").select("id,name_ar,name_en,code").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true }).limit(500),
    supabase.from("price_lists").select("id,name_ar,is_default,is_active").eq("tenant_id", ctx.profile.tenant_id).order("is_default", { ascending: false }).order("name_ar", { ascending: true }),
    supabase.from("product_prices").select("id,variant_id,unit_id,price_list_id,base_price,base_currency_code,min_price,cost_price,is_active").eq("tenant_id", ctx.profile.tenant_id).in("variant_id", variantIdFilter),
    supabase.from("product_unit_conversions").select("id,unit_id,to_base_factor,is_base,is_sell_unit,is_purchase_unit").eq("tenant_id", ctx.profile.tenant_id).eq("product_id", productId).order("is_base", { ascending: false }).order("to_base_factor", { ascending: true }),
    supabase.from("product_barcodes").select("id,variant_id,barcode,barcode_type,unit_id,is_primary").eq("tenant_id", ctx.profile.tenant_id).in("variant_id", variantIdFilter).order("is_primary", { ascending: false }).order("created_at", { ascending: false }),
  ]);

  const unitLabel = (id?: string | null) => {
    if (!id) return "-";
    const u = (units ?? []).find((x) => x.id === id);
    return u ? `${u.name_ar}${u.code ? ` (${u.code})` : ""}` : id;
  };
  const variantLabel = (id?: string | null) => {
    if (!id) return "-";
    const v = (variants ?? []).find((x) => x.id === id);
    if (!v) return id;
    return v.name_ar || v.name_en || v.sku || v.id.slice(0, 8);
  };
  const priceListLabel = (id?: string | null) => {
    if (!id) return "الأساسي / افتراضي";
    const p = (priceLists ?? []).find((x) => x.id === id);
    return p ? p.name_ar : id;
  };

  const variantOptions = (variants ?? []).map((v) => ({ id: v.id, label: variantLabel(v.id) + (v.sku ? ` [${v.sku}]` : "") }));
  const unitOptions = (units ?? []).map((u) => ({ id: u.id, label: `${u.name_ar}${u.code ? ` (${u.code})` : ""}` }));
  const priceListOptions = (priceLists ?? []).map((p) => ({ id: p.id, label: `${p.name_ar}${p.is_default ? " (افتراضي)" : ""}` }));

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app/catalog/products" style={{ color: "#1f6f43" }}>← المنتجات</Link>
        <Link href="/app" style={{ color: "#1f6f43" }}>لوحة التحكم</Link>
      </div>

      <h1 style={{ marginBottom: 6 }}>{product.name_ar}</h1>
      <p style={{ marginTop: 0, color: "#666" }}>
        النوع: {product.type} | طريقة التكلفة: {product.default_cost_method} | تتبع المخزون: {product.track_stock ? "نعم" : "لا"} | الدُفعات: {product.track_batches ? "نعم" : "لا"} | له صلاحية: {product.is_expirable ? "نعم" : "لا"}
      </p>

      <div style={grid2}>
        <section style={card}>
          <h2 style={h2}>المتغيرات (Variants)</h2>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
            <table style={table}>
              <thead><tr><th style={th}>الاسم</th><th style={th}>SKU</th><th style={th}>الباركود الأساسي</th><th style={th}>طريقة التكلفة</th><th style={th}>نشط</th></tr></thead>
              <tbody>
                {(variants ?? []).map((v) => (
                  <tr key={v.id}>
                    <td style={td}>{variantLabel(v.id)}</td>
                    <td style={td}>{v.sku ?? "-"}</td>
                    <td style={td}>{v.barcode_primary ?? "-"}</td>
                    <td style={td}>{v.cost_method ?? product.default_cost_method}</td>
                    <td style={td}>{v.is_active ? "نعم" : "لا"}</td>
                  </tr>
                ))}
                {!variants?.length ? <tr><td style={td} colSpan={5}>لا توجد متغيرات بعد.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <CreateVariantForm productId={productId} />
        </section>

        <section style={card}>
          <h2 style={h2}>تحويلات الوحدات</h2>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
            <table style={table}>
              <thead><tr><th style={th}>الوحدة</th><th style={th}>المعامل إلى الأساسية</th><th style={th}>أساسية</th><th style={th}>بيع</th><th style={th}>شراء</th></tr></thead>
              <tbody>
                {(conversions ?? []).map((c: any) => (
                  <tr key={c.id}>
                    <td style={td}>{unitLabel(c.unit_id)}</td>
                    <td style={td}>{String(c.to_base_factor)}</td>
                    <td style={td}>{c.is_base ? "نعم" : ""}</td>
                    <td style={td}>{c.is_sell_unit ? "نعم" : "لا"}</td>
                    <td style={td}>{c.is_purchase_unit ? "نعم" : "لا"}</td>
                  </tr>
                ))}
                {!conversions?.length ? <tr><td style={td} colSpan={5}>لا توجد تحويلات بعد.</td></tr> : null}
              </tbody>
            </table>
          </div>
          {unitOptions.length ? <UnitConversionForm productId={productId} units={unitOptions} /> : <p style={muted}>أضف وحدات أولاً.</p>}
        </section>
      </div>

      <div style={{ ...grid2, marginTop: 16 }}>
        <section style={card}>
          <h2 style={h2}>الباركودات</h2>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
            <table style={table}>
              <thead><tr><th style={th}>المتغير</th><th style={th}>الباركود</th><th style={th}>النوع</th><th style={th}>الوحدة</th><th style={th}>أساسي</th><th style={th}></th></tr></thead>
              <tbody>
                {(barcodes ?? []).map((b: any) => (
                  <tr key={b.id}>
                    <td style={td}>{variantLabel(b.variant_id)}</td>
                    <td style={td}>{b.barcode}</td>
                    <td style={td}>{b.barcode_type}</td>
                    <td style={td}>{unitLabel(b.unit_id)}</td>
                    <td style={td}>{b.is_primary ? "نعم" : ""}</td>
                    <td style={td}><DeleteBarcodeButton productId={productId} barcodeId={b.id} /></td>
                  </tr>
                ))}
                {!barcodes?.length ? <tr><td style={td} colSpan={6}>لا توجد باركودات بعد.</td></tr> : null}
              </tbody>
            </table>
          </div>
          {variantOptions.length ? <AddBarcodeForm productId={productId} variants={variantOptions} units={unitOptions} /> : <p style={muted}>لا توجد متغيرات.</p>}
        </section>

        <section style={card}>
          <h2 style={h2}>الأسعار</h2>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
            <table style={table}>
              <thead><tr><th style={th}>المتغير</th><th style={th}>قائمة الأسعار</th><th style={th}>الوحدة</th><th style={th}>السعر</th><th style={th}>العملة</th><th style={th}>أقل سعر</th></tr></thead>
              <tbody>
                {(prices ?? []).map((pr: any) => (
                  <tr key={pr.id}>
                    <td style={td}>{variantLabel(pr.variant_id)}</td>
                    <td style={td}>{priceListLabel(pr.price_list_id)}</td>
                    <td style={td}>{unitLabel(pr.unit_id)}</td>
                    <td style={td}>{String(pr.base_price)}</td>
                    <td style={td}>{pr.base_currency_code}</td>
                    <td style={td}>{pr.min_price ?? "-"}</td>
                  </tr>
                ))}
                {!prices?.length ? <tr><td style={td} colSpan={6}>لا توجد أسعار بعد.</td></tr> : null}
              </tbody>
            </table>
          </div>
          {variantOptions.length && unitOptions.length ? (
            <PriceForm productId={productId} variants={variantOptions} units={unitOptions} priceLists={priceListOptions} defaultCurrency={ctx.tenant?.default_currency_code ?? "SYP"} />
          ) : <p style={muted}>أضف وحدات/متغيرات أولاً.</p>}
        </section>
      </div>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const grid2: React.CSSProperties = { display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))" };
const muted: React.CSSProperties = { color: "#666", fontSize: 13, margin: 0 };
