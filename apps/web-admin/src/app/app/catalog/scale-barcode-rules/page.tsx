import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { RowActions } from "@/components/row-actions";
import { ScaleRuleForm } from "./rule-form";
import { DecodeTest } from "./decode-test";

export default async function ScaleBarcodeRulesPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: rules, error } = await supabase.from("scale_barcode_rules")
    .select("id,name_ar,name_en,barcode_type,regex_pattern,weight_group,price_group,priority,is_active")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("priority", { ascending: false })
    .order("name_ar", { ascending: true })
    .limit(200);

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/catalog/products" style={{ color: "#1f6f43" }}>← المنتجات</Link></div>
      <h1 style={{ marginBottom: 8 }}>قواعد باركود الميزان</h1>
      <p style={{ marginTop: 0, color: "#666" }}>نماذج Regex لفك الوزن/السعر من باركود الميزان، مع اختبار مباشر. التطبيق الفعلي في نقطة البيع يتم عبر الباركود الأساسي أو الباركود الإضافي.</p>
      {error ? <p style={{ color: "#b42318", fontSize: 13 }}>{error.message}</p> : null}

      <div style={{ ...grid2, marginTop: 16 }}>
        <section style={card}>
          <h2 style={h2}>القواعد</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr><th style={th}>الاسم</th><th style={th}>النوع</th><th style={th}>النمط</th><th style={th}>أولوية</th><th style={th}>مفعلة</th><th style={th}>إجراءات</th></tr></thead>
              <tbody>
                {(rules ?? []).map((r) => (
                  <tr key={r.id}>
                    <td style={td}>{r.name_ar}</td>
                    <td style={td}>{r.barcode_type}</td>
                    <td style={td}><code style={{ fontSize: 11 }}>{r.regex_pattern}</code></td>
                    <td style={td}>{r.priority}</td>
                    <td style={td}>{r.is_active ? "نعم" : "لا"}</td>
                    <td style={td}><RowActions table="scale_barcode_rules" id={r.id} row={r} fields={[{ name: "name_ar", label: "عربي" }, { name: "name_en", label: "إنجليزي" }, { name: "regex_pattern", label: "Regex" }, { name: "weight_group", label: "مجموعة الوزن", type: "number" }, { name: "price_group", label: "مجموعة السعر", type: "number" }, { name: "priority", label: "الأولوية", type: "number" }]} /></td>
                  </tr>
                ))}
                {!rules?.length ? <tr><td style={td} colSpan={6}>لا توجد قواعد بعد.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ display: "grid", gap: 16 }}>
          <section style={card}>
            <h2 style={h2}>إضافة قاعدة</h2>
            <ScaleRuleForm />
          </section>
          <section style={card}>
            <h2 style={h2}>اختبار فك الباركود</h2>
            <DecodeTest rules={(rules ?? []).map((r) => ({ id: r.id, name_ar: r.name_ar, barcode_type: r.barcode_type, regex_pattern: r.regex_pattern, weight_group: r.weight_group, price_group: r.price_group }))} />
          </section>
        </div>
      </div>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const grid2: React.CSSProperties = { display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))" };
