import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { TaxCreateForm } from "./tax-form";
import { RowActions } from "@/components/row-actions";

export default async function TaxesSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: taxes } = await supabase
    .from("taxes")
    .select("id, name, rate_type, rate_value, is_inclusive, is_active, applies_to, created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false });

  return (
    <main style={{ maxWidth: 1000, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>الضرائب</h1>
      <p style={{ marginTop: 0, color: "#666" }}>الضرائب عامة وقابلة للتهيئة. الافتراضي: غير مفعلة.</p>
      <TaxCreateForm />
      <section style={card}>
        <h2 style={h2}>الضرائب المعرفة</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>النوع</th><th style={th}>القيمة</th><th style={th}>شامل</th><th style={th}>مفعلة</th><th style={th}>النطاق</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(taxes ?? []).map((t) => (
                <tr key={t.id}>
                  <td style={td}>{t.name}</td>
                  <td style={td}>{t.rate_type === "percent" ? "نسبة" : "ثابت"}</td>
                  <td style={td}>{String(t.rate_value)}{t.rate_type === "percent" ? "%" : ""}</td>
                  <td style={td}>{t.is_inclusive ? "نعم" : "لا"}</td>
                  <td style={td}>{t.is_active ? "نعم" : "لا"}</td>
                  <td style={td}>{t.applies_to}</td>
                  <td style={td}><RowActions table="taxes" id={t.id} row={t} fields={[{ name: "name", label: "الاسم" }, { name: "rate_type", label: "النوع" }, { name: "rate_value", label: "القيمة", type: "number" }, { name: "is_inclusive", label: "شامل", type: "checkbox" }, { name: "applies_to", label: "النطاق" }]} /></td>
                </tr>
              ))}
              {!taxes?.length ? <tr><td style={td} colSpan={7}>لا توجد ضرائب معرفة (وهذا الوضع الافتراضي).</td></tr> : null}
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
