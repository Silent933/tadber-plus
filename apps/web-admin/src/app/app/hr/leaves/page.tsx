import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr, canApproveHr } from "@/lib/guards";
import { EnsureLeaveTypesForm, LeaveDecisionForm, LeaveRequestForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, badgeColor, card, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function HrLeavesPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, leaveTypesResult, leavesResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_leave_types").select("id,name,code,is_paid,annual_quota,is_active").eq("tenant_id", ctx.profile.tenant_id).order("name").limit(100),
    supabase.from("hr_leave_requests").select("id,employee_id,leave_type_id,start_date,end_date,days_count,reason,status,approved_at").eq("tenant_id", ctx.profile.tenant_id).order("start_date", { ascending: false }).limit(300),
  ]);
  const canManage = canManageHr(ctx);
  const canApprove = canApproveHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));
  const typeNames = new Map(leaveTypesResult.data?.map((t) => [t.id, t.name]) ?? []);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>الإجازات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أنواع الإجازات وطلباتها واعتمادها. الاعتماد يتحقق من الرصيد السنوي ويحدّث سجل الحضور.</p>

      {canManage && !leaveTypesResult.data?.length ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>أنواع الإجازات</h2><EnsureLeaveTypesForm /></section>
      ) : null}

      {canManage && options.employees.length && options.leaveTypes.length ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>طلب إجازة جديد</h2><LeaveRequestForm employees={options.employees} leaveTypes={options.leaveTypes} /></section>
      ) : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>الأنواع المتاحة ({leaveTypesResult.data?.length ?? 0})</h2>
        {leaveTypesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الأنواع. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {(leaveTypesResult.data ?? []).map((t) => (
            <span key={t.id} style={{ border: "1px solid #e5e5e0", borderRadius: 999, padding: "4px 10px", fontSize: 12 }}>
              {t.name} · {t.is_paid ? "مدفوعة" : "بدون أجر"} · {t.annual_quota} يوم/سنة
            </span>
          ))}
        </div>
        {!leaveTypesResult.data?.length ? <p style={muted}>لا توجد أنواع بعد. استخدم زر التجهيز أعلاه.</p> : null}
      </section>

      <section style={card}>
        <h2 style={h2}>الطلبات ({leavesResult.data?.length ?? 0})</h2>
        {leavesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الطلبات.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">النوع</th><th style={th} scope="col">من</th><th style={th} scope="col">إلى</th><th style={th} scope="col">الأيام</th><th style={th} scope="col">الحالة</th><th style={th} scope="col">إجراء</th></tr></thead>
            <tbody>
              {(leavesResult.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td}>{employeeNames.get(r.employee_id) || r.employee_id}</td>
                  <td style={td}>{typeNames.get(r.leave_type_id) || r.leave_type_id}</td>
                  <td style={td}>{displayDate(r.start_date)}</td>
                  <td style={td}>{displayDate(r.end_date)}</td>
                  <td style={td} dir="ltr">{r.days_count}</td>
                  <td style={{ ...td, color: badgeColor(r.status) }}>{statusLabel(r.status)}</td>
                  <td style={td}>
                    {canApprove && r.status === "pending" ? <LeaveDecisionForm requestId={r.id} /> : <span style={muted}>{r.approved_at ? displayDate(r.approved_at) : "-"}</span>}
                    {r.reason ? <div style={muted}>{r.reason}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!leavesResult.data?.length ? <p style={muted}>لا توجد طلبات إجازة بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
