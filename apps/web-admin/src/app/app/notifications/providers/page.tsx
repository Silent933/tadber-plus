import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { ProviderForm, ToggleProviderForm } from "../notifications-forms";
import { backRow, card, clamp, displayDate, h2, link, main, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

const ENV_HINTS: Record<string, string> = {
  meta_whatsapp: "META_WHATSAPP_TOKEN, META_WHATSAPP_PHONE_NUMBER_ID",
  resend_email: "RESEND_API_KEY, RESEND_FROM_EMAIL",
  twilio_sms: "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM",
  http_webhook: "NOTIFICATIONS_WEBHOOK_URL, NOTIFICATIONS_WEBHOOK_SECRET (اختياري)",
};

export default async function ProvidersPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_providers")
    .select("id,name,channel,provider_type,config_json,is_active,created_at")
    .eq("tenant_id", ctx.profile.tenant_id).order("name").limit(300);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>مزودو الإرسال</h1>
      <p style={{ marginTop: 0, color: "#666" }}>الاتصال بمزودي واتساب/البريد/الرسائل يتم عبر متغيرات بيئة على الخادم فقط؛ لا تُحفظ أي أسرار في قاعدة البيانات أو السجلات.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>مزود جديد</h2><ProviderForm /></section> : null}
      {error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المزودين. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>المزودون ({data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول مزودي الإرسال، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["الاسم", "القناة", "النوع", "متغيرات البيئة المطلوبة", "إعدادات غير سرية", "الحالة", "إجراء"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}><strong>{row.name}</strong></td>
                  <td style={td}>{statusLabel(row.channel)}</td>
                  <td style={td}>{statusLabel(row.provider_type)}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr", fontSize: 12 }}>{ENV_HINTS[row.provider_type] || "لا يتطلب متغيرات"}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr", fontSize: 12 }}>{JSON.stringify(row.config_json ?? {})}</td>
                  <td style={statusCellStyle(row.is_active ? "active" : "inactive")}>{statusLabel(row.is_active ? "active" : "inactive")}</td>
                  <td style={td}>{canManage ? <ToggleProviderForm id={row.id} isActive={row.is_active} /> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length ? <p style={{ color: "#666" }}>لا يوجد مزودون بعد. استخدم «تجهيز الإعدادات الافتراضية» من الصفحة الرئيسية.</p> : null}
      </section>
    </main>
  );
}
