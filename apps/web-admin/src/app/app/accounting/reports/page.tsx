import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting } from "@/lib/guards";
import { friendlyAccountingError } from "../action-errors";
import {
  REPORT_COLUMNS,
  REPORT_LABELS,
  formatNumber,
  parseReportFilters,
  reportQuery,
  type AccountingReport,
  type ReportResult,
} from "@/lib/accounting-reports";

type Props = { searchParams?: { [key: string]: string | string[] | undefined } };

const RPC: Record<AccountingReport, string> = {
  "trial-balance": "accounting_trial_balance",
  "general-ledger": "accounting_general_ledger",
  "income-statement": "accounting_income_statement",
};

const metaLabels: Record<string, string> = {
  date_from: "من",
  date_to: "إلى",
  total_debit: "إجمالي المدين",
  total_credit: "إجمالي الدائن",
  balanced: "متوازن",
  total_revenue: "إجمالي الإيرادات",
  total_expense: "إجمالي المصروفات",
  net_income: "صافي النتيجة",
  code: "الرمز",
  name_ar: "الحساب",
  opening: "الرصيد الافتتاحي",
  account_id: "الحساب",
};

export default async function AccountingReportsPage({ searchParams = {} }: Props) {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");

  const filters = parseReportFilters(searchParams);
  const today = new Date().toISOString().slice(0, 10);
  const from = filters.from ?? `${today.slice(0, 7)}-01`;
  const to = filters.to ?? today;
  const supabase = createClient();

  const [{ data: accounts }, { data: periods }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("code", { ascending: true }).limit(500),
    supabase.from("fiscal_periods").select("id,name,start_date,end_date,status").eq("tenant_id", ctx.profile.tenant_id).order("start_date", { ascending: false }).limit(100),
  ]);

  // General ledger is scoped to one account; default to the first active one instead of showing a technical error.
  const accountId = filters.account_id ?? (filters.report === "general-ledger" ? (accounts ?? [])[0]?.id : undefined);
  const missingAccount = filters.report === "general-ledger" && !accountId;
  const { data, error } = missingAccount
    ? { data: null, error: null }
    : await supabase.rpc(RPC[filters.report], { p: reportQuery({ ...filters, account_id: accountId, from, to }, ctx.profile.tenant_id) });

  const result = (data ?? {}) as ReportResult;
  const rows = Array.isArray(result.rows) ? result.rows : [];
  const meta = result.meta ?? {};
  const columns = REPORT_COLUMNS[filters.report];
  const exportParams = new URLSearchParams({ report: filters.report, from, to });
  if (accountId) exportParams.set("account_id", accountId);
  if (filters.period_id) exportParams.set("period_id", filters.period_id);

  const hrefFor = (report: AccountingReport) => {
    const params = new URLSearchParams({ report, from, to });
    if (accountId) params.set("account_id", accountId);
    if (filters.period_id) params.set("period_id", filters.period_id);
    return `/app/accounting/reports?${params.toString()}`;
  };

  return (
    <main style={{ maxWidth: 1180, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>التقارير المالية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تقرأ التقارير القيود المرحّلة فقط. استخدم الفلاتر ثم صدّر النتائج إلى CSV.</p>

      <nav style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {(Object.keys(REPORT_LABELS) as AccountingReport[]).map((key) => (
          <Link key={key} href={hrefFor(key)} style={key === filters.report ? activeTab : tab}>
            {REPORT_LABELS[key]}
          </Link>
        ))}
      </nav>

      <form method="get" style={{ ...card, marginBottom: 16 }}>
        <div style={grid}>
          <label style={label}>من<input name="from" type="date" defaultValue={from} style={input} dir="ltr" /></label>
          <label style={label}>إلى<input name="to" type="date" defaultValue={to} style={input} dir="ltr" /></label>
          <label style={label}>الفترة
            <select name="period_id" defaultValue={filters.period_id ?? ""} style={input}>
              <option value="">كل الفترات</option>
              {(periods ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label style={label}>الحساب
            <select name="account_id" defaultValue={accountId ?? ""} required={filters.report === "general-ledger"} style={input}>
              <option value="">{filters.report === "general-ledger" ? "اختر حسابًا" : "كل الحسابات"}</option>
              {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
            </select>
          </label>
          <input type="hidden" name="report" value={filters.report} />
          <button type="submit" style={primary}>تطبيق</button>
        </div>
      </form>

      {missingAccount ? (
        <p role="alert" style={alert}>أضف حسابًا نشطًا أولًا لعرض دفتر الأستاذ.</p>
      ) : null}

      {error ? (
        <p role="alert" style={alert}>{friendlyAccountingError(error.message)}</p>
      ) : null}

      {!error && !missingAccount ? (
        <>
          <section style={{ ...card, marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>{REPORT_LABELS[filters.report]}</h2>
              <a href={`/api/accounting/reports/export?${exportParams.toString()}`} style={{ color: "#1f6f43", fontWeight: 600 }}>تصدير CSV</a>
            </div>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 12, fontSize: 14 }}>
              {Object.entries(meta).map(([key, value]) => (
                <span key={key} style={{ color: "#555" }}>
                  {metaLabels[key] ?? key}: <bdi dir="ltr">{typeof value === "boolean" ? (value ? "نعم" : "لا") : key.includes("date") ? String(value) : typeof value === "number" ? formatNumber(value) : String(value)}</bdi>
                </span>
              ))}
            </div>
          </section>

          <section style={card}>
            <div style={{ overflowX: "auto" }}>
              <table style={table}>
                <thead><tr>{columns.map((c) => <th key={c.key} style={th}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {columns.map((c) => (
                        <td key={c.key} style={td}>
                          {c.numeric ? <bdi dir="ltr">{formatNumber(row[c.key])}</bdi> : String(row[c.key] ?? "-")}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {!rows.length ? <tr><td style={td} colSpan={columns.length}>لا توجد بيانات في النطاق المحدد.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", alignItems: "end" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "9px 10px", fontSize: 14, background: "#fff", width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 16px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const tab: React.CSSProperties = { padding: "8px 14px", borderRadius: 999, border: "1px solid #c9d8ce", color: "#173f2b", textDecoration: "none", fontSize: 14, background: "#fff" };
const activeTab: React.CSSProperties = { ...tab, background: "#1f6f43", color: "#fff", borderColor: "#1f6f43" };
const alert: React.CSSProperties = { margin: "0 0 16px", padding: 12, borderRadius: 8, background: "#fdecea", color: "#a4262c", fontSize: 14 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
