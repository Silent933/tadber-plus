import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { ContactForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, badgeColor, card, clamp, displayDate, h2, link, main, muted, statusLabel, table, td, th } from "../ui";

export default async function CrmContactsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const [options, result] = await Promise.all([
    getCrmOptions(ctx.profile.tenant_id),
    supabase.from("crm_contacts")
      .select("id,name,phone,email,company_name,type,source,status,owner_user_id,notes,created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>جهات الاتصال</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سجل العملاء والملاك والتجار. {canManageCrm(ctx) ? "يمكنك إضافة جهة جديدة." : "وضع قراءة فقط."}</p>

      {canManageCrm(ctx) ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>إضافة جهة اتصال</h2><ContactForm users={options.users} branches={options.branches} /></section> : null}

      <section style={card}>
        <h2 style={h2}>الجهات المسجلة ({result.data?.length ?? 0})</h2>
        {result.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل جهات الاتصال. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم</th><th style={th}>الهاتف</th><th style={th}>الشركة</th><th style={th}>النوع</th><th style={th}>المصدر</th><th style={th}>الحالة</th><th style={th}>التاريخ</th></tr></thead>
            <tbody>
              {(result.data ?? []).map((c) => (
                <tr key={c.id}>
                  <td style={td}><b style={clamp}>{c.name}</b>{c.email ? <div style={muted} dir="ltr">{c.email}</div> : null}</td>
                  <td style={td} dir="ltr">{c.phone || "-"}</td>
                  <td style={td}>{c.company_name || "-"}</td>
                  <td style={td}>{c.type === "customer" ? "عميل" : "عميل محتمل"}</td>
                  <td style={td}>{c.source || "-"}</td>
                  <td style={td}><span style={{ color: badgeColor(c.status), fontWeight: 600 }}>{statusLabel(c.status)}</span></td>
                  <td style={td}>{displayDate(c.created_at)}</td>
                </tr>
              ))}
              {!result.data?.length ? <tr><td style={td} colSpan={7}>لا توجد جهات اتصال بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
