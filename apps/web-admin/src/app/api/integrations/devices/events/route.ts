import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function authorized(request: Request): boolean {
  const secret = (process.env.DEVICE_CONNECTOR_TOKEN ?? process.env.NOTIFICATIONS_CRON_SECRET ?? "").trim();
  if (!secret) return false;
  const auth = (request.headers.get("authorization") ?? "").trim();
  if (auth === `Bearer ${secret}`) return true;
  return (request.headers.get("x-device-token") ?? "").trim() === secret;
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const service = createServiceRoleClient();
  if (!service) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured" }, { status: 503 });

  let body: Record<string, unknown>;
  try { body = (await request.json()) as Record<string, unknown>; } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const tenantId = String(body.tenant_id ?? "").trim();
  if (!UUID_RE.test(tenantId)) return NextResponse.json({ error: "tenant_id must be UUID" }, { status: 400 });

  const { data, error } = await service.from("notifications_device_events").insert({
    tenant_id: tenantId,
    branch_id: typeof body.branch_id === "string" && UUID_RE.test(body.branch_id) ? body.branch_id : null,
    device_type: String(body.device_type ?? "other").slice(0, 50),
    device_id: typeof body.device_id === "string" ? body.device_id.slice(0, 120) : null,
    event_type: String(body.event_type ?? "device.event").slice(0, 120),
    source_ref: typeof body.source_ref === "string" ? body.source_ref.slice(0, 200) : null,
    payload_json: body.payload_json && typeof body.payload_json === "object" && !Array.isArray(body.payload_json) ? body.payload_json : {},
    status: "received",
  }).select("id,device_type,event_type,created_at").single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, data }, { status: 200 });
}
