import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { AccountingStatusBadge } from "@/components/accounting-status-badge";
import { JournalCreateForm } from "./journal-form";
import { PostJournalButton, ReverseJournalButton } from "./journal-row-actions";

export default async function AccountingJournalsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();
  const [{ data: accounts }, { data: journals, error }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("code", { ascending: true }).limit(500),
    supabase.from("journal_entries").select("id,entry_no,entry_date,description,status,source_type,reversal_of_entry_id,currency_code,posted_at,created_at").eq("tenant_id", ctx.profile.tenant_id).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).limit(100),
  ]);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>القيود اليومية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أنشئ قيدًا يدويًا، ثم رحّله أو أنشئ قيدًا عكسيًا. لا يمكن تعديل القيد المرحّل مباشرة.</p>

      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><JournalCreateForm accounts={(accounts ?? []) as any} /></div> : null}

      <section style={card}>
        <h2 style={h2}>آخر القيود ({journals?.length ?? 0})</h2>
        {error ? <p role="alert" style={{ color: "#a33" }}>تعذّر تحميل القيود. تأكد من اكتمال إعداد المحاسبة.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>رقم</th><th style={th}>التاريخ</th><th style={th}>الوصف</th><th style={th}>المصدر</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(journals ?? []).map((j) => (
                <tr key={j.id}>
                  <td style={td}><bdi dir="ltr">{j.entry_no ?? "-"}</bdi></td>
                  <td style={td}><bdi dir="ltr">{j.entry_date}</bdi></td>
                  <td style={td}>{j.description || "-"}</td>
                  <td style={td}><bdi dir="ltr">{j.source_type}</bdi></td>
                  <td style={td}><AccountingStatusBadge value={j.status} /></td>
                  <td style={td}>
                    {canManageAccounting(ctx) && j.status === "draft" ? <PostJournalButton journalId={j.id} />
                      : canManageAccounting(ctx) && j.status === "posted" && !j.reversal_of_entry_id ? <ReverseJournalButton journalId={j.id} />
                      : j.reversal_of_entry_id ? <span style={{ color: "#777", fontSize: 12 }}>قيد عكسي</span>
                      : <span style={{ color: "#777" }}>-</span>}
                  </td>
                </tr>
              ))}
              {!journals?.length ? <tr><td style={td} colSpan={6}>لا توجد قيود بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
