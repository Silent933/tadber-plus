import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications } from "@/lib/guards";
import { backRow, card, clamp, displayDate, h2, link, main, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function LogsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_logs")
    .select("id,job_id,event_id,channel,status,provider_message_id,response_json,error,created_at")
    .eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(300);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>سجل الإرسال</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سجل حالة لكل محاولة إرسال أو استلام Webhook، مع نتيجة المزود دون تخزين أي أسرار.</p>

      {error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل السجل. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>السجل ({data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول سجل الإرسال، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["التاريخ", "القناة", "الحالة", "معرّف المزود", "الحدث", "النتيجة", "الخطأ"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}>{displayDate(row.created_at)}</td>
                  <td style={td}>{statusLabel(row.channel)}</td>
                  <td style={statusCellStyle(row.status)}>{statusLabel(row.status)}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{row.provider_message_id || "-"}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{row.event_id || "-"}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr", fontSize: 12 }}>{JSON.stringify(row.response_json ?? {})}</td>
                  <td style={{ ...td, ...clamp, color: row.error ? "#b42318" : undefined }}>{row.error || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length ? <p style={{ color: "#666" }}>لا توجد سجلات بعد.</p> : null}
      </section>
    </main>
  );
}
