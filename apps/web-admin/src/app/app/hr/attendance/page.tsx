import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { CheckInForm, CheckOutForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, badgeColor, card, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function HrAttendancePage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, logsResult, daysResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_attendance_logs").select("id,employee_id,work_date,clock_in_at,clock_out_at,method,device_id,source_ref,status,note").eq("tenant_id", ctx.profile.tenant_id).order("clock_in_at", { ascending: false }).limit(200),
    supabase.from("hr_attendance_days").select("id,employee_id,work_date,scheduled_minutes,worked_minutes,late_minutes,overtime_minutes,status").eq("tenant_id", ctx.profile.tenant_id).order("work_date", { ascending: false }).limit(200),
  ]);
  const canManage = canManageHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>الحضور والانصراف</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سجّل الدخول والخروج يدويًا أو عبر QR/جهاز. رمز المصدر (source_ref) يمنع تكرار التسجيل عند المزامنة.</p>

      {canManage ? (
        <>
          <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>تسجيل حضور</h2><CheckInForm employees={options.employees} branches={options.branches} /></section>
          <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>تسجيل انصراف</h2><CheckOutForm employees={options.employees} /></section>
        </>
      ) : null}
      {canManage && !options.employees.length ? <p style={{ color: "#92400e" }}>أضف موظفًا أولًا من صفحة <Link href="/app/hr/employees" style={link}>الموظفين</Link>.</p> : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>سجل الحضور ({logsResult.data?.length ?? 0})</h2>
        {logsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل السجل. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">التاريخ</th><th style={th} scope="col">الدخول</th><th style={th} scope="col">الخروج</th><th style={th} scope="col">الطريقة</th><th style={th} scope="col">الحالة</th></tr></thead>
            <tbody>
              {(logsResult.data ?? []).map((l) => (
                <tr key={l.id}>
                  <td style={td}>{employeeNames.get(l.employee_id) || l.employee_id}</td>
                  <td style={td}>{displayDate(l.work_date)}</td>
                  <td style={td} dir="ltr">{displayDate(l.clock_in_at)}</td>
                  <td style={td} dir="ltr">{l.clock_out_at ? displayDate(l.clock_out_at) : "مفتوح"}</td>
                  <td style={td}>{statusLabel(l.method)}</td>
                  <td style={{ ...td, color: badgeColor(l.status) }}>{statusLabel(l.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logsResult.data?.length ? <p style={muted}>لا توجد سجلات حضور بعد.</p> : null}
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>الملخص اليومي ({daysResult.data?.length ?? 0})</h2>
        {daysResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الملخص.</p> : null}
        <p style={muted}>يُحدَّث تلقائيًا من سجلات الحضور عند الدخول/الخروج أو اعتماد إجازة.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">التاريخ</th><th style={th} scope="col">المجدول</th><th style={th} scope="col">العمل</th><th style={th} scope="col">تأخير</th><th style={th} scope="col">إضافي</th><th style={th} scope="col">الحالة</th></tr></thead>
            <tbody>
              {(daysResult.data ?? []).map((d) => (
                <tr key={d.id}>
                  <td style={td}>{employeeNames.get(d.employee_id) || d.employee_id}</td>
                  <td style={td}>{displayDate(d.work_date)}</td>
                  <td style={td} dir="ltr">{d.scheduled_minutes}</td>
                  <td style={td} dir="ltr">{d.worked_minutes}</td>
                  <td style={td} dir="ltr">{d.late_minutes}</td>
                  <td style={td} dir="ltr">{d.overtime_minutes}</td>
                  <td style={{ ...td, color: badgeColor(d.status) }}>{statusLabel(d.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!daysResult.data?.length ? <p style={muted}>لا يوجد ملخص يومي بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
