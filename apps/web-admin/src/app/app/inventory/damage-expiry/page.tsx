import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { DamageExpiryForm } from "./form";

export default async function DamageExpiryPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const [{ data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    supabase.from("warehouses").select("id,name_ar,code,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("is_default", { ascending: false }).order("name_ar", { ascending: true }).limit(200),
    supabase.from("product_variants").select("id,product_id,name_ar,sku,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("created_at", { ascending: false }).limit(300),
    supabase.from("products").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);
  const prodMap = new Map((products ?? []).map((p: any) => [p.id, p.name_ar]));
  const warehouseOptions = (warehouses ?? []).map((w: any) => ({ id: w.id, label: `${w.name_ar}${w.code ? ` (${w.code})` : ""}` }));
  const variantOptions = (variants ?? []).map((v: any) => ({
    id: v.id,
    label: `${v.product_id ? (prodMap.get(v.product_id) || "") : ""}${v.name_ar ? ` - ${v.name_ar}` : ""}${v.sku ? ` [${v.sku}]` : ""}`.trim() || v.id.slice(0, 8),
  }));

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>تالف / منتهي الصلاحية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تسجيل إخراج مخزون بسبب تالف أو منتهي الصلاحية (عبر RPC مع Idempotency).</p>
      {warehouseOptions.length && variantOptions.length ? (
        <DamageExpiryForm warehouses={warehouseOptions} variants={variantOptions} idempotencyKey={randomUUID()} />
      ) : (
        <p style={{ color: "#b42318" }}>تأكد من وجود مستودع نشط وصنف نشط أولاً.</p>
      )}
    </main>
  );
}
