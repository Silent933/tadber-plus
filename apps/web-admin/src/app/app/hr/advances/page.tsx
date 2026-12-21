import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { AdvanceForm, SettleAdvanceForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, badgeColor, card, displayDate, h2, link, main, money, muted, statusLabel, table, td, th } from "../ui";

export default async function HrAdvancesPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, advancesResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_employee_advances").select("id,employee_id,amount,currency_code,advance_date,status,note").eq("tenant_id", ctx.profile.tenant_id).order("advance_date", { ascending: false }).limit(300),
  ]);
  const canManage = canManageHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>سلف الموظفين</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تُسجَّل السلف النشطة وتُخصم تلقائيًا من مسير الرواتب حتى تاريخه.</p>

      {canManage ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>سلفة جديدة</h2><AdvanceForm employees={options.employees} /></section>
      ) : null}
      {canManage && !options.employees.length ? <p style={{ color: "#92400e" }}>أضف موظفًا أولًا من صفحة <Link href="/app/hr/employees" style={link}>الموظفين</Link>.</p> : null}

      <section style={card}>
        <h2 style={h2}>السلف ({advancesResult.data?.length ?? 0})</h2>
        {advancesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل السلف. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">المبلغ</th><th style={th} scope="col">التاريخ</th><th style={th} scope="col">الحالة</th><th style={th} scope="col">ملاحظة</th><th style={th} scope="col">إجراء</th></tr></thead>
            <tbody>
              {(advancesResult.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td style={td}>{employeeNames.get(a.employee_id) || a.employee_id}</td>
                  <td style={{ ...td, ...money }}>{Number(a.amount).toFixed(2)} {a.currency_code}</td>
                  <td style={td}>{displayDate(a.advance_date)}</td>
                  <td style={{ ...td, color: badgeColor(a.status) }}>{statusLabel(a.status)}</td>
                  <td style={td}>{a.note || "-"}</td>
                  <td style={td}>{canManage && a.status === "active" ? <SettleAdvanceForm advanceId={a.id} /> : <span style={muted}>-</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!advancesResult.data?.length ? <p style={muted}>لا توجد سلف مسجلة بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
