import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting, canCloseAccountingPeriod, canReopenAccountingPeriod } from "@/lib/guards";
import { AccountingStatusBadge } from "@/components/accounting-status-badge";
import { PeriodCreateForm } from "./period-form";
import { ClosePeriodButton, LockPeriodButton, ReopenPeriodButton } from "./period-row-actions";

export default async function AccountingPeriodsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const canClose = canCloseAccountingPeriod(ctx);
  const canReopen = canReopenAccountingPeriod(ctx);
  const supabase = createClient();
  const { data: periods, error } = await supabase
    .from("fiscal_periods")
    .select("id,name,start_date,end_date,status,closed_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("start_date", { ascending: false })
    .limit(100);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>الفترات المالية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أنشئ فترة مالية واعرض حالتها. الإغلاق يمنع الترحيل، والقفل وإعادة الفتح محصوران بصلاحية عليا مع سبب موثّق.</p>

      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><PeriodCreateForm /></div> : null}

      <section style={card}>
        <h2 style={h2}>الفترات ({periods?.length ?? 0})</h2>
        {error ? <p role="alert" style={{ color: "#a33" }}>تعذّر تحميل الفترات. تأكد من اكتمال إعداد المحاسبة.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>من</th><th style={th}>إلى</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(periods ?? []).map((p) => (
                <tr key={p.id}>
                  <td style={td}>{p.name}</td>
                  <td style={td}><bdi dir="ltr">{p.start_date}</bdi></td>
                  <td style={td}><bdi dir="ltr">{p.end_date}</bdi></td>
                  <td style={td}><AccountingStatusBadge value={p.status} /></td>
                  <td style={td}>
                    <div style={{ display: "grid", gap: 6 }}>
                      {canClose && p.status === "open" ? <ClosePeriodButton periodId={p.id} /> : null}
                      {canReopen && (p.status === "open" || p.status === "closed") ? <LockPeriodButton periodId={p.id} /> : null}
                      {canReopen && (p.status === "closed" || p.status === "locked") ? <ReopenPeriodButton periodId={p.id} /> : null}
                      {p.status === "closed" ? <span style={{ color: "#777", fontSize: 12 }}>مغلقة — لا يمكن الترحيل عليها</span> : null}
                      {p.status === "locked" ? <span style={{ color: "#777", fontSize: 12 }}>مقفلة — لا يمكن الترحيل عليها</span> : null}
                      {!canClose && !canReopen ? <span style={{ color: "#777", fontSize: 12 }}>عرض فقط</span> : null}
                    </div>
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
