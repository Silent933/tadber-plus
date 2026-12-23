import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewNotifications, canManageNotifications } from "@/lib/guards";
import { EnqueueEventForm, PullEventsForm, ScanLowStockForm } from "../notifications-forms";
import { backRow, card, clamp, displayDate, h2, link, main, statusCellStyle, statusLabel, table, tableScrollProps, td, th } from "../ui";

export default async function EventsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewNotifications(ctx)) redirect("/app");
  const canManage = canManageNotifications(ctx);
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_event_inbox")
    .select("id,source,event_id,event_type,payload_json,status,processed_at,created_at")
    .eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: false }).limit(200);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app/notifications" style={link}>التنبيهات والتكاملات</Link></div>
      <h1 style={{ marginBottom: 8 }}>الأحداث والمزامنة</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سحب أحداث CRM وHR والمحاسبة وطابور POS دون تعديل جداول الوحدات الأخرى، وفحص نقص المخزون لإطلاق حدث <code>inventory.stock.low</code> يوميًا لكل صنف.</p>

      {canManage ? (
        <>
          <section style={{ ...card, marginBottom: 18 }}>
            <h2 style={h2}>سحب وفحص الأحداث</h2>
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "start" }}>
              <PullEventsForm />
              <ScanLowStockForm />
            </div>
          </section>
          <section style={{ ...card, marginBottom: 18 }}>
            <h2 style={h2}>إنشاء إشعارات من حدث مباشر</h2>
            <EnqueueEventForm />
          </section>
        </>
      ) : null}
      {error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل سجل الأحداث. تأكد من تطبيق مخطط التنبيهات.</p> : null}

      <section style={card}>
        <h2 style={h2}>الأحداث المستهلكة ({data?.length ?? 0})</h2>
        <div {...tableScrollProps("جدول الأحداث المستهلكة، قابل للتمرير أفقيًا")}>
          <table style={table}>
            <thead><tr>{["المصدر", "نوع الحدث", "معرّف الحدث", "الحالة", "البيانات", "التاريخ"].map((h) => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data ?? []).map((row: any) => (
                <tr key={row.id}>
                  <td style={td}>{row.source}</td>
                  <td style={{ ...td, direction: "ltr" }}><strong>{row.event_type}</strong></td>
                  <td style={{ ...td, ...clamp, direction: "ltr" }}>{row.event_id}</td>
                  <td style={statusCellStyle(row.status)}>{statusLabel(row.status)}</td>
                  <td style={{ ...td, ...clamp, direction: "ltr", fontSize: 12 }}>{JSON.stringify(row.payload_json ?? {})}</td>
                  <td style={td}>{displayDate(row.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length ? <p style={{ color: "#666" }}>لا توجد أحداث مستهلكة بعد.</p> : null}
      </section>
    </main>
  );
}
