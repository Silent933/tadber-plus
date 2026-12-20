import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { SequenceForm } from "./sequence-form";
import { RowActions } from "@/components/row-actions";

export default async function SequencesSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: sequences }, { data: branches }] = await Promise.all([
    supabase
      .from("sequences")
      .select("id, branch_id, doc_type, prefix, padding, next_number, reset_policy, created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("doc_type", { ascending: true }),
    supabase
      .from("branches")
      .select("id, name")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("name", { ascending: true })
  ]);

  const branchName = new Map((branches ?? []).map((b) => [b.id, b.name]));

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>سلاسل الترقيم</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تحديد ترقيم الفواتير والسندات لكل نوع مستند (وعلى مستوى الفرع عند الحاجة).</p>
      <SequenceForm branches={(branches ?? []).map((b) => ({ id: b.id, name: b.name }))} />
      <section style={card}>
        <h2 style={h2}>السلاسل الحالية</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>المستند</th><th style={th}>الفرع</th><th style={th}>البادئة</th><th style={th}>Padding</th><th style={th}>التالي</th><th style={th}>إعادة الترقيم</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(sequences ?? []).map((s) => (
                <tr key={s.id}>
                  <td style={td}>{s.doc_type}</td>
                  <td style={td}>{s.branch_id ? (branchName.get(s.branch_id) ?? s.branch_id) : "كل الفروع"}</td>
                  <td style={td}>{s.prefix ?? "-"}</td>
                  <td style={td}>{s.padding}</td>
                  <td style={td}>{s.next_number}</td>
                  <td style={td}>{s.reset_policy}</td>
                  <td style={td}><RowActions table="sequences" id={s.id} row={s} fields={[{ name: "prefix", label: "البادئة" }, { name: "next_number", label: "الرقم التالي", type: "number" }, { name: "padding", label: "Padding", type: "number" }, { name: "reset_policy", label: "إعادة الترقيم" }]} activeField="" /></td>
                </tr>
              ))}
              {!sequences?.length ? <tr><td style={td} colSpan={7}>لا توجد سلاسل ترقيم بعد.</td></tr> : null}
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
