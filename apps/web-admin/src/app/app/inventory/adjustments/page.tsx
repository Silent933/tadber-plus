import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { AdjustmentForm } from "./form";

export default async function InventoryAdjustmentPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    supabase.from("warehouses").select("id,name_ar,code,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("is_default", { ascending: false }).order("name_ar", { ascending: true }).limit(500),
    supabase.from("product_variants").select("id,product_id,name_ar,sku,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("created_at", { ascending: false }).limit(500),
    supabase.from("products").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);

  const productMap = new Map((products ?? []).map((p) => [p.id, p.name_ar]));
  const warehouseOptions = (warehouses ?? []).map((w) => ({ id: w.id, label: `${w.name_ar}${w.code ? ` (${w.code})` : ""}` }));
  const variantOptions = (variants ?? []).map((v) => {
    const pname = v.product_id ? productMap.get(v.product_id) : null;
    const base = pname ? `${pname}${v.name_ar ? ` - ${v.name_ar}` : ""}` : (v.name_ar || v.sku || v.id.slice(0, 8));
    return { id: v.id, label: `${base}${v.sku ? ` [${v.sku}]` : ""}` };
  });

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
        <Link href="/app/inventory/transfers" style={{ color: "#1f6f43" }}>التحويلات</Link>
        <Link href="/app/inventory/counts" style={{ color: "#1f6f43" }}>الجرد</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>تسوية مخزون (Adjustment)</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تسجيل زيادة/نقصان يدوي مع سبب وIdempotency. الرصيد السالب ممنوع افتراضيًا إلا بتجاوز مصرح.</p>

      {!warehouseOptions.length || !variantOptions.length ? (
        <p style={{ color: "#b42318" }}>تأكد من وجود مستودع نشط وصنف/متغير نشط قبل تسجيل التسوية.</p>
      ) : (
        <AdjustmentForm
          warehouses={warehouseOptions}
          variants={variantOptions}
          defaultCurrency={ctx.tenant?.default_currency_code ?? "SYP"}
          idempotencyKey={randomUUID()}
        />
      )}
    </main>
  );
}
