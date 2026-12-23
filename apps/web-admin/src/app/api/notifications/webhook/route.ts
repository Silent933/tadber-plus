import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function verifyMetaSignature(raw: string, header: string, appSecret: string): boolean {
  // Meta/WhatsApp: X-Hub-Signature-256: sha256=<hex>
  const prefix = "sha256=";
  const provided = header.startsWith(prefix) ? header.slice(prefix.length) : header;
  const expected = createHmac("sha256", appSecret).update(raw).digest("hex");
  return safeEqual(provided, expected);
}

function verifyTwilioSignature(url: string, params: Record<string, string>, signature: string, authToken: string): boolean {
  // Twilio: base string = URL + sorted(paramName+paramValue), HMAC-SHA1, base64.
  const data = Object.keys(params).sort().reduce((acc, key) => acc + key + (params[key] ?? ""), url);
  const expected = createHmac("sha1", authToken).update(data).digest("base64");
  return safeEqual(signature, expected);
}

async function parseBody(request: Request, raw: string): Promise<Record<string, unknown>> {
  const ct = (request.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const [k, v] of params.entries()) out[k] = v;
    return out;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid body");
  return parsed as Record<string, unknown>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  // Meta webhook verification challenge.
  const mode = request.nextUrl.searchParams.get("hub.mode");
  const token = request.nextUrl.searchParams.get("hub.verify_token");
  const challenge = request.nextUrl.searchParams.get("hub.challenge");
  const expected = (process.env.META_WHATSAPP_VERIFY_TOKEN ?? process.env.NOTIFICATIONS_WEBHOOK_TOKEN ?? "").trim();
  if (mode === "subscribe" && token && expected && safeEqual(token, expected) && challenge) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function POST(request: NextRequest) {
  const expectedToken = (process.env.NOTIFICATIONS_WEBHOOK_TOKEN ?? "").trim();
  const raw = await request.text();
  const metaSig = (request.headers.get("x-hub-signature-256") ?? "").trim();
  const twilioSig = (request.headers.get("x-twilio-signature") ?? "").trim();
  const providedToken = (request.headers.get("x-tadber-webhook-token") ?? "").trim();
  const genericSig = (request.headers.get("x-tadber-signature") ?? "").trim();

  let authorized = false;

  // Provider-specific signatures (preferred when configured).
  const metaSecret = (process.env.META_APP_SECRET ?? "").trim();
  if (metaSig && metaSecret) {
    authorized = verifyMetaSignature(raw, metaSig, metaSecret);
    if (!authorized) return NextResponse.json({ error: "Invalid Meta signature" }, { status: 401 });
  }

  const twilioToken = (process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  if (!authorized && twilioSig && twilioToken) {
    const params = Object.fromEntries(new URLSearchParams(raw).entries());
    const url = process.env.TWILIO_WEBHOOK_URL?.trim() || request.url;
    authorized = verifyTwilioSignature(url, params, twilioSig, twilioToken);
    if (!authorized) return NextResponse.json({ error: "Invalid Twilio signature" }, { status: 401 });
  }

  const hmacSecret = (process.env.NOTIFICATIONS_WEBHOOK_HMAC_SECRET ?? "").trim();
  if (!authorized && genericSig && hmacSecret) {
    const expected = createHmac("sha256", hmacSecret).update(raw).digest("hex");
    authorized = safeEqual(genericSig, expected);
    if (!authorized) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  // Generic token auth (backward compatible / internal adapters).
  if (!authorized) {
    if (!expectedToken) {
      return NextResponse.json({ error: "Webhook receiver is not configured" }, { status: 503 });
    }
    if (!providedToken || !safeEqual(providedToken, expectedToken)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    authorized = true;
  }

  let body: Record<string, unknown>;
  try {
    body = await parseBody(request, raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Meta status payloads may not include our tenant_id/message shape; accept and store best-effort.
  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id.trim() : "";
  const providerMessageId =
    (typeof body.provider_message_id === "string" && body.provider_message_id.trim()) ||
    (typeof body.MessageSid === "string" && body.MessageSid.trim()) ||
    (typeof body.SmsSid === "string" && body.SmsSid.trim()) ||
    (typeof body.message_id === "string" && body.message_id.trim()) ||
    "";

  // For provider-native callbacks without tenant_id, require tenant_id query/header fallback.
  const tenantFallback = (request.nextUrl.searchParams.get("tenant_id") ?? request.headers.get("x-tadber-tenant-id") ?? "").trim();
  const resolvedTenant = UUID_RE.test(tenantId) ? tenantId : (UUID_RE.test(tenantFallback) ? tenantFallback : "");
  if (!resolvedTenant || !providerMessageId) {
    // Acknowledge verified Meta/Twilio callbacks that don't map to our internal schema.
    if (metaSig || twilioSig) return NextResponse.json({ ok: true, ignored: true }, { status: 200 });
    return NextResponse.json({ error: "tenant_id (UUID) and provider_message_id are required" }, { status: 400 });
  }

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Webhook receiver service role is not configured" }, { status: 503 });
  }

  const payloadJson = body.payload_json && typeof body.payload_json === "object" && !Array.isArray(body.payload_json)
    ? (body.payload_json as Record<string, unknown>)
    : body;

  const { data, error } = await supabase.rpc("notifications_capture_webhook", {
    p: {
      tenant_id: resolvedTenant,
      provider_id: typeof body.provider_id === "string" && UUID_RE.test(body.provider_id) ? body.provider_id : null,
      provider_message_id: providerMessageId,
      event_id: typeof body.event_id === "string" && UUID_RE.test(body.event_id) ? body.event_id : null,
      channel: typeof body.channel === "string" ? body.channel : (twilioSig ? "sms" : "whatsapp"),
      status: typeof body.status === "string" ? body.status : (typeof body.MessageStatus === "string" ? body.MessageStatus : "delivered"),
      payload_json: payloadJson,
    },
  });
  if (error) {
    return NextResponse.json({ error: "Webhook capture failed" }, { status: 400 });
  }
  return NextResponse.json({ data }, { status: 200 });
}
