import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr, canManageHr } from "@/lib/guards";
import { DocumentForm } from "../hr-forms";
import { getHrOptions } from "../data";
import { backRow, card, clamp, displayDate, h2, link, main, muted, table, td, th } from "../ui";

export default async function HrDocumentsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, documentsResult] = await Promise.all([
    getHrOptions(ctx.profile.tenant_id),
    supabase.from("hr_documents").select("id,employee_id,doc_type,file_name,file_url,expires_at,created_at").eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(300),
  ]);
  const canManage = canManageHr(ctx);
  const employeeNames = new Map(options.employees.map((e) => [e.id, e.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>مستندات الموظفين</h1>
      <p style={{ marginTop: 0, color: "#666" }}>اربط العقود والهويات والشهادات بملفات خارجية. يُخزَّن الرابط فقط، لا الأسرار.</p>

      {canManage ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>مستند جديد</h2><DocumentForm employees={options.employees} /></section>
      ) : null}
      {canManage && !options.employees.length ? <p style={{ color: "#92400e" }}>أضف موظفًا أولًا من صفحة <Link href="/app/hr/employees" style={link}>الموظفين</Link>.</p> : null}

      <section style={card}>
        <h2 style={h2}>المستندات ({documentsResult.data?.length ?? 0})</h2>
        {documentsResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المستندات. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">الموظف</th><th style={th} scope="col">النوع</th><th style={th} scope="col">الملف</th><th style={th} scope="col">الانتهاء</th></tr></thead>
            <tbody>
              {(documentsResult.data ?? []).map((d) => (
                <tr key={d.id}>
                  <td style={td}>{employeeNames.get(d.employee_id) || d.employee_id}</td>
                  <td style={td}>{d.doc_type}</td>
                  <td style={{ ...td, ...clamp }}><a href={d.file_url} target="_blank" rel="noreferrer" style={link} dir="ltr">{d.file_name || d.file_url}</a></td>
                  <td style={td}>{displayDate(d.expires_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!documentsResult.data?.length ? <p style={muted}>لا توجد مستندات مسجلة بعد.</p> : null}
        </div>
      </section>
    </main>
  );
}
