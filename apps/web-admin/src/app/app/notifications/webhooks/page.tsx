import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { getNotificationsOptions } from "../data";
import { CaptureWebhookForm } from "../notifications-forms";
import { backRow, card, clamp, displayDate, h2, link, main, muted, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function WebhooksPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const [result, options] = await Promise.all([
    supabase.from("notifications_webhook_inbox")
      .select("id,provider_id,provider_message_id,event_id,payload_json,status,error,received_at,processed_at")
      .eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(200),
    getNotificationsOptions(ctx.profile.tenant_id),
  ]);
  const providers = new Map(options.providers.map((o) => [o.id, o.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>Webhooks</h1>
      <p style={{ marginTop: 0, color: "#666" }}>استقبال تحديثات حالة التسليم من المزودين مع تحقق بالtoken وتوقيع HMAC وإلغاء التكرار عبر <code>provider_message_id</code>.</p>

      {canManage ? (
        <section style={{ ...card, marginBottom: 18 }}>
          <h2 style={h2}>تسجيل Webhook تجريبي</h2>
          <CaptureWebhookForm providers={options.providers} />
          <p style={muted}>نقطة استقبال المزودين: <code>POST /api/notifications/webhook</code> مع ترويسة <code>x-tadber-webhook-token</code> (من متغير البيئة <code>NOTIFICATIONS_WEBHOOK_TOKEN</code>) ويتطلب <code>SUPABASE_SERVICE_ROLE_KEY</code> على الخادم.</p>
        </section>
      ) : null}
      {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل سجل Webhooks. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>الاستدعاءات الواردة ({result.data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول استدعاءات Webhooks، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["الاستلام", "المزود", "معرّف الرسالة", "الحدث", "الحالة", "الحمولة", "الخطأ"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(result.data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}>{displayDate(row.received_at)}</td>
                  <td style={td}>{row.provider_id ? providers.get(row.provider_id) ?? row.provider_id : "عام"}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{row.provider_message_id || "-"}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{row.event_id || "-"}</td>
                  <td style={statusCellStyle(row.status)}>{statusLabel(row.status)}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr", fontSize: 12 }}>{JSON.stringify(row.payload_json ?? {})}</td>
                  <td style={{ ...td, ...clamp, color: row.error ? "#b42318" : undefined }}>{row.error || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!result.data?.length ? <p style={{ color: "#666" }}>لا توجد استدعاءات واردة بعد.</p> : null}
      </section>
    </main>
  );
}
