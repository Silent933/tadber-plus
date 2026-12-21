export type AccountingReport = "trial-balance" | "general-ledger" | "income-statement";

export type ReportColumn = { key: string; label: string; numeric?: boolean };

export const REPORT_COLUMNS: Record<AccountingReport, ReportColumn[]> = {
  "trial-balance": [
    { key: "code", label: "الرمز" },
    { key: "name_ar", label: "الحساب" },
    { key: "type", label: "النوع" },
    { key: "opening", label: "افتتاحي", numeric: true },
    { key: "period_debit", label: "مدين الفترة", numeric: true },
    { key: "period_credit", label: "دائن الفترة", numeric: true },
    { key: "closing", label: "ختامي", numeric: true },
  ],
  "general-ledger": [
    { key: "entry_date", label: "التاريخ" },
    { key: "entry_no", label: "رقم القيد" },
    { key: "description", label: "البيان" },
    { key: "source_type", label: "المصدر" },
    { key: "debit", label: "مدين", numeric: true },
    { key: "credit", label: "دائن", numeric: true },
    { key: "balance", label: "الرصيد", numeric: true },
  ],
  "income-statement": [
    { key: "code", label: "الرمز" },
    { key: "name_ar", label: "الحساب" },
    { key: "type", label: "البند" },
    { key: "amount", label: "القيمة", numeric: true },
  ],
};

export const REPORT_LABELS: Record<AccountingReport, string> = {
  "trial-balance": "ميزان المراجعة",
  "general-ledger": "دفتر الأستاذ",
  "income-statement": "قائمة الدخل",
};

export type ReportResult = { rows: Record<string, any>[]; meta: Record<string, any> };

export function parseReport(value: string | string[] | undefined): AccountingReport {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "general-ledger" || v === "income-statement" ? v : "trial-balance";
}

export function parseReportFilters(params: { [key: string]: string | string[] | undefined }) {
  const one = (key: string) => {
    const v = params[key];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s.trim() ? s.trim() : undefined;
  };
  return {
    report: parseReport(params.report),
    from: one("from"),
    to: one("to"),
    account_id: one("account_id"),
    period_id: one("period_id"),
  };
}

export function reportQuery(filters: ReturnType<typeof parseReportFilters>, tenantId: string) {
  return {
    tenant_id: tenantId,
    ...(filters.from ? { date_from: filters.from } : {}),
    ...(filters.to ? { date_to: filters.to } : {}),
    ...(filters.period_id ? { period_id: filters.period_id } : {}),
    ...(filters.account_id ? { account_id: filters.account_id } : {}),
  };
}

export function toReportCsv(rows: Record<string, any>[], columns: ReportColumn[]): string {
  const escape = (v: unknown) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csvNumber = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n.toFixed(2) : "0.00";
  };
  return ["\uFEFF" + columns.map((c) => c.label).join(","), ...rows.map((r) => columns.map((c) => escape(c.numeric ? csvNumber(r[c.key]) : r[c.key])).join(","))].join("\r\n");
}

export function formatNumber(v: unknown): string {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00";
}
