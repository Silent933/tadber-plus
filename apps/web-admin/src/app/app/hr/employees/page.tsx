import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { ContractForm, EmployeeForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, badgeColor, card, displayDate, h2, link, main, money, muted, statusLabel, table, td, th } from "../ui";

export default async function HrEmployeesPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, employeesResult, contractsResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_employees").select("id,employee_code,full_name,phone,job_title,hire_date,status,base_salary,currency_code,branch_id").eq("tenant_id", ctx.profile.tenant_id).order("employee_code").limit(300),
    supabase.from("hr_employment_contracts").select("id,employee_id,contract_type,start_date,end_date,salary_amount,status").eq("tenant_id", ctx.profile.tenant_id).order("start_date", { ascending: false }).limit(300),
  ]);
  const canManage = canManageHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>الموظفون والعقود</h1>
      <p style={{ marginTop: 0, color: "#666" }}>بيانات الموظفين وعقودهم والرواتب الأساسية.</p>

      {canManage ? (
        <section style={{ ...card, marginBottom: 18 }}>
          <h2 style={h2}>إضافة موظف</h2>
          <EmployeeForm users={options.users} branches={options.branches} />
        </section>
      ) : null}

      {canManage && options.employees.length ? (
        <section style={{ ...card, marginBottom: 18 }}>
          <h2 style={h2}>عقد جديد</h2>
          <ContractForm employees={options.employees} />
        </section>
      ) : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>الموظفون ({employeesResult.data?.length ?? 0})</h2>
        {employeesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الموظفين. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الرمز</th><th style={th} scope="col">الاسم</th><th style={th} scope="col">المسمى</th><th style={th} scope="col">التوظيف</th><th style={th} scope="col">الراتب</th><th style={th} scope="col">الحالة</th></tr></thead>
            <tbody>
              {(employeesResult.data ?? []).map((e) => (
                <tr key={e.id}>
                  <td style={td} dir="ltr">{e.employee_code}</td>
                  <td style={td}>{e.full_name}{e.phone ? <div style={muted} dir="ltr">{e.phone}</div> : null}</td>
                  <td style={td}>{e.job_title || "-"}</td>
                  <td style={td}>{displayDate(e.hire_date)}</td>
                  <td style={{ ...td, ...money }}>{Number(e.base_salary).toFixed(2)} {e.currency_code}</td>
                  <td style={{ ...td, color: badgeColor(e.status) }}>{statusLabel(e.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!employeesResult.data?.length ? <p style={muted}>لا يوجد موظفون بعد. أضف أول موظف من النموذج أعلاه.</p> : null}
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>العقود ({contractsResult.data?.length ?? 0})</h2>
        {contractsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل العقود.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">النوع</th><th style={th} scope="col">البداية</th><th style={th} scope="col">النهاية</th><th style={th} scope="col">الراتب</th><th style={th} scope="col">الحالة</th></tr></thead>
            <tbody>
              {(contractsResult.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td style={td}>{employeeNames.get(c.employee_id) || c.employee_id}</td>
                  <td style={td}>{statusLabel(c.contract_type)}</td>
                  <td style={td}>{displayDate(c.start_date)}</td>
                  <td style={td}>{displayDate(c.end_date)}</td>
                  <td style={{ ...td, ...money }}>{Number(c.salary_amount).toFixed(2)}</td>
                  <td style={{ ...td, color: badgeColor(c.status) }}>{statusLabel(c.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!contractsResult.data?.length ? <p style={muted}>لا توجد عقود مسجلة بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
