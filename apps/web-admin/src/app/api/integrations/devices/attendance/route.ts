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
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const tenantId = String(body.tenant_id ?? "").trim();
  const employeeId = String(body.employee_id ?? "").trim();
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(employeeId)) {
    return NextResponse.json({ error: "tenant_id and employee_id must be UUIDs" }, { status: 400 });
  }

  const { data, error } = await service.rpc("notifications_ingest_attendance_device", {
    p: {
      tenant_id: tenantId,
      employee_id: employeeId,
      branch_id: typeof body.branch_id === "string" && UUID_RE.test(body.branch_id) ? body.branch_id : null,
      action: typeof body.action === "string" ? body.action : "check_in",
      work_date: typeof body.work_date === "string" ? body.work_date : null,
      method: typeof body.method === "string" ? body.method : "qr",
      device_id: typeof body.device_id === "string" ? body.device_id : null,
      source_ref: typeof body.source_ref === "string" ? body.source_ref : null,
      note: typeof body.note === "string" ? body.note : null,
      event_type: typeof body.event_type === "string" ? body.event_type : "attendance.device",
      device_type: typeof body.device_type === "string" ? body.device_type : "qr_scanner",
      payload_json: body.payload_json && typeof body.payload_json === "object" && !Array.isArray(body.payload_json) ? body.payload_json : {},
    },
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, data }, { status: 200 });
}
