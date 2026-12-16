import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { UnitCreateForm } from "./unit-form";

export default async function UnitsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: units } = await supabase
    .from("units")
    .select("id,name_ar,name_en,code,is_active,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("name_ar", { ascending: true })
    .limit(200);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>الوحدات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>P2 (شريحة 1): تعريف الوحدات الأساسية. تحويلات الوحدات لكل منتج تأتي لاحقًا.</p>
      <div style={{ marginBottom: 20 }}><UnitCreateForm /></div>
      <section style={card}>
        <h2 style={h2}>قائمة الوحدات</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>الرمز</th><th style={th}>نشط</th></tr></thead>
            <tbody>
              {(units ?? []).map((u) => (
                <tr key={u.id}><td style={td}>{u.name_ar}</td><td style={td}>{u.name_en ?? "-"}</td><td style={td}>{u.code ?? "-"}</td><td style={td}>{u.is_active ? "نعم" : "لا"}</td></tr>
              ))}
              {!units?.length ? <tr><td style={td} colSpan={4}>لا توجد وحدات بعد.</td></tr> : null}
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
