"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageNotifications, type AuthedContext } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { sendNotification, type NotificationChannel, type ProviderType } from "@/lib/notifications/providers";
import { friendlyNotificationsError } from "./action-errors";

export type NotificationsActionState = { error?: string; success?: string; result?: unknown };

const CHANNELS = ["whatsapp", "email", "sms", "in_app"];
const PROVIDER_TYPES = ["stub", "in_app", "meta_whatsapp", "resend_email", "twilio_sms", "http_webhook"];
const SECRET_KEY_HINTS = ["token", "secret", "password", "api_key", "apikey", "authorization", "credential"];

function text(v: FormDataEntryValue | null): string { return typeof v === "string" ? v.trim() : ""; }
function nullText(v: FormDataEntryValue | null): string | null { return text(v) || null; }
function num(v: FormDataEntryValue | null, fallback: number): number {
  const n = Number(text(v) || fallback);
  return Number.isFinite(n) ? n : fallback;
}

function manageGuard(ctx: AuthedContext): string | null {
  return canManageNotifications(ctx) ? null : "غير مصرح بإدارة التنبيهات والتكاملات.";
}

async function audit(ctx: AuthedContext, action: string, entityType: string, entityId: string | null, after: unknown) {
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action, entityType, entityId, after });
}

function revalidateAll() {
  revalidatePath("/app/notifications");
  revalidatePath("/app/notifications/templates");
  revalidatePath("/app/notifications/providers");
  revalidatePath("/app/notifications/subscriptions");
  revalidatePath("/app/notifications/jobs");
  revalidatePath("/app/notifications/logs");
  revalidatePath("/app/notifications/events");
  revalidatePath("/app/notifications/webhooks");
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function rejectSecretKeys(obj: Record<string, unknown>): string | null {
  for (const key of Object.keys(obj)) {
    if (SECRET_KEY_HINTS.some((hint) => key.toLowerCase().includes(hint))) {
      return "لا تُحفظ الأسرار أو المفاتيح في قاعدة البيانات؛ استخدم متغيرات البيئة على الخادم.";
    }
  }
  return null;
}

export async function ensureDefaultsAction(_prev: NotificationsActionState, _formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_ensure_defaults", { p: { tenant_id: ctx.profile.tenant_id } });
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.defaults.ensure", "notifications_defaults", null, data);
  revalidateAll();
  return { success: "تم تجهيز القوالب والمزود والاشتراك الافتراضي.", result: data };
}

export async function createTemplateAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const name = text(formData.get("name"));
  const channel = text(formData.get("channel"));
  const body = text(formData.get("body"));
  if (!name || !body || !CHANNELS.includes(channel)) return { error: "الاسم والقناة ونص القالب مطلوبة." };
  const subject = nullText(formData.get("subject"));
  const variables = text(formData.get("variables"))
    .split(/[،,\s]+/).map((v) => v.replace(/^\{\{|\}\}$/g, "").trim()).filter(Boolean);
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_templates").insert({
    tenant_id: ctx.profile.tenant_id, name, channel, subject, body,
    variables_json: variables, is_active: true, created_by: ctx.profile.id, updated_by: ctx.profile.id,
  }).select("id,name,channel,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.template.create", "notifications_template", data.id, data);
  revalidateAll();
  return { success: "تم حفظ القالب.", result: data };
}

export async function toggleTemplateAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const id = text(formData.get("id"));
  const isActive = text(formData.get("is_active")) === "true";
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_templates")
    .update({ is_active: isActive, updated_by: ctx.profile.id })
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", id)
    .select("id,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, isActive ? "notifications.template.enable" : "notifications.template.disable", "notifications_template", id, data);
  revalidateAll();
  return { success: isActive ? "تم تفعيل القالب." : "تم تعطيل القالب." };
}

export async function createProviderAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const name = text(formData.get("name"));
  const channel = text(formData.get("channel"));
  const providerType = text(formData.get("provider_type")) || "stub";
  if (!name || !CHANNELS.includes(channel) || !PROVIDER_TYPES.includes(providerType)) return { error: "اسم المزود والقناة والنوع غير صحيحة." };
  const config = parseJsonObject(text(formData.get("config_json")));
  if (!config) return { error: "إعدادات المزود يجب أن تكون JSON صالحًا (بدون أسرار)." };
  const secretError = rejectSecretKeys(config);
  if (secretError) return { error: secretError };
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_providers").insert({
    tenant_id: ctx.profile.tenant_id, name, channel, provider_type: providerType,
    config_json: config, is_active: true, created_by: ctx.profile.id, updated_by: ctx.profile.id,
  }).select("id,name,channel,provider_type,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.provider.create", "notifications_provider", data.id, data);
  revalidateAll();
  return { success: "تم حفظ المزود. تُقرأ بيانات الاعتماد من متغيرات البيئة فقط.", result: data };
}

export async function toggleProviderAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const id = text(formData.get("id"));
  const isActive = text(formData.get("is_active")) === "true";
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_providers")
    .update({ is_active: isActive, updated_by: ctx.profile.id })
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", id)
    .select("id,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, isActive ? "notifications.provider.enable" : "notifications.provider.disable", "notifications_provider", id, data);
  revalidateAll();
  return { success: isActive ? "تم تفعيل المزود." : "تم تعطيل المزود." };
}

export async function createSubscriptionAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const eventType = text(formData.get("event_type"));
  const channel = text(formData.get("channel"));
  if (!eventType || !CHANNELS.includes(channel)) return { error: "نوع الحدث والقناة مطلوبان." };
  const conditions = parseJsonObject(text(formData.get("conditions_json")));
  if (!conditions) return { error: "شروط الاشتراك يجب أن تكون JSON صالحًا." };
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_subscriptions").insert({
    tenant_id: ctx.profile.tenant_id, event_type: eventType, channel,
    template_id: nullText(formData.get("template_id")),
    provider_id: nullText(formData.get("provider_id")),
    conditions_json: conditions, is_active: true,
    created_by: ctx.profile.id, updated_by: ctx.profile.id,
  }).select("id,event_type,channel,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.subscription.create", "notifications_subscription", data.id, data);
  revalidateAll();
  return { success: "تم إنشاء الاشتراك بالحدث.", result: data };
}

export async function toggleSubscriptionAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const id = text(formData.get("id"));
  const isActive = text(formData.get("is_active")) === "true";
  const supabase = createClient();
  const { data, error } = await supabase.from("notifications_subscriptions")
    .update({ is_active: isActive, updated_by: ctx.profile.id })
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", id)
    .select("id,is_active").single();
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, isActive ? "notifications.subscription.enable" : "notifications.subscription.disable", "notifications_subscription", id, data);
  revalidateAll();
  return { success: isActive ? "تم تفعيل الاشتراك." : "تم تعطيل الاشتراك." };
}

export async function enqueueTestAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const channel = text(formData.get("channel")) || "in_app";
  if (!CHANNELS.includes(channel)) return { error: "القناة غير صحيحة." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_enqueue_test", {
    p: {
      tenant_id: ctx.profile.tenant_id, channel,
      recipient: nullText(formData.get("recipient")),
      message: nullText(formData.get("message")),
      template_id: nullText(formData.get("template_id")),
      provider_id: nullText(formData.get("provider_id")),
      event_id: nullText(formData.get("event_id")),
    },
  });
  if (error) return { error: friendlyNotificationsError(error.message) };
  const status = (data as { status?: string } | null)?.status ?? "ok";
  await audit(ctx, "notifications.test.enqueue", "notifications_job", null, data);
  revalidateAll();
  return status === "duplicate"
    ? { success: "هذه التجربة مسجلة مسبقًا (لن يُنشأ إشعار مكرر).", result: data }
    : { success: "تمت إضافة إشعار التجربة إلى الطابور.", result: data };
}

export async function enqueueEventAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const eventId = text(formData.get("event_id"));
  const eventType = text(formData.get("event_type"));
  const payload = parseJsonObject(text(formData.get("payload_json")));
  if (!eventId || !eventType || !payload) return { error: "معرّف الحدث ونوعه وبيانات JSON صالحة مطلوبة." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_enqueue_from_event", {
    p: { tenant_id: ctx.profile.tenant_id, event_id: eventId, event_type: eventType, payload_json: payload },
  });
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.event.enqueue", "notifications_event", eventId, data);
  revalidateAll();
  const created = (data as { created_jobs?: number } | null)?.created_jobs ?? 0;
  return { success: `تمت معالجة الحدث وإنشاء ${created} مهمة إرسال.`, result: data };
}

export async function pullEventsAction(_prev: NotificationsActionState, _formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_pull_event_inboxes", { p: { tenant_id: ctx.profile.tenant_id, limit: 100 } });
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.events.pull", "notifications_event_inbox", null, data);
  revalidateAll();
  const enqueued = (data as { enqueued_events?: number } | null)?.enqueued_events ?? 0;
  return { success: `تم فحص صناديق الأحداث واستهلاك ${enqueued} حدث جديد.`, result: data };
}

export async function scanLowStockAction(_prev: NotificationsActionState, _formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_scan_low_stock", { p: { tenant_id: ctx.profile.tenant_id, limit: 200 } });
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.inventory.scan_low_stock", "notifications_event", null, data);
  revalidateAll();
  const enqueued = (data as { enqueued_events?: number } | null)?.enqueued_events ?? 0;
  return { success: `فحص نقص المخزون: ${enqueued} حدث جديد مؤهّل للإشعار.`, result: data };
}

type ClaimedJob = {
  id: string;
  channel: NotificationChannel;
  provider_id: string | null;
  recipient: string | null;
  payload_json: { message?: string; subject?: string } & Record<string, unknown>;
};

export async function processPendingAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const limit = Math.min(Math.max(num(formData.get("limit"), 20), 1), 100);
  const { data, error } = await supabase.rpc("notifications_claim_pending", { p: { tenant_id: ctx.profile.tenant_id, limit } });
  if (error) return { error: friendlyNotificationsError(error.message) };
  const jobs = ((data as { jobs?: ClaimedJob[] } | null)?.jobs ?? []) as ClaimedJob[];
  let sent = 0;
  let failed = 0;
  const resultErrors: string[] = [];

  for (const job of jobs) {
    let providerType: ProviderType = "stub";
    if (job.provider_id) {
      const { data: provider, error: pErr } = await supabase.from("notifications_providers")
        .select("provider_type,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("id", job.provider_id).maybeSingle();
      if (pErr || !provider || !provider.is_active) {
        await supabase.rpc("notifications_mark_job_result", {
          p: { tenant_id: ctx.profile.tenant_id, job_id: job.id, status: "failed", error: "المزود غير موجود أو غير نشط." },
        });
        failed += 1;
        continue;
      }
      providerType = provider.provider_type as ProviderType;
    } else if (job.channel !== "in_app") {
      await supabase.rpc("notifications_mark_job_result", {
        p: { tenant_id: ctx.profile.tenant_id, job_id: job.id, status: "failed", error: "لا يوجد مزود مهيّأ لهذه القناة." },
      });
      failed += 1;
      continue;
    }

    const delivery = await sendNotification({
      jobId: job.id,
      channel: job.channel,
      providerType: job.channel === "in_app" ? "in_app" : providerType,
      recipient: job.recipient,
      message: job.payload_json?.message ?? "",
      subject: job.payload_json?.subject ?? null,
    });
    const { error: resultError } = await supabase.rpc("notifications_mark_job_result", {
      p: {
        tenant_id: ctx.profile.tenant_id,
        job_id: job.id,
        status: delivery.ok ? "sent" : "failed",
        provider_message_id: delivery.provider_message_id,
        response_json: delivery.response_json,
        error: delivery.error,
      },
    });
    if (resultError) {
      failed += 1;
      resultErrors.push(friendlyNotificationsError(resultError.message));
    } else if (delivery.ok) sent += 1;
    else failed += 1;
  }

  await audit(ctx, "notifications.jobs.process", "notifications_job", null, { claimed: jobs.length, sent, failed });
  revalidateAll();
  if (resultErrors.length) {
    return { error: `تعذّر تسجيل نتيجة ${resultErrors.length} مهمة: ${resultErrors[0]}`, result: { claimed: jobs.length, sent, failed } };
  }
  return { success: `تمت المعالجة: ${sent} تم إرسالها، ${failed} فاشلة/قيد إعادة المحاولة.`, result: { claimed: jobs.length, sent, failed } };
}

export async function retryJobAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const jobId = text(formData.get("job_id"));
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_retry_job", { p: { tenant_id: ctx.profile.tenant_id, job_id: jobId } });
  if (error) return { error: friendlyNotificationsError(error.message) };
  await audit(ctx, "notifications.job.retry", "notifications_job", jobId, data);
  revalidateAll();
  return { success: "أُعيدت المهمة إلى الطابور.", result: data };
}

export async function captureWebhookAction(_prev: NotificationsActionState, formData: FormData): Promise<NotificationsActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const providerMessageId = text(formData.get("provider_message_id"));
  if (!providerMessageId) return { error: "معرّف رسالة المزود مطلوب." };
  const payload = parseJsonObject(text(formData.get("payload_json")));
  if (!payload) return { error: "حمولة Webhook يجب أن تكون JSON صالحًا." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("notifications_capture_webhook", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      provider_id: nullText(formData.get("provider_id")),
      provider_message_id: providerMessageId,
      event_id: nullText(formData.get("event_id")),
      channel: text(formData.get("channel")) || "whatsapp",
      status: text(formData.get("status")) || "delivered",
      payload_json: payload,
    },
  });
  if (error) return { error: friendlyNotificationsError(error.message) };
  const status = (data as { status?: string } | null)?.status ?? "ok";
  const webhookId = (data as { webhook?: { id?: string } } | null)?.webhook?.id ?? null;
  await audit(ctx, "notifications.webhook.capture", "notifications_webhook", webhookId, data);
  revalidateAll();
  return status === "duplicate"
    ? { success: "Webhook مكرر؛ تم تجاهله دون إنشاء سجل جديد.", result: data }
    : { success: "تم تسجيل Webhook ومعالجته.", result: data };
}
