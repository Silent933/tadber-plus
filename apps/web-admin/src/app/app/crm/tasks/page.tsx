import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { CompleteTaskForm, TaskForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, badgeColor, card, clamp, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function CrmTasksPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, result] = await Promise.all([
    getCrmOptions(ctx.profile.tenant_id),
    supabase.from("crm_tasks")
      .select("id,title,description,contact_id,lead_id,project_id,assignee_user_id,due_at,priority,status,completed_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("status", { ascending: true })
      .order("due_at", { ascending: true })
      .limit(300),
  ]);
  const names = (rows: Array<{ id: string; label: string }>) => new Map(rows.map((r) => [r.id, r.label]));
  const users = names(options.users);
  const contacts = names(options.contacts);
  const leads = names(options.leads);
  const projects = names(options.projects);
  const canManage = canManageCrm(ctx);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>المهام</h1>
      <p style={{ marginTop: 0, color: "#666" }}>متابعات العملاء ومهام المشاريع، مع مسند وموعد وأولوية.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>مهمة جديدة</h2><TaskForm contacts={options.contacts} leads={options.leads} projects={options.projects} users={options.users} /></section> : null}

      <section style={card}>
        <h2 style={h2}>المهام ({result.data?.length ?? 0})</h2>
        {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المهام. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>المهمة</th><th style={th}>المرتبط</th><th style={th}>المسند</th><th style={th}>الموعد</th><th style={th}>الأولوية</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(result.data ?? []).map((t) => (
                <tr key={t.id}>
                  <td style={td}><b style={clamp}>{t.title}</b>{t.description ? <div style={muted}>{t.description}</div> : null}</td>
                  <td style={td}>{contacts.get(t.contact_id) || leads.get(t.lead_id) || projects.get(t.project_id) || "-"}</td>
                  <td style={td}>{users.get(t.assignee_user_id) || "-"}</td>
                  <td style={td}>{t.due_at ? displayDate(t.due_at) : "-"}</td>
                  <td style={td}>{t.priority === "high" ? "عالية" : t.priority === "low" ? "منخفضة" : "متوسطة"}</td>
                  <td style={td}><span style={{ color: badgeColor(t.status), fontWeight: 600 }}>{statusLabel(t.status)}</span></td>
                  <td style={td}>{canManage && t.status !== "done" ? <CompleteTaskForm taskId={t.id} /> : "—"}</td>
                </tr>
              ))}
              {!result.data?.length ? <tr><td style={td} colSpan={7}>لا توجد مهام بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
