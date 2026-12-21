import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { AttachmentForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, card, clamp, displayDate, h2, link, main, muted, table, td, th } from "../ui";

export default async function CrmAttachmentsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const tenant = ctx.profile.tenant_id;
  const [options, result] = await Promise.all([
    getCrmOptions(tenant),
    supabase.from("crm_attachments")
      .select("id,entity_type,entity_id,file_name,file_url,created_at")
      .eq("tenant_id", tenant)
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>المرفقات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>اربط ملفات Supabase Storage بجهة اتصال أو فرصة أو عرض أو مشروع.</p>

      {canManageCrm(ctx) ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>إضافة مرفق</h2><AttachmentForm contacts={options.contacts} leads={options.leads} quotes={options.quotes} projects={options.projects} /></section> : null}

      <section style={card}>
        <h2 style={h2}>المرفقات ({result.data?.length ?? 0})</h2>
        {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل المرفقات. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الكيان</th><th style={th}>الملف</th><th style={th}>الرابط</th><th style={th}>التاريخ</th></tr></thead>
            <tbody>
              {(result.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td style={td}>{a.entity_type} <span style={muted} dir="ltr">{String(a.entity_id).slice(0, 8)}…</span></td>
                  <td style={{ ...td, ...clamp }}>{a.file_name || "-"}</td>
                  <td style={td}><a href={a.file_url} target="_blank" rel="noreferrer" style={link} dir="ltr">فتح الملف</a></td>
                  <td style={td}>{displayDate(a.created_at)}</td>
                </tr>
              ))}
              {!result.data?.length ? <tr><td style={td} colSpan={4}>لا توجد مرفقات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
