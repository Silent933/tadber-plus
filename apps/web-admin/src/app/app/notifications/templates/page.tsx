import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { TemplateForm, ToggleTemplateForm } from "../notifications-forms";
import { backRow, card, clamp, displayDate, h2, link, main, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function TemplatesPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_templates")
    .select("id,name,channel,subject,body,variables_json,is_active,created_at")
    .eq("tenant_id", ctx.profile.tenant_id).order("name").limit(300);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>قوالب الإشعارات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>استخدم {'{{variable}}'} داخل النص؛ تُعبّأ القيم من بيانات الحدث تلقائيًا.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>قالب جديد</h2><TemplateForm /></section> : null}
      {error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل القوالب. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>القوالب ({data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول قوالب الإشعارات، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["الاسم", "القناة", "الموضوع", "النص", "المتغيرات", "الحالة", "تاريخ الإنشاء", "إجراء"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}><strong>{row.name}</strong></td>
                  <td style={td}>{statusLabel(row.channel)}</td>
                  <td style={td}>{row.subject || "-"}</td>
                  <td style={{ ...td, ...clamp }}>{row.body}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{Array.isArray(row.variables_json) ? row.variables_json.join(", ") : "-"}</td>
                  <td style={statusCellStyle(row.is_active ? "active" : "inactive")}>{statusLabel(row.is_active ? "active" : "inactive")}</td>
                  <td style={td}>{displayDate(row.created_at)}</td>
                  <td style={td}>{canManage ? <ToggleTemplateForm id={row.id} isActive={row.is_active} /> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length ? <p style={{ color: "#666" }}>لا توجد قوالب بعد. استخدم «تجهيز الإعدادات الافتراضية» من الصفحة الرئيسية.</p> : null}
      </section>
    </main>
  );
}
