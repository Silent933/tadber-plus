import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { PaymentMethodForm } from "./payment-method-form";
import { RowActions } from "@/components/row-actions";

export default async function PaymentMethodsSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: methods } = await supabase
    .from("payment_methods")
    .select("id, name, type, is_active, created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false });

  return (
    <main style={{ maxWidth: 1000, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>طرق الدفع</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أضف طرق الدفع المناسبة للسوق (مثل شام كاش في سوريا).</p>
      <PaymentMethodForm />
      <section style={card}>
        <h2 style={h2}>طرق الدفع المعرفة</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>النوع</th><th style={th}>مفعلة</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(methods ?? []).map((m) => (<tr key={m.id}><td style={td}>{m.name}</td><td style={td}>{m.type}</td><td style={td}>{m.is_active ? "نعم" : "لا"}</td><td style={td}><RowActions table="payment_methods" id={m.id} row={m} fields={[{ name: "name", label: "الاسم" }, { name: "type", label: "النوع" }, { name: "config_json", label: "إعدادات JSON", type: "json" }]} /></td></tr>))}
              {!methods?.length ? <tr><td style={td} colSpan={4}>لا توجد طرق دفع بعد.</td></tr> : null}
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
