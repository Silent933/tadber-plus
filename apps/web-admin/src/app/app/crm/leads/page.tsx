import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { EnsurePipelineForm, LeadForm, LeadStageForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, badgeColor, card, clamp, displayDate, h2, kanban, link, main, muted, statusLabel } from "../ui";

export default async function CrmLeadsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, stagesResult, leadsResult] = await Promise.all([
    getCrmOptions(ctx.profile.tenant_id),
    supabase.from("crm_pipeline_stages").select("id,name,order_no,is_closed").eq("tenant_id", ctx.profile.tenant_id).order("order_no").limit(100),
    supabase.from("crm_leads")
      .select("id,contact_id,stage_id,title,expected_value,currency_code,status,next_follow_up_at,created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("created_at", { ascending: false })
      .limit(300),
  ]);
  const contactNames = new Map(options.contacts.map((c) => [c.id, c.label]));
  const stageOptions = options.stages;
  const canManage = canManageCrm(ctx);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>العملاء المحتملون</h1>
      <p style={{ marginTop: 0, color: "#666" }}>اعرض الفرص حسب المرحلة، وانقل العميل بعد التواصل أو عند إغلاق الصفقة.</p>

      {!options.pipelines.length && canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>ابدأ بمسار المبيعات</h2><EnsurePipelineForm /></section> : null}
      {canManage && options.pipelines.length && options.contacts.length ? (
        <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>عميل/فرصة جديدة</h2><LeadForm contacts={options.contacts} pipelines={options.pipelines} stages={stageOptions} users={options.users} /></section>
      ) : null}
      {canManage && !options.contacts.length ? <p style={{ color: "#92400e" }}>أضف جهة اتصال أولًا من صفحة <Link href="/app/crm/contacts" style={link}>جهات الاتصال</Link>.</p> : null}

      <section style={card}>
        <h2 style={h2}>لوحة المراحل ({leadsResult.data?.length ?? 0})</h2>
        {leadsResult.error || stagesResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل العملاء المحتملين. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={kanban}>
          {(stagesResult.data ?? []).map((stage) => {
            const items = (leadsResult.data ?? []).filter((lead) => lead.stage_id === stage.id);
            return (
              <div key={stage.id} style={{ ...card, padding: 12, background: "#fafaf8" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", marginBottom: 10 }}>
                  <b style={{ fontSize: 14 }}>{stage.name}</b>
                  <span style={muted}>{items.length}</span>
                </div>
                {items.map((lead) => (
                  <div key={lead.id} style={{ border: "1px solid #e5e5e0", borderRadius: 10, background: "#fff", padding: 10, marginBottom: 10 }}>
                    <div style={{ fontWeight: 600, ...clamp }}>{lead.title}</div>
                    <div style={muted}>{contactNames.get(lead.contact_id) || "بدون جهة اتصال"}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 6, fontSize: 13 }}>
                      <span style={{ color: badgeColor(lead.status) }}>{statusLabel(lead.status)}</span>
                      <span dir="ltr">{Number(lead.expected_value).toFixed(2)} {lead.currency_code}</span>
                    </div>
                    {lead.next_follow_up_at ? <div style={muted}>متابعة: {displayDate(lead.next_follow_up_at)}</div> : null}
                    {canManage ? <div style={{ marginTop: 10 }}><LeadStageForm leadId={lead.id} stages={stageOptions} status={lead.status} /></div> : null}
                  </div>
                ))}
                {!items.length ? <p style={muted}>لا توجد فرص في هذه المرحلة.</p> : null}
              </div>
            );
          })}
          {!stagesResult.data?.length ? <p style={muted}>لا توجد مراحل بعد. جهّز المسار الافتراضي للبدء.</p> : null}
        </div>
      </section>
    </main>
  );
}
