import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { getNotificationsOptions } from "./data";
import { EnsureDefaultsForm, ProcessPendingForm, TestNotificationForm } from "./notifications-forms";
import { backRow, card, h2, link, main, muted } from "./ui";

export default async function NotificationsHomePage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const tenant = ctx.profile.tenant_id;
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const [templates, providers, subscriptions, jobs, sent, failed, logs, webhooks, events, options] = await Promise.all([
    supabase.from("notifications_templates").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("notifications_providers").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("notifications_subscriptions").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("notifications_jobs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "queued"),
    supabase.from("notifications_jobs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "sent"),
    supabase.from("notifications_jobs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant).eq("status", "failed"),
    supabase.from("notifications_logs").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("notifications_webhook_inbox").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    supabase.from("notifications_event_inbox").select("*", { count: "exact", head: true }).eq("tenant_id", tenant),
    getNotificationsOptions(tenant),
  ]);

  const loadError = [templates, providers, subscriptions, jobs, sent, failed, logs, webhooks, events]
    .find((r) => r.error)?.error;

  const cards = [
    { href: "/app/notifications/templates", title: "القوالب", desc: `${templates.count ?? 0} قالب معرّف` },
    { href: "/app/notifications/providers", title: "مزودو الإرسال", desc: `${providers.count ?? 0} مزود · الأسرار في متغيرات البيئة فقط` },
    { href: "/app/notifications/subscriptions", title: "الاشتراكات بالأحداث", desc: `${subscriptions.count ?? 0} اشتراك نشط/معطّل` },
    { href: "/app/notifications/jobs", title: "طابور الإرسال", desc: `${jobs.count ?? 0} في الطابور · ${sent.count ?? 0} تم إرسالها · ${failed.count ?? 0} فاشلة` },
    { href: "/app/notifications/logs", title: "سجل الإرسال", desc: `${logs.count ?? 0} سجل حالة` },
    { href: "/app/notifications/events", title: "الأحداث والمزامنة", desc: `${events.count ?? 0} حدث مستهلك · سحب صناديق الوحدات وفحص نقص المخزون` },
    { href: "/app/notifications/webhooks", title: "Webhooks", desc: `${webhooks.count ?? 0} استدعاء وارد` },
  ];

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>العودة للوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>التنبيهات والتكاملات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>قوالب، مزودو واتساب/بريد/رسائل، اشتراكات بالأحداث، طابور إرسال مع إعادة محاولة، وسجل حالة. التشغيل التلقائي يتم عبر Cron عند ضبط الأسرار.</p>

      {loadError ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل بعض البيانات. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      {canManage ? (
        <section style={{ ...card, marginBottom: 18 }}>
          <h2 style={h2}>التهيئة السريعة والتجربة</h2>
          <EnsureDefaultsForm />
          <p style={muted}>ينشئ مزود «داخل التطبيق» وقوالب افتراضية (منها نقص المخزون) واشتراكًا على <code>inventory.stock.low</code> دون تكرار عند إعادة التشغيل.</p>
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", marginTop: 14 }}>
            <div><h3 style={{ fontSize: 15 }}>إشعار تجريبي</h3><TestNotificationForm templates={options.templates} providers={options.providers} /></div>
            <div><h3 style={{ fontSize: 15 }}>معالجة الطابور</h3><ProcessPendingForm /><p style={muted}>يُرسل عبر المزود المهيّأ، أو يسجّل حالة «تجريبي» إذا لم تُضبط مفاتيح المزود على الخادم.</p></div>
          </div>
        </section>
      ) : null}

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
