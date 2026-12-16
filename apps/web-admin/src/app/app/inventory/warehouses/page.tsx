import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { WarehouseCreateForm } from "./warehouse-form";

export default async function WarehousesPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: rows } = await supabase
    .from("warehouses")
    .select("id,name_ar,name_en,code,is_default,allow_negative_stock,is_active,branch_id,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("is_default", { ascending: false })
    .order("name_ar", { ascending: true })
    .limit(200);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة المخزون</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>المستودعات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إدارة قائمة المستودعات. التعديل/التعطيل/تعيين الافتراضي سيُضاف لاحقاً.</p>
      <div style={{ marginBottom: 20 }}><WarehouseCreateForm /></div>
      <section style={card}>
        <h2 style={h2}>قائمة المستودعات</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>الرمز</th><th style={th}>افتراضي</th><th style={th}>سالب مسموح</th><th style={th}>نشط</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td}>{r.name_ar}{r.name_en ? <div style={{ color: "#666", fontSize: 12 }}>{r.name_en}</div> : null}</td>
                  <td style={td}>{r.code ?? "-"}</td>
                  <td style={td}>{r.is_default ? "نعم" : ""}</td>
                  <td style={td}>{r.allow_negative_stock ? "نعم" : "لا"}</td>
                  <td style={td}>{r.is_active ? "نعم" : "لا"}</td>
                </tr>
              ))}
              {!rows?.length ? <tr><td style={td} colSpan={5}>لا توجد مستودعات بعد.</td></tr> : null}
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
