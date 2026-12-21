import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewCrm, canManageCrm } from "@/lib/guards";
import { QuoteActions, QuoteForm } from "../crm-forms";
import { getCrmOptions } from "../data";
import { backRow, badgeColor, card, clamp, displayDate, h2, link, main, money, muted, statusLabel, table, td, th } from "../ui";

export default async function CrmQuotesPage() {
  const ctx = await requireAuthedContext();
  if (!canViewCrm(ctx)) redirect("/app");
  const supabase = createClient();
  const tenant = ctx.profile.tenant_id;
  const [options, quotes, lines] = await Promise.all([
    getCrmOptions(tenant),
    supabase.from("crm_quotes")
      .select("id,quote_no,contact_id,lead_id,currency_code,subtotal,discount_total,tax_total,total,status,valid_until,invoice_id,created_at")
      .eq("tenant_id", tenant).order("created_at", { ascending: false }).limit(300),
    supabase.from("crm_quote_lines")
      .select("id,quote_id,name_snapshot,qty,unit_price,discount,tax_amount,line_total,variant_id")
      .eq("tenant_id", tenant).order("created_at", { ascending: true }).limit(1000),
  ]);
  const contactNames = new Map(options.contacts.map((c) => [c.id, c.label]));
  const lineMap = new Map<string, NonNullable<typeof lines.data>>();
  for (const line of lines.data ?? []) {
    const list = lineMap.get(line.quote_id) ?? [];
    list.push(line);
    lineMap.set(line.quote_id, list);
  }
  const canManage = canManageCrm(ctx);

  return (
    <main style={main}>
      <div style={backRow}><Link href="/app" style={link}>لوحة التحكم</Link><Link href="/app/crm" style={link}>إدارة العملاء</Link></div>
      <h1 style={{ marginBottom: 8 }}>عروض الأسعار</h1>
      <p style={{ marginTop: 0, color: "#666" }}>العرض لا يخصم المخزون؛ عند القبول يمكن تحويله إلى مسودة فاتورة مرتبطة بالصنف.</p>

      {canManage ? <section style={{ ...card, marginBottom: 18 }}><h2 style={h2}>عرض جديد</h2><QuoteForm contacts={options.contacts} leads={options.leads} variants={options.variants} /><p style={muted}>لإتمام التحويل لاحقًا، اختر صنفًا لكل بند من بنود العرض.</p></section> : null}

      <section style={card}>
        <h2 style={h2}>العروض ({quotes.data?.length ?? 0})</h2>
        {quotes.error || lines.error ? <p role="alert" style={{ color: "#b42318" }}>تعذّر تحميل العروض. تأكد من تطبيق إعداد CRM.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الرقم</th><th style={th}>العميل</th><th style={th}>الإجمالي</th><th style={th}>الحالة</th><th style={th}>الصلاحية</th><th style={th}>التاريخ</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(quotes.data ?? []).map((q) => {
                const quoteLines = lineMap.get(q.id) ?? [];
                const missingVariant = quoteLines.some((l) => !l.variant_id);
                return (
                  <tr key={q.id}>
                    <td style={td}><b dir="ltr" style={money}>{q.quote_no}</b>{quoteLines.length ? <details style={{ marginTop: 6 }}><summary style={{ fontSize: 12, color: "#1f6f43", cursor: "pointer" }}>{quoteLines.length} بنود</summary><div style={{ marginTop: 6, ...muted }}>
                      {quoteLines.map((l) => <div key={l.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span style={clamp}>{l.name_snapshot}{!l.variant_id ? " (بدون صنف)" : ""}</span><span dir="ltr">{Number(l.qty)} × {Number(l.unit_price).toFixed(2)}</span></div>)}
                    </div></details> : null}</td>
                    <td style={td}>{contactNames.get(q.contact_id) || "-"}</td>
                    <td style={{ ...td, ...money }}>{Number(q.total).toFixed(2)} {q.currency_code}</td>
                    <td style={td}><span style={{ color: badgeColor(q.status), fontWeight: 600 }}>{statusLabel(q.status)}</span>{q.invoice_id ? <div style={muted}>فاتورة مرتبطة</div> : null}</td>
                    <td style={td}>{q.valid_until || "-"}</td>
                    <td style={td}>{displayDate(q.created_at)}</td>
                    <td style={td}>{canManage ? <QuoteActions quoteId={q.id} branches={options.branches} warehouses={options.warehouses} /> : "—"}{missingVariant ? <div style={muted}>اربط الأصناف قبل التحويل.</div> : null}</td>
                  </tr>
                );
              })}
              {!quotes.data?.length ? <tr><td style={td} colSpan={7}>لا توجد عروض بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
