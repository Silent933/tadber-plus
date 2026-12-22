import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const expectedToken = (process.env.NOTIFICATIONS_WEBHOOK_TOKEN ?? "").trim();
  if (!expectedToken) {
    return NextResponse.json({ error: "Webhook receiver is not configured" }, { status: 503 });
  }
  const providedToken = (request.headers.get("x-tadber-webhook-token") ?? "").trim();
  if (!providedToken || !safeEqual(providedToken, expectedToken)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await request.text();
  const hmacSecret = (process.env.NOTIFICATIONS_WEBHOOK_HMAC_SECRET ?? "").trim();
  if (hmacSecret) {
    const signature = (request.headers.get("x-tadber-signature") ?? "").trim();
    const expected = createHmac("sha256", hmacSecret).update(raw).digest("hex");
    if (!signature || !safeEqual(signature, expected)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id.trim() : "";
  const providerMessageId = typeof body.provider_message_id === "string" ? body.provider_message_id.trim() : "";
  if (!UUID_RE.test(tenantId) || !providerMessageId) {
    return NextResponse.json({ error: "tenant_id (UUID) and provider_message_id are required" }, { status: 400 });
  }

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Webhook receiver service role is not configured" }, { status: 503 });
  }

  const payloadJson = body.payload_json && typeof body.payload_json === "object" && !Array.isArray(body.payload_json)
    ? body.payload_json : {};

  const { data, error } = await supabase.rpc("notifications_capture_webhook", {
    p: {
      tenant_id: tenantId,
      provider_id: typeof body.provider_id === "string" && UUID_RE.test(body.provider_id) ? body.provider_id : null,
      provider_message_id: providerMessageId,
      event_id: typeof body.event_id === "string" && UUID_RE.test(body.event_id) ? body.event_id : null,
      channel: typeof body.channel === "string" ? body.channel : "whatsapp",
      status: typeof body.status === "string" ? body.status : "delivered",
      payload_json: payloadJson,
    },
  });
  if (error) {
    return NextResponse.json({ error: "Webhook capture failed" }, { status: 400 });
  }
  return NextResponse.json({ data }, { status: 200 });
}
