import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm } from "@/lib/guards";
import { backRow, badgeColor, card, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function CrmEventInboxPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const result = await supabase.from("crm_event_inbox")
    .select("id,event_id,event_type,status,error,processed_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false })
    .limit(300);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>صندوق أحداث CRM</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سجل الأحداث الواردة من الخدمات المرتبطة. المعالجة التلقائية تُضاف مع خدمة الإشعارات/التكامل.</p>

      <section style={card}>
        <h2 style={h2}>الأحداث ({result.data?.length ?? 0})</h2>
        {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الأحداث. تأكد من تطبيق إعداد CRM.</p> : null}
        {!result.data?.length ? <p style={{ ...muted, padding: "18px 4px", textAlign: "center" }}>لا توجد أحداث واردة بعد. سيظهر هنا ما يصل من الخدمات المرتبطة عند تفعيل التكامل.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr><th style={th}>النوع</th><th style={th}>معرّف الحدث</th><th style={th}>الحالة</th><th style={th}>المعالجة</th><th style={th}>الاستلام</th></tr></thead>
              <tbody>
                {(result.data ?? []).map((e) => (
                  <tr key={e.id}>
                    <td style={td} dir="ltr">{e.event_type}</td>
                    <td style={{ ...td, ...muted }} dir="ltr">{e.event_id}</td>
                    <td style={td}><span style={{ color: badgeColor(e.status), fontWeight: 600 }}>{statusLabel(e.status)}</span>{e.error ? <div style={muted}>{e.error}</div> : null}</td>
                    <td style={td}>{displayDate(e.processed_at)}</td>
                    <td style={td}>{displayDate(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
