import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { OpeningStockImportForm } from "./form";

export default async function OpeningStockImportPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: warehouses } = await supabase
    .from("warehouses")
    .select("id,name_ar,code,is_active")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("is_active", true)
    .order("is_default", { ascending: false })
    .order("name_ar", { ascending: true })
    .limit(200);
  const warehouseOptions = (warehouses ?? []).map((w: any) => ({ id: w.id, label: `${w.name_ar}${w.code ? ` (${w.code})` : ""}` }));

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>استيراد رصيد افتتاحي (CSV)</h1>
      <p style={{ marginTop: 0, color: "#666" }}>
        MVP+: فحص الملف (Dry Run) ثم تنفيذ الاستيراد عبر RPC. مطلوب <code>qty</code> وأحد المعرفات (<code>variant_id</code> أو <code>sku</code> أو <code>barcode</code>). اختياري: <code>unit_cost,batch_id,note,warehouse_id</code>. المستودع يُختار مرة واحدة من النموذج؛ وإذا وُجد <code>warehouse_id</code> في CSV يجب أن يطابق نفس المستودع.
      </p>
      {warehouseOptions.length ? <OpeningStockImportForm warehouses={warehouseOptions} idempotencyKey={randomUUID()} /> : <p style={{ color: "#b42318" }}>أنشئ مستودعًا أولاً.</p>}
    </main>
  );
}
