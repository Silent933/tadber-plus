import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { EnsureLeaveTypesForm } from "./hr-forms";
import { backRow, card, h2, link, main, muted } from "./ui";

export default async function HrHomePage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const tenant = ctx.profile.tenant_id;
  const [employees, activeEmployees, openLeaves, openAttendance, payrollRuns, shifts, leaveTypes] = await Promise.all([
    supabase.from("hr_employees").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("hr_employees").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "active"),
    supabase.from("hr_leave_requests").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "pending"),
    supabase.from("hr_attendance_logs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).is("clock_out_at", null),
    supabase.from("hr_payroll_runs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("hr_work_shifts").select("id,name").eq("tenant_id", tenant).order("name").limit(50),
    supabase.from("hr_leave_types").select("id,name,code").eq("tenant_id", tenant).order("name").limit(50),
  ]);

  const cards = [
    { href: "/app/hr/employees", title: "الموظفون والعقود", desc: `${activeEmployees.count ?? 0} موظف نشط من ${employees.count ?? 0}` },
    { href: "/app/hr/shifts", title: "الورديات والجداول", desc: `${shifts.data?.length ?? 0} وردية معرّفة` },
    { href: "/app/hr/attendance", title: "الحضور والانصراف", desc: `${openAttendance.count ?? 0} سجل حضور مفتوح` },
    { href: "/app/hr/leaves", title: "الإجازات", desc: `${openLeaves.count ?? 0} طلب قيد الانتظار · ${leaveTypes.data?.length ?? 0} نوع` },
    { href: "/app/hr/advances", title: "السلف", desc: "سلف الموظفين وتسديدها" },
    { href: "/app/hr/documents", title: "المستندات", desc: "عقود وهويات وملفات الموظفين" },
    { href: "/app/hr/payroll", title: "مسير الرواتب", desc: `${payrollRuns.count ?? 0} مسير محفوظ` },
    { href: "/app/hr/event-inbox", title: "صندوق الأحداث", desc: "أحداث HR الواردة" },
  ];

  const loadError = employees.error || activeEmployees.error || openLeaves.error || openAttendance.error || payrollRuns.error || shifts.error || leaveTypes.error;

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>العودة للوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>إدارة الموارد البشرية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>الموظفون والورديات والحضور والإجازات والرواتب في مكان واحد.</p>

      {canManageHr(ctx) ? (
        <section style={{ ...card, marginBottom: 18 }}>
          <h2 style={h2}>التهيئة الأولية</h2>
          {!leaveTypes.data?.length ? <><EnsureLeaveTypesForm /><p style={muted}>ينشئ أنواع الإجازات الافتراضية: سنوية، مرضية، وبدون أجر.</p></> : <p style={muted}>أنواع الإجازات جاهزة ({leaveTypes.data.length} نوع). يمكن إضافة أنواع إضافية من واجهة الإجازات لاحقًا.</p>}
        </section>
      ) : null}

      {loadError ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل بعض البيانات. تأكد من تطبيق مخطط HR.</p> : null}

      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
        {cards.map((c) => (
          <Link key={c.href} href={c.href} style={{ ...card, textDecoration: "none", color: "inherit" }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{c.title}</h2>
            <p style={{ margin: "8px 0 0", color: "#666", fontSize: 14 }}>{c.desc}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
