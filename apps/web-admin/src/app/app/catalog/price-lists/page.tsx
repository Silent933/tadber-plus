import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { PriceListCreateForm } from "./price-list-form";

export default async function PriceListsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: rows } = await supabase
    .from("price_lists")
    .select("id,name_ar,name_en,is_default,is_active,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("is_default", { ascending: false })
    .order("name_ar", { ascending: true })
    .limit(200);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>قوائم الأسعار</h1>
      <p style={{ marginTop: 0, color: "#666" }}>P2 (شريحة 1): إنشاء قوائم الأسعار. ربط الأسعار بالمنتجات/الوحدات يأتي في الشريحة التالية.</p>
      <div style={{ marginBottom: 20 }}><PriceListCreateForm /></div>
      <section style={card}>
        <h2 style={h2}>القوائم</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>افتراضية</th><th style={th}>نشطة</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id}><td style={td}>{r.name_ar}</td><td style={td}>{r.name_en ?? "-"}</td><td style={td}>{r.is_default ? "نعم" : ""}</td><td style={td}>{r.is_active ? "نعم" : "لا"}</td></tr>
              ))}
              {!rows?.length ? <tr><td style={td} colSpan={4}>لا توجد قوائم أسعار بعد.</td></tr> : null}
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
