import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { ProjectForm, ProjectMemberForm, ProjectNoteForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, badgeColor, card, clamp, displayDate, h2, link, main, money, muted, statusLabel, table, td, th } from "../ui";

export default async function CrmProjectsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const tenant = ctx.profile.tenant_id;
  const [options, projects, members, notes, tasks] = await Promise.all([
    getCrmOptions(tenant),
    supabase.from("crm_projects")
      .select("id,name,code,customer_id,status,start_date,due_date,budget,manager_user_id,branch_id,notes,created_at")
      .eq("tenant_id", tenant).order("created_at", { ascending: false }).limit(300),
    supabase.from("crm_project_members").select("id,project_id,user_id,role").eq("tenant_id", tenant).limit(1000),
    supabase.from("crm_project_notes").select("id,project_id,note,created_by,created_at").eq("tenant_id", tenant).order("created_at", { ascending: false }).limit(1000),
    supabase.from("crm_tasks").select("id,project_id,title,status,due_at,assignee_user_id").eq("tenant_id", tenant).limit(1000),
  ]);
  const names = (rows: Array<{ id: string; label: string }>) => new Map(rows.map((r) => [r.id, r.label]));
  const users = names(options.users);
  const contacts = names(options.contacts);
  const canManage = canManageCrm(ctx);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>المشاريع</h1>
      <p style={{ marginTop: 0, color: "#666" }}>مشاريع العملاء مع الفريق والمهام والملاحظات في ملف واحد.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>مشروع جديد</h2><ProjectForm contacts={options.contacts} users={options.users} branches={options.branches} /></section> : null}

      <section style={card}>
        <h2 style={h2}>المشاريع ({projects.data?.length ?? 0})</h2>
        {projects.error || members.error || notes.error || tasks.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المشاريع. تأكد من تطبيق إعداد CRM.</p> : null}
        {(projects.data ?? []).map((p) => {
          const projectMembers = (members.data ?? []).filter((m) => m.project_id === p.id);
          const projectNotes = (notes.data ?? []).filter((n) => n.project_id === p.id);
          const projectTasks = (tasks.data ?? []).filter((t) => t.project_id === p.id);
          return (
            <details key={p.id} style={{ border: "1px solid #e5e5e0", borderRadius: 10, padding: 12, marginBottom: 12, background: "#fafaf8" }}>
              <summary style={{ cursor: "pointer", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", fontWeight: 600 }}>
                <span style={clamp}>{p.name}</span>
                <bdi dir="ltr" style={money}>{p.code}</bdi>
                <span style={{ color: badgeColor(p.status) }}>{statusLabel(p.status)}</span>
                <span style={muted}>{contacts.get(p.customer_id) || "بدون عميل"} · {users.get(p.manager_user_id) || "بدون مدير"}</span>
              </summary>
              <div style={{ marginTop: 12, display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,260px),1fr))" }}>
                <div style={{ ...card, background: "#fff" }}>
                  <h3 style={{ margin: "0 0 8", fontSize: 15 }}>تفاصيل</h3>
                  <p style={muted}>البداية: {p.start_date || "-"} · الاستحقاق: {p.due_date || "-"}</p>
                  <p style={muted}>الميزانية: <span dir="ltr">{Number(p.budget).toFixed(2)}</span></p>
                  {p.notes ? <p style={muted}>{p.notes}</p> : null}
                  <div style={{ overflowX: "auto" }}>
                    <table style={table}>
                      <thead><tr><th style={th}>المهام</th><th style={th}>الحالة</th><th style={th}>الموعد</th></tr></thead>
                      <tbody>
                        {projectTasks.map((t) => <tr key={t.id}><td style={td}>{t.title}</td><td style={td}>{statusLabel(t.status)}</td><td style={td}>{t.due_at ? displayDate(t.due_at) : "-"}</td></tr>)}
                        {!projectTasks.length ? <tr><td style={td} colSpan={3}>لا توجد مهام لهذا المشروع.</td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div style={{ ...card, background: "#fff" }}>
                  <h3 style={{ margin: "0 0 8", fontSize: 15 }}>الفريق ({projectMembers.length})</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                    {projectMembers.map((m) => <span key={m.id} style={{ border: "1px solid #e5e5e0", borderRadius: 999, padding: "4px 10px", fontSize: 12 }}>{users.get(m.user_id) || m.user_id}{m.role ? ` (${m.role})` : ""}</span>)}
                    {!projectMembers.length ? <span style={muted}>لا يوجد أعضاء بعد.</span> : null}
                  </div>
                  {canManage ? <ProjectMemberForm projectId={p.id} users={options.users} /> : null}
                </div>
                <div style={{ ...card, background: "#fff" }}>
                  <h3 style={{ margin: "0 0 8", fontSize: 15 }}>الملاحظات ({projectNotes.length})</h3>
                  {projectNotes.map((n) => <p key={n.id} style={{ ...muted, borderBottom: "1px solid #f0f0ee", paddingBottom: 6 }}>{n.note} <span style={{ color: "#999" }}>— {displayDate(n.created_at)}</span></p>)}
                  {!projectNotes.length ? <p style={muted}>لا توجد ملاحظات بعد.</p> : null}
                  {canManage ? <ProjectNoteForm projectId={p.id} /> : null}
                </div>
              </div>
            </details>
          );
        })}
        {!projects.data?.length ? <p style={muted}>لا توجد مشاريع بعد.</p> : null}
      </section>
    </main>
  );
}
