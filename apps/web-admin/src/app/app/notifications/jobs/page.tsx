import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { ProcessPendingForm, RetryJobForm } from "../notifications-forms";
import { backRow, card, clamp, displayDate, h2, link, main, maskRecipient, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function JobsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_jobs")
    .select("id,event_id,channel,recipient,payload_json,status,attempts,max_attempts,last_error,next_attempt_at,sent_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(200);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>طابور الإرسال</h1>
      <p style={{ marginTop: 0, color: "#666" }}>المهام الفاشلة تُعاد تلقائيًا حتى الحد الأقصى للمحاولات، ويمكن إعادة إدراجها يدويًا بعد استنفاد المحاولات. المستلمون مُخفَون جزئيًا.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>تشغيل الطابور</h2><ProcessPendingForm /></section> : null}
      {error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المهام. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>المهام ({data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول مهام الإرسال، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["القناة", "المستلم", "الرسالة", "الحالة", "المحاولات", "المحاولة التالية", "الخطأ", "تاريخ الإنشاء", "إجراء"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}>{statusLabel(row.channel)}</td>
                  <td style={{ ...td, direction: "ltr" }}>{maskRecipient(row.recipient)}</td>
                  <td style={{ ...td, ...clamp }}>{String(row.payload_json?.message ?? row.event_id ?? "-")}</td>
                  <td style={statusCellStyle(row.status)}>{statusLabel(row.status)}</td>
                  <td style={{ ...td, direction: "ltr" }}>{row.attempts}/{row.max_attempts}</td>
                  <td style={td}>{row.status === "queued" ? displayDate(row.next_attempt_at) : "-"}</td>
                  <td style={{ ...td, ...clamp, color: row.last_error ? "#b42318" : undefined }}>{row.last_error || "-"}</td>
                  <td style={td}>{displayDate(row.created_at)}</td>
                  <td style={td}>{canManage && ["failed", "cancelled"].includes(row.status) ? <RetryJobForm jobId={row.id} /> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length ? <p style={{ color: "#666" }}>لا توجد مهام بعد. أرسل إشعارًا تجريبيًا أو فعّل اشتراكًا بالأحداث.</p> : null}
      </section>
    </main>
  );
}
