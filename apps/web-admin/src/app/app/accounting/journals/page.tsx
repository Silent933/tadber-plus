import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { JournalCreateForm } from "./journal-form";
import { postJournalAction, reverseJournalAction } from "./actions";

export default async function AccountingJournalsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();
  const [{ data: accounts }, { data: journals, error }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("code", { ascending: true }).limit(500),
    supabase.from("journal_entries").select("id,entry_no,entry_date,description,status,source_type,currency_code,posted_at,created_at").eq("tenant_id", ctx.profile.tenant_id).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).limit(100),
  ]);

  async function postAction(formData: FormData) { "use server"; await postJournalAction({}, formData); }
  async function reverseAction(formData: FormData) { "use server"; await reverseJournalAction({}, formData); }

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>القيود اليومية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>قيد يدوي (مسودة) ثم ترحيل/عكس عبر RPC (P4-A2). لا تعديل مباشر بعد الترحيل.</p>

      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><JournalCreateForm accounts={(accounts ?? []) as any} /></div> : null}

      <section style={card}>
        <h2 style={h2}>آخر القيود ({journals?.length ?? 0})</h2>
        {error ? <p style={{ color: "#a33" }}>تعذر تحميل القيود. إذا لم تُطبق مسودات SQL بعد فهذا متوقع.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>رقم</th><th style={th}>التاريخ</th><th style={th}>الوصف</th><th style={th}>المصدر</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(journals ?? []).map((j) => (
                <tr key={j.id}>
                  <td style={td}>{j.entry_no ?? "-"}</td>
                  <td style={td}>{j.entry_date}</td>
                  <td style={td}>{j.description || "-"}</td>
                  <td style={td}>{j.source_type}</td>
                  <td style={td}>{j.status === "posted" ? "مرحل" : j.status === "draft" ? "مسودة" : j.status}</td>
                  <td style={td}>
                    {canManageAccounting(ctx) && j.status === "draft" ? (
                      <form action={postAction}><input type="hidden" name="journal_entry_id" value={j.id} /><button type="submit" style={btnSmall}>ترحيل</button></form>
                    ) : canManageAccounting(ctx) && j.status === "posted" ? (
                      <form action={reverseAction} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <input type="hidden" name="journal_entry_id" value={j.id} />
                        <input name="reason" placeholder="سبب العكس (اختياري)" style={{ ...inputMini, minWidth: 140 }} />
                        <button type="submit" style={btnSmall}>عكس</button>
                      </form>
                    ) : <span style={{ color: "#777" }}>-</span>}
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
const btnSmall: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const inputMini: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "6px 8px", fontSize: 12, background: "#fff" };
