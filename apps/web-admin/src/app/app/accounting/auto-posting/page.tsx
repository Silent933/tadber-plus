import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { AccountingStatusBadge } from "@/components/accounting-status-badge";
import { PostingRuleForm, ProcessEventForm } from "./auto-posting-forms";
import { TogglePostingRuleButton } from "./rule-row-actions";

const eventStatusLabel: Record<string, string> = {
  received: "مستلم",
  processed: "معالج",
  failed: "فاشل",
  ignored: "متجاهل",
};

export default async function AutoPostingPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: accounts }, { data: rules, error: rulesError }, { data: events, error: eventsError }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("code", { ascending: true }).limit(500),
    supabase.from("accounting_posting_rules").select("id,event_type,debit_account_id,credit_account_id,source_type,is_active,description").eq("tenant_id", ctx.profile.tenant_id).order("event_type", { ascending: true }).limit(100),
    supabase.from("accounting_event_inbox").select("id,event_id,event_type,source,status,error,processed_at,journal_entry_id,received_at").eq("tenant_id", ctx.profile.tenant_id).order("received_at", { ascending: false }).limit(100),
  ]);

  const accountName = (id: string) => {
    const a = (accounts ?? []).find((x) => x.id === id);
    return a ? `${a.code} - ${a.name_ar}` : id;
  };

  return (
    <main style={{ maxWidth: 1180, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>الترحيل التلقائي</h1>
      <p style={{ marginTop: 0, color: "#666" }}>ربط أحداث نقطة البيع وغيرها بقيد محاسبي مرحّل. كل حدث يُعالج مرة واحدة فقط.</p>

      {rulesError || eventsError ? (
        <p role="alert" style={alert}>تعذّر تحميل بيانات الترحيل التلقائي. تأكد من تطبيق مسودة SQL الخاصة بالترحيل التلقائي.</p>
      ) : null}

      {canManageAccounting(ctx) ? (
        <section style={{ ...card, marginBottom: 16 }}>
          <h2 style={h2}>قواعد الترحيل</h2>
          <PostingRuleForm accounts={(accounts ?? []) as any} />
        </section>
      ) : null}

      <section style={{ ...card, marginBottom: 16 }}>
        <h2 style={h2}>القواعد الحالية ({(rules ?? []).length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الحدث</th><th style={th}>مدين</th><th style={th}>دائن</th><th style={th}>المصدر</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(rules ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td}><bdi dir="ltr">{r.event_type}</bdi>{r.description ? <div style={{ fontSize: 12, color: "#666" }}>{r.description}</div> : null}</td>
                  <td style={td}>{accountName(r.debit_account_id)}</td>
                  <td style={td}>{accountName(r.credit_account_id)}</td>
                  <td style={td}><bdi dir="ltr">{r.source_type}</bdi></td>
                  <td style={td}><AccountingStatusBadge value={r.is_active ? "active" : "inactive"} /></td>
                  <td style={td}>{canManageAccounting(ctx) ? <TogglePostingRuleButton ruleId={r.id} isActive={r.is_active} /> : "-"}</td>
                </tr>
              ))}
              {!rules?.length ? <tr><td style={td} colSpan={6}>لا توجد قواعد بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      {canManageAccounting(ctx) ? (
        <section style={{ ...card, marginBottom: 16 }}>
          <h2 style={h2}>معالجة حدث</h2>
          <ProcessEventForm eventTypes={(rules ?? []).filter((r) => r.is_active).map((r) => r.event_type)} />
        </section>
      ) : null}

      <section style={card}>
        <h2 style={h2}>سجل الأحداث ({(events ?? []).length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الحدث</th><th style={th}>النوع</th><th style={th}>الحالة</th><th style={th}>القيد</th><th style={th}>ملاحظة</th></tr></thead>
            <tbody>
              {(events ?? []).map((e) => (
                <tr key={e.id}>
                  <td style={td}><bdi dir="ltr">{e.event_id}</bdi></td>
                  <td style={td}><bdi dir="ltr">{e.event_type}</bdi></td>
                  <td style={td}>{eventStatusLabel[e.status] ?? e.status}</td>
                  <td style={td}><bdi dir="ltr">{e.journal_entry_id ?? "-"}</bdi></td>
                  <td style={td}>{e.error ? <span style={{ color: "#a4262c", fontSize: 12 }}>{e.error}</span> : "-"}</td>
                </tr>
              ))}
              {!events?.length ? <tr><td style={td} colSpan={5}>لا توجد أحداث بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const alert: React.CSSProperties = { margin: "0 0 16px", padding: 12, borderRadius: 8, background: "#fdecea", color: "#a4262c", fontSize: 14 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
