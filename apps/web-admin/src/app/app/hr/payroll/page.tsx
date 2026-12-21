import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManagePayroll } from "@/lib/guards";
import { PayrollDecisionForm, PayrollGenerateForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, badgeColor, card, h2, link, main, money, muted, statusLabel, table, td, th } from "../ui";

export default async function HrPayrollPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, runsResult, itemsResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_payroll_runs").select("id,period_month,branch_id,status,currency_code,total_gross,total_advances,total_net,notes,posted_at,event_id").eq("tenant_id", ctx.profile.tenant_id).order("period_month", { ascending: false }).limit(100),
    supabase.from("hr_payroll_items").select("id,payroll_run_id,employee_id,basic_salary,overtime_total,advances_total,net_salary").eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(500),
  ]);
  const canPayroll = canManagePayroll(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>مسير الرواتب</h1>
      <p style={{ marginTop: 0, color: "#666" }}>مسير idempotent لكل شهر/فرع. الترحيل يُسجّل حدث <code dir="ltr">hr.payroll.posted</code> فقط دون قيد محاسبي مباشر.</p>

      {canPayroll ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>إنشاء مسير</h2><PayrollGenerateForm branches={options.branches} /></section>
      ) : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>المسيرات ({runsResult.data?.length ?? 0})</h2>
        {runsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المسيرات. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الشهر</th><th style={th} scope="col">الحالة</th><th style={th} scope="col">الإجمالي</th><th style={th} scope="col">السلف</th><th style={th} scope="col">الصافي</th><th style={th} scope="col">إجراء</th></tr></thead>
            <tbody>
              {(runsResult.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td} dir="ltr">{String(r.period_month).slice(0, 7)}</td>
                  <td style={{ ...td, color: badgeColor(r.status) }}>{statusLabel(r.status)}</td>
                  <td style={{ ...td, ...money }}>{Number(r.total_gross).toFixed(2)}</td>
                  <td style={{ ...td, ...money }}>{Number(r.total_advances).toFixed(2)}</td>
                  <td style={{ ...td, ...money }}>{Number(r.total_net).toFixed(2)} {r.currency_code}</td>
                  <td style={td}>
                    {canPayroll ? <PayrollDecisionForm runId={r.id} /> : <span style={muted}>-</span>}
                    {r.notes ? <div style={muted}>{r.notes}</div> : null}
                    {r.event_id ? <div style={muted} dir="ltr">{String(r.event_id).slice(0, 8)}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!runsResult.data?.length ? <p style={muted}>لا توجد مسيرات بعد. أنشئ مسير الشهر من النموذج أعلاه.</p> : null}
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>بنود المسير ({itemsResult.data?.length ?? 0})</h2>
        {itemsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل البنود.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">الأساسي</th><th style={th} scope="col">إضافي</th><th style={th} scope="col">سلف</th><th style={th} scope="col">الصافي</th></tr></thead>
            <tbody>
              {(itemsResult.data ?? []).map((it) => (
                <tr key={it.id}>
                  <td style={td}>{employeeNames.get(it.employee_id) || it.employee_id}</td>
                  <td style={{ ...td, ...money }}>{Number(it.basic_salary).toFixed(2)}</td>
                  <td style={{ ...td, ...money }}>{Number(it.overtime_total).toFixed(2)}</td>
                  <td style={{ ...td, ...money }}>{Number(it.advances_total).toFixed(2)}</td>
                  <td style={{ ...td, ...money }}>{Number(it.net_salary).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!itemsResult.data?.length ? <p style={muted}>لا توجد بنود بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
