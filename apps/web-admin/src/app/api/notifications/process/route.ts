import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { getSessionContext } from "@/lib/auth";
import { processPendingNotifications } from "@/lib/notifications/process";

function authorizedCron(request: Request): boolean {
  const secret = (process.env.NOTIFICATIONS_CRON_SECRET ?? process.env.CRON_SECRET ?? "").trim();
  if (!secret) return false;
  const auth = (request.headers.get("authorization") ?? "").trim();
  if (auth === `Bearer ${secret}`) return true;
  const header = (request.headers.get("x-cron-secret") ?? "").trim();
  return header === secret;
}

async function runForTenant(tenantId: string, limit: number) {
  const service = createServiceRoleClient();
  if (!service) return { error: "service_role_missing" as const };
  const [pull, lowStock] = await Promise.all([
    service.rpc("notifications_pull_event_inboxes", { p: { tenant_id: tenantId, limit: 100 } }),
    service.rpc("notifications_scan_low_stock", { p: { tenant_id: tenantId, limit: 200 } }),
  ]);
  const processed = await processPendingNotifications(service, tenantId, limit);
  return {
    tenant_id: tenantId,
    pulled: pull.error ? { error: pull.error.message } : pull.data,
    low_stock: lowStock.error ? { error: lowStock.error.message } : lowStock.data,
    processed,
  };
}

export async function POST(request: Request) {
  const limitRaw = Number(new URL(request.url).searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;

  if (authorizedCron(request)) {
    const service = createServiceRoleClient();
    if (!service) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured" }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const tenantId = typeof body?.tenant_id === "string" ? body.tenant_id : "";
    if (tenantId) {
      return NextResponse.json({ ok: true, mode: "cron", result: await runForTenant(tenantId, limit) });
    }
    const { data: tenants, error } = await service.from("tenants").select("id").limit(200);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const results = [];
    for (const t of tenants ?? []) {
      results.push(await runForTenant((t as { id: string }).id, limit));
    }
    return NextResponse.json({ ok: true, mode: "cron", tenants: results.length, results });
  }

  const ctx = await getSessionContext();
  if (!ctx.authUser || !ctx.profile) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const roleNames = (ctx.memberships ?? []).map((m) => String(m.role_name ?? "").toLowerCase());
  const allowed = roleNames.some((r: string) => ["owner", "admin", "manager"].includes(r));
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const supabase = createClient();
  const tenantId = ctx.profile.tenant_id;
  const [pull, lowStock] = await Promise.all([
    supabase.rpc("notifications_pull_event_inboxes", { p: { tenant_id: tenantId, limit: 100 } }),
    supabase.rpc("notifications_scan_low_stock", { p: { tenant_id: tenantId, limit: 200 } }),
  ]);
  const processed = await processPendingNotifications(supabase as unknown as import("@supabase/supabase-js").SupabaseClient, tenantId, limit);
  return NextResponse.json({
    ok: true,
    mode: "session",
    result: { tenant_id: tenantId, pulled: pull.data ?? pull.error?.message, low_stock: lowStock.data ?? lowStock.error?.message, processed },
  });
}

export async function GET(request: Request) {
  // Vercel Cron invokes GET. Require cron secret.
  if (!authorizedCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return POST(request);
}
