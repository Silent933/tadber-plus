import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { getNotificationsOptions } from "../data";
import { SubscriptionForm, ToggleSubscriptionForm } from "../notifications-forms";
import { backRow, card, h2, link, main, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function SubscriptionsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const [result, options] = await Promise.all([
    supabase.from("notifications_subscriptions")
      .select("id,event_type,channel,template_id,provider_id,is_active,conditions_json")
      .eq("tenant_id", ctx.profile.tenant_id).order("event_type").limit(300),
    getNotificationsOptions(ctx.profile.tenant_id),
  ]);
  const templates = new Map(options.templates.map((o) => [o.id, o.label]));
  const providers = new Map(options.providers.map((o) => [o.id, o.label]));

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>الاشتراكات بالأحداث</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أي حدث يطابق نوعًا وله اشتراك نشط يُنشئ مهمة إرسال واحدة لكل اشتراك (بدون تكرار لنفس الحدث).</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>اشتراك جديد</h2><SubscriptionForm templates={options.templates} providers={options.providers} /></section> : null}
      {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل الاشتراكات. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>الاشتراكات ({result.data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول الاشتراكات بالأحداث، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["نوع الحدث", "القناة", "القالب", "المزود", "الحالة", "إجراء"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(result.data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={{ ...td, direction: "ltr" }}><strong>{row.event_type}</strong></td>
                  <td style={td}>{statusLabel(row.channel)}</td>
                  <td style={td}>{row.template_id ? templates.get(row.template_id) ?? row.template_id : "بدون"}</td>
                  <td style={td}>{row.provider_id ? providers.get(row.provider_id) ?? row.provider_id : "افتراضي"}</td>
                  <td style={statusCellStyle(row.is_active ? "active" : "inactive")}>{statusLabel(row.is_active ? "active" : "inactive")}</td>
                  <td style={td}>{canManage ? <ToggleSubscriptionForm id={row.id} isActive={row.is_active} /> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!result.data?.length ? <p style={{ color: "#666" }}>لا توجد اشتراكات بعد. استخدم «تجهيز الإعدادات الافتراضية» من الصفحة الرئيسية.</p> : null}
      </section>
    </main>
  );
}
