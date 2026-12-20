import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth";
import { canViewAudit } from "@/lib/guards";
import { applyAuditFilters, parseAuditFilters, toCsv } from "@/lib/audit-query";

export async function GET(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authUser || !ctx.profile || !canViewAudit(ctx)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const filters = parseAuditFilters(new URL(request.url).searchParams);
  const supabase = createClient();
  let query = applyAuditFilters(
    supabase.from("audit_logs")
      .select("id, action, entity_type, entity_id, actor_user_id, reason, before_json, after_json, created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("created_at", { ascending: false }),
    filters,
  );
  query = query.range(0, Math.min(filters.pageSize, 100) - 1);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return new NextResponse(toCsv(data ?? []), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tadber-audit-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
