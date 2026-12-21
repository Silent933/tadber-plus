import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewHr } from "@/lib/guards";
import { backRow, badgeColor, card, clamp, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function HrEventInboxPage() {
  const ctx = await requireAuthedContext();
  if (!canViewHr(ctx)) redirect("/app");
  const supabase = createClient();
  const inboxResult = await supabase.from("hr_event_inbox")
    .select("id,event_id,event_type,payload_json,status,error,processed_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false })
    .limit(300);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/hr" style={link}>الموارد البشرية</Link></div>
      <h1 style={{ marginBottom: 8 }}>صندوق أحداث HR</h1>
      <p style={{ marginTop: 0, color: "#666" }}>الأحداث الواردة/الصادرة للربط مع الخدمات الأخرى. العرض فقط؛ المعالجة تُدار من الخدمات عند تفعيلها.</p>

      <section style={card}>
        <h2 style={h2}>الأحداث ({inboxResult.data?.length ?? 0})</h2>
        {inboxResult.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الأحداث. تأكد من تطبيق مخطط HR.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th} scope="col">النوع</th><th style={th} scope="col">معرّف الحدث</th><th style={th} scope="col">الحالة</th><th style={th} scope="col">الوقت</th><th style={th} scope="col">التفاصيل</th></tr></thead>
            <tbody>
              {(inboxResult.data ?? []).map((e) => (
                <tr key={e.id}>
                  <td style={td} dir="ltr">{e.event_type}</td>
                  <td style={{ ...td, ...clamp }} dir="ltr">{e.event_id}</td>
                  <td style={{ ...td, color: badgeColor(e.status) }}>{statusLabel(e.status)}</td>
                  <td style={td}>{displayDate(e.created_at)}</td>
                  <td style={{ ...td, ...clamp }} dir="ltr">{e.error || JSON.stringify(e.payload_json ?? {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!inboxResult.data?.length ? <p style={muted}>لا توجد أحداث بعد. سيظهر حدث <code dir="ltr">hr.payroll.posted</code> بعد ترحيل مسير الرواتب.</p> : null}
        </div>
      </section>
    </main>
  );
}
