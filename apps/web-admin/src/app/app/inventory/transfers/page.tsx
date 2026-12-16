import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { CreateTransferForm, SubmitTransferButton, CompleteTransferButton, CancelTransferButton } from "./forms";

export default async function TransfersPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: transfers }, { data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    supabase.from("stock_transfers").select("id,from_warehouse_id,to_warehouse_id,status,reference_no,notes,created_at").eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(100),
    supabase.from("warehouses").select("id,name_ar,code,is_active").eq("tenant_id", ctx.profile.tenant_id).order("is_default", { ascending: false }).order("name_ar", { ascending: true }).limit(500),
    supabase.from("product_variants").select("id,product_id,name_ar,sku,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("created_at", { ascending: false }).limit(500),
    supabase.from("products").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);

  const whMap = new Map((warehouses ?? []).map((w: any) => [w.id, `${w.name_ar}${w.code ? ` (${w.code})` : ""}`]));
  const productMap = new Map((products ?? []).map((p: any) => [p.id, p.name_ar]));
  const warehouseOptions = (warehouses ?? []).filter((w: any) => w.is_active).map((w: any) => ({ id: w.id, label: `${w.name_ar}${w.code ? ` (${w.code})` : ""}` }));
  const variantOptions = (variants ?? []).map((v: any) => {
    const pname = v.product_id ? productMap.get(v.product_id) : null;
    const base = pname ? `${pname}${v.name_ar ? ` - ${v.name_ar}` : ""}` : (v.name_ar || v.sku || v.id.slice(0, 8));
    return { id: v.id, label: `${base}${v.sku ? ` [${v.sku}]` : ""}` };
  });

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
        <Link href="/app/inventory/counts" style={{ color: "#1f6f43" }}>الجرد</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>تحويلات المخزون</h1>
      <p style={{ marginTop: 0, color: "#666" }}>MVP: إنشاء تحويل (مسودة) ثم تسليم/إكمال عبر RPC (الإكمال يتطلب تطبيق مسودات SQL على dev).</p>

      {warehouseOptions.length >= 2 && variantOptions.length > 0 ? <div style={{ marginBottom: 16 }}><CreateTransferForm warehouses={warehouseOptions} variants={variantOptions} /></div> : <p style={{ color: "#b42318" }}>تحتاج مستودعين نشطين وصنفًا واحدًا على الأقل.</p>}

      <section style={card}>
        <h2 style={h2}>آخر التحويلات</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>التاريخ</th><th style={th}>من</th><th style={th}>إلى</th><th style={th}>الحالة</th><th style={th}>مرجع</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(transfers ?? []).map((t: any) => (
                <tr key={t.id}>
                  <td style={td}>{new Date(t.created_at).toLocaleString("en-GB")}</td>
                  <td style={td}>{whMap.get(t.from_warehouse_id) ?? t.from_warehouse_id}</td>
                  <td style={td}>{whMap.get(t.to_warehouse_id) ?? t.to_warehouse_id}</td>
                  <td style={td}>{t.status}</td>
                  <td style={td}>{t.reference_no ?? "-"}</td>
                  <td style={td}>
                    {t.status === "completed" || t.status === "cancelled" ? (
                      <span style={{ color: "#666" }}>—</span>
                    ) : (
                      <div style={{ display: "grid", gap: 6 }}>
                        {t.status === "draft" ? <SubmitTransferButton transferId={t.id} /> : null}
                        <CompleteTransferButton transferId={t.id} idempotencyKey={randomUUID()} />
                        <CancelTransferButton transferId={t.id} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!transfers?.length ? <tr><td style={td} colSpan={6}>لا توجد تحويلات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
