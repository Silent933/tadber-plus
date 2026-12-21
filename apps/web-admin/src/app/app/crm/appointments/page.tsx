import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { ActivityForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, card, clamp, displayDate, h2, link, main, muted, table, td, th } from "../ui";

export default async function CrmAppointmentsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, result] = await Promise.all([
    getCrmOptions(ctx.profile.tenant_id),
    supabase.from("crm_activities")
      .select("id,subject,body,due_at,done_at,contact_id,lead_id,project_id,owner_user_id,created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .eq("type", "meeting")
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(300),
  ]);
  const names = (rows: Array<{ id: string; label: string }>) => new Map(rows.map((r) => [r.id, r.label]));
  const contacts = names(options.contacts);
  const leads = names(options.leads);
  const projects = names(options.projects);
  const users = names(options.users);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>المواعيد</h1>
      <p style={{ marginTop: 0, color: "#666" }}>اجتماعات المتابعة المرتبطة بالعملاء والمشاريع. التذكير التلقائي سيأتي مع خدمة الإشعارات.</p>

      {canManageCrm(ctx) ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>موعد جديد</h2><ActivityForm contacts={options.contacts} leads={options.leads} projects={options.projects} users={options.users} fixedType="meeting" /></section> : null}

      <section style={card}>
        <h2 style={h2}>المواعيد ({result.data?.length ?? 0})</h2>
        {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المواعيد. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الموضوع</th><th style={th}>المرتبط</th><th style={th}>المسؤول</th><th style={th}>الموعد</th><th style={th}>تم</th></tr></thead>
            <tbody>
              {(result.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td style={td}><b style={clamp}>{a.subject}</b>{a.body ? <div style={muted}>{a.body}</div> : null}</td>
                  <td style={td}>{contacts.get(a.contact_id) || leads.get(a.lead_id) || projects.get(a.project_id) || "-"}</td>
                  <td style={td}>{users.get(a.owner_user_id) || "-"}</td>
                  <td style={td}>{displayDate(a.due_at)}</td>
                  <td style={td}>{a.done_at ? displayDate(a.done_at) : "لم يحدث بعد"}</td>
                </tr>
              ))}
              {!result.data?.length ? <tr><td style={td} colSpan={5}>لا توجد مواعيد بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
