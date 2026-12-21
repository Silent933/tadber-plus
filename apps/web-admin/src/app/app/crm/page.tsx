import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { EnsurePipelineForm } from "./crm-forms";
import { backRow, card, h2, link, main, muted } from "./ui";

export default async function CrmHomePage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const tenant = ctx.profile.tenant_id;
  const [contacts, leads, openLeads, tasks, openTasks, quotes, projects, pipelines, stages] = await Promise.all([
    supabase.from("crm_contacts").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("crm_leads").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("crm_leads").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "open"),
    supabase.from("crm_tasks").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("crm_tasks").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).neq("status", "done"),
    supabase.from("crm_quotes").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("crm_projects").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("crm_pipelines").select("id,name,is_default").eq("tenant_id", tenant).order("name").limit(50),
    supabase.from("crm_pipeline_stages").select("id,name,order_no,is_closed").eq("tenant_id", tenant).order("order_no").limit(50),
  ]);

  const cards = [
    { href: "/app/crm/leads", title: "العملاء المحتملون", desc: `إجمالي ${leads.count ?? 0} · مفتوح ${openLeads.count ?? 0}` },
    { href: "/app/crm/contacts", title: "جهات الاتصال", desc: `${contacts.count ?? 0} جهة اتصال مسجلة` },
    { href: "/app/crm/tasks", title: "المهام", desc: `${openTasks.count ?? 0} مهمة غير مكتملة من ${tasks.count ?? 0}` },
    { href: "/app/crm/appointments", title: "المواعيد", desc: "جدّل اجتماعات المتابعة" },
    { href: "/app/crm/activities", title: "سجل التواصل", desc: "اتصالات ورسائل وملاحظات" },
    { href: "/app/crm/quotes", title: "عروض الأسعار", desc: `${quotes.count ?? 0} عرض محفوظ` },
    { href: "/app/crm/projects", title: "المشاريع", desc: `${projects.count ?? 0} مشروع نشط/مخطط` },
    { href: "/app/crm/attachments", title: "المرفقات", desc: "ملفات مرتبطة بالكيانات" },
    { href: "/app/crm/event-inbox", title: "صندوق الأحداث", desc: "أحداث CRM الواردة" },
  ];

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>العودة للوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>إدارة العملاء والمشاريع</h1>
      <p style={{ marginTop: 0, color: "#666" }}>العملاء المحتملون والمتابعة والعروض والمشاريع في مكان واحد.</p>

      {canManageCrm(ctx) ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>مسار المبيعات</h2>{!pipelines.data?.length ? <><EnsurePipelineForm /><p style={muted}>ينشئ المسار الافتراضي: جديد، تم التواصل، عرض سعر، تفاوض، تم الفوز، تم الخسارة.</p></> : <p style={muted}>المسار مُجهّز ({pipelines.data.length} مسار، {stages.data?.length ?? 0} مرحلة). ستُضاف إدارة مسارات إضافية لاحقًا.</p>}</section> : null}

      <section style={{ ...card, marginBottom: 18 }}>
        <h2 style={h2}>المراحل الحالية</h2>
        {pipelines.error || stages.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المسار. تأكد من تطبيق إعداد CRM.</p> : null}
        {(pipelines.data ?? []).map((p) => (
          <div key={p.id} style={{ marginBottom: 10 }}>
            <b style={{ fontSize: 14 }}>{p.name}{p.is_default ? " (افتراضي)" : ""}</b>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
              {(stages.data ?? []).filter((s) => s.order_no >= 1).slice(0, 6).map((s) => <span key={s.id} style={{ border: "1px solid #e5e5e0", borderRadius: 999, padding: "4px 10px", fontSize: 12 }}>{s.name}</span>)}
            </div>
          </div>
        ))}
        {!pipelines.data?.length ? <p style={muted}>لا يوجد مسار بعد. استخدم زر تجهيز المسار الافتراضي.</p> : null}
      </section>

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
