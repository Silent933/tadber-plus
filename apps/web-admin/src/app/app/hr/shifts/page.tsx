import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { ScheduleForm, ShiftForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, card, clamp, displayDate, h2, link, main, muted, table, td, th } from "../ui";

export default async function HrShiftsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, shiftsResult, schedulesResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_work_shifts").select("id,name,start_time,end_time,break_minutes,grace_minutes,working_days_json,is_active").eq("tenant_id", ctx.profile.tenant_id).order("name").limit(300),
    supabase.from("hr_employee_schedules").select("id,employee_id,shift_id,effective_from,effective_to").eq("tenant_id", ctx.profile.tenant_id).order("effective_from", { ascending: false }).limit(300),
  ]);
  const canManage = canManageHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));
  const shiftNames = new Map(options.shifts.map((s) => [s.id, s.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>الورديات والجداول</h1>
      <p style={{ marginTop: 0, color: "#666" }}>عرّف أوقات العمل واربط الموظفين بالورديات. أيام العمل تُكتب بأرقام 1 (الأحد) إلى 7 (السبت).</p>

      {canManage ? (
        <>
          <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>وردية جديدة</h2><ShiftForm branches={options.branches} /></section>
          <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>تعيين وردية لموظف</h2><ScheduleForm employees={options.employees} shifts={options.shifts} /></section>
        </>
      ) : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>الورديات ({shiftsResult.data?.length ?? 0})</h2>
        {shiftsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الورديات. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الاسم</th><th style={th} scope="col">من</th><th style={th} scope="col">إلى</th><th style={th} scope="col">راحة</th><th style={th} scope="col">سماح تأخير</th><th style={th} scope="col">أيام العمل</th><th style={th} scope="col">الحالة</th></tr></thead>
            <tbody>
              {(shiftsResult.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td style={td}>{s.name}</td>
                  <td style={td} dir="ltr">{String(s.start_time).slice(0, 5)}</td>
                  <td style={td} dir="ltr">{String(s.end_time).slice(0, 5)}</td>
                  <td style={td}>{s.break_minutes} د</td>
                  <td style={td}>{s.grace_minutes} د</td>
                  <td style={{ ...td, ...clamp }} dir="ltr">{Array.isArray(s.working_days_json) ? s.working_days_json.join(",") : "-"}</td>
                  <td style={td}>{s.is_active ? "نشطة" : "معطلة"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shiftsResult.data?.length ? <p style={muted}>لا توجد ورديات بعد. أنشئ أول وردية من النموذج أعلاه.</p> : null}
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>الجداول ({schedulesResult.data?.length ?? 0})</h2>
        {schedulesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الجداول.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">الوردية</th><th style={th} scope="col">من</th><th style={th} scope="col">إلى</th></tr></thead>
            <tbody>
              {(schedulesResult.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td style={td}>{employeeNames.get(s.employee_id) || s.employee_id}</td>
                  <td style={td}>{shiftNames.get(s.shift_id) || s.shift_id}</td>
                  <td style={td}>{displayDate(s.effective_from)}</td>
                  <td style={td}>{displayDate(s.effective_to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!schedulesResult.data?.length ? <p style={muted}>لا توجد تعيينات بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
