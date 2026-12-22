// Server-side delivery adapters for P7 notifications.
// Credentials are read from process.env only; they are never stored in DB, code, or logs.

export type NotificationChannel = "whatsapp" | "email" | "sms" | "in_app";
export type ProviderType = "stub" | "in_app" | "meta_whatsapp" | "resend_email" | "twilio_sms" | "http_webhook";

export type SendInput = {
  jobId: string;
  channel: NotificationChannel;
  providerType: ProviderType;
  recipient: string | null;
  message: string;
  subject?: string | null;
};

export type SendResult = {
  ok: boolean;
  provider_message_id?: string;
  response_json: Record<string, unknown>;
  error?: string;
};

export function maskRecipient(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "-";
  if (!text.includes("@") && text.length <= 6) return text[0] + "***";
  if (text.includes("@")) {
    const [local, domain] = text.split("@");
    return (local ? local.slice(0, 2) : "") + "***@" + (domain ?? "");
  }
  if (text.length <= 8) return text.slice(0, 2) + "***";
  return text.slice(0, 3) + "***" + text.slice(-2);
}

function envValue(name: string): string {
  return (process.env[name] ?? "").trim();
}

async function postJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs = 10000): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = (await res.text()).slice(0, 1000);
    return { status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

function summarizeResponse(text: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    // Keep only safe, non-sensitive status fields.
    const safe: Record<string, unknown> = {};
    for (const key of ["id", "message_id", "sid", "status", "error", "name", "code"]) {
      if (parsed && typeof parsed[key] !== "undefined" && typeof parsed[key] !== "object") safe[key] = parsed[key];
    }
    if (Array.isArray(parsed) && parsed[0] && typeof parsed[0] === "object") {
      const first = parsed[0] as Record<string, unknown>;
      if (typeof first.id === "string") safe.id = first.id;
    }
    return safe;
  } catch {
    return { note: "non-json response" };
  }
}

function missingEnv(names: string[]): SendResult {
  return {
    ok: false,
    response_json: { mode: "env_missing", required_env: names },
    error: `Provider credentials are not configured in server environment (${names.join(", ")}).`,
  };
}

export async function sendNotification(input: SendInput): Promise<SendResult> {
  const { jobId, channel, providerType, recipient, message, subject } = input;

  if (providerType === "in_app") {
    return { ok: true, provider_message_id: `inapp-${jobId}`, response_json: { mode: "in_app" } };
  }
  if (providerType === "stub") {
    return { ok: true, provider_message_id: `stub-${jobId}`, response_json: { mode: "stub", note: "No external send" } };
  }
  if (!recipient || !recipient.trim()) {
    return { ok: false, response_json: { mode: "validation" }, error: "Recipient is required for external delivery" };
  }

  try {
    if (providerType === "meta_whatsapp") {
      const token = envValue("META_WHATSAPP_TOKEN");
      const phoneNumberId = envValue("META_WHATSAPP_PHONE_NUMBER_ID");
      if (!token || !phoneNumberId) return missingEnv(["META_WHATSAPP_TOKEN", "META_WHATSAPP_PHONE_NUMBER_ID"]);
      const res = await postJson(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
        { messaging_product: "whatsapp", to: recipient, type: "text", text: { body: message } },
        { Authorization: `Bearer ${token}` },
      );
      const response = summarizeResponse(res.text);
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, response_json: response, error: `WhatsApp provider returned HTTP ${res.status}` };
      }
      return { ok: true, provider_message_id: typeof response.id === "string" ? response.id : `wa-${jobId}`, response_json: response };
    }

    if (providerType === "resend_email") {
      const apiKey = envValue("RESEND_API_KEY");
      const from = envValue("RESEND_FROM_EMAIL");
      if (!apiKey || !from) return missingEnv(["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
      const res = await postJson(
        "https://api.resend.com/emails",
        { from, to: [recipient], subject: subject || "تَدبير", text: message },
        { Authorization: `Bearer ${apiKey}` },
      );
      const response = summarizeResponse(res.text);
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, response_json: response, error: `Email provider returned HTTP ${res.status}` };
      }
      return { ok: true, provider_message_id: typeof response.id === "string" ? response.id : `mail-${jobId}`, response_json: response };
    }

    if (providerType === "twilio_sms") {
      const sid = envValue("TWILIO_ACCOUNT_SID");
      const token = envValue("TWILIO_AUTH_TOKEN");
      const from = envValue("TWILIO_FROM");
      if (!sid || !token || !from) return missingEnv(["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"]);
      const body = new URLSearchParams({ To: recipient, From: from, Body: message }).toString();
      const auth = Buffer.from(`${sid}:${token}`).toString("base64");
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(10000),
      });
      const text = (await res.text()).slice(0, 1000);
      const response = summarizeResponse(text);
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, response_json: response, error: `SMS provider returned HTTP ${res.status}` };
      }
      return { ok: true, provider_message_id: typeof response.sid === "string" ? response.sid : `sms-${jobId}`, response_json: response };
    }

    if (providerType === "http_webhook") {
      const webhookUrl = envValue("NOTIFICATIONS_WEBHOOK_URL");
      if (!webhookUrl) return missingEnv(["NOTIFICATIONS_WEBHOOK_URL"]);
      const payload = { job_id: jobId, channel, recipient, message, subject: subject ?? null };
      const raw = JSON.stringify(payload);
      const headers: Record<string, string> = {};
      const secret = envValue("NOTIFICATIONS_WEBHOOK_SECRET");
      if (secret) {
        const crypto = await import("node:crypto");
        headers["x-tadber-signature"] = crypto.createHmac("sha256", secret).update(raw).digest("hex");
      }
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: raw,
        signal: AbortSignal.timeout(10000),
      });
      const text = (await res.text()).slice(0, 1000);
      const response = summarizeResponse(text);
      if (res.status < 200 || res.status >= 300) {
        return { ok: false, response_json: response, error: `Webhook provider returned HTTP ${res.status}` };
      }
      return { ok: true, provider_message_id: typeof response.id === "string" ? response.id : `hook-${jobId}`, response_json: response };
    }

    return { ok: false, response_json: { mode: "unsupported" }, error: `Unsupported provider type: ${providerType}` };
  } catch (err) {
    return {
      ok: false,
      response_json: { mode: "transport_error" },
      error: err instanceof Error && err.name === "AbortError" ? "Provider timed out" : "Provider delivery failed",
    };
  }
}
