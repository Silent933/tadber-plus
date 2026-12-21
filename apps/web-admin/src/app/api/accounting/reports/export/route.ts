import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth";
import { canViewAccounting } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import {
  REPORT_COLUMNS,
  parseReportFilters,
  reportQuery,
  toReportCsv,
  type ReportResult,
} from "@/lib/accounting-reports";

const RPC = {
  "trial-balance": "accounting_trial_balance",
  "general-ledger": "accounting_general_ledger",
  "income-statement": "accounting_income_statement",
} as const;

export async function GET(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authUser || !ctx.profile || !canViewAccounting(ctx)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const raw: { [key: string]: string | string[] | undefined } = {};
  for (const key of ["report", "from", "to", "account_id", "period_id"]) {
    const value = params.get(key);
    if (value) raw[key] = value;
  }
  const filters = parseReportFilters(raw);
  if (filters.report === "general-ledger" && !filters.account_id) {
    return NextResponse.json({ error: "account_id required" }, { status: 400 });
  }
  const supabase = createClient();
  const { data, error } = await supabase.rpc(RPC[filters.report], {
    p: reportQuery({ ...filters, from: filters.from, to: filters.to }, ctx.profile.tenant_id),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const result = (data ?? {}) as ReportResult;
  const rows = Array.isArray(result.rows) ? result.rows : [];
  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: `accounting.report.export.${filters.report}`,
    entityType: "accounting_report",
    entityId: null,
    after: { rows: rows.length, from: filters.from, to: filters.to },
  });

  return new NextResponse(toReportCsv(rows, REPORT_COLUMNS[filters.report]), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tadber-${filters.report}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
