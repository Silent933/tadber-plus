import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { PeriodCreateForm } from "./period-form";
import { closeFiscalPeriodAction } from "./actions";

export default async function AccountingPeriodsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: periods, error } = await supabase
    .from("fiscal_periods")
    .select("id,name,start_date,end_date,status,closed_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("start_date", { ascending: false })
    .limit(100);

  async function closeAction(formData: FormData) {
    "use server";
    await closeFiscalPeriodAction({}, formData);
  }

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>الفترات المالية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>فتح/إغلاق الفترات (P4-A2). إغلاق الفترة يتم عبر RPC مسودة.</p>

      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><PeriodCreateForm /></div> : null}

      <section style={card}>
        <h2 style={h2}>الفترات ({periods?.length ?? 0})</h2>
        {error ? <p style={{ color: "#a33" }}>تعذر تحميل الفترات. إذا لم تُطبق مسودات SQL بعد فهذا متوقع.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>من</th><th style={th}>إلى</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(periods ?? []).map((p) => (
                <tr key={p.id}>
                  <td style={td}>{p.name}</td>
                  <td style={td}>{p.start_date}</td>
                  <td style={td}>{p.end_date}</td>
                  <td style={td}>{p.status === "open" ? "مفتوحة" : p.status === "closed" ? "مغلقة" : p.status}</td>
                  <td style={td}>
                    {canManageAccounting(ctx) && p.status === "open" ? (
                      <form action={closeAction}><input type="hidden" name="period_id" value={p.id} /><button type="submit" style={btnSmall}>إغلاق</button></form>
                    ) : <span style={{ color: "#777" }}>-</span>}
                  </td>
                </tr>
              ))}
              {!periods?.length ? <tr><td style={td} colSpan={5}>لا توجد فترات بعد.</td></tr> : null}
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
const btnSmall: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
