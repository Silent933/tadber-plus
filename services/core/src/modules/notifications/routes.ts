import type { IncomingMessage, ServerResponse } from "node:http";
import { json, forbidden } from "../../common/http.ts";
import { validateRequest, getRequestUrl } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canReadNotifications, canManageNotifications } from "../../auth/rbac.ts";
import {
  callNotificationsRpc,
  createNotifications,
  listNotifications,
  patchNotifications,
  type NotificationsListQuery,
  type NotificationsTable,
} from "./repository.ts";
import { sendNotification, type NotificationChannel, type ProviderType } from "./providers.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

const CHANNELS = ["whatsapp", "email", "sms", "in_app"];
const PROVIDER_TYPES = ["stub", "in_app", "meta_whatsapp", "resend_email", "twilio_sms", "http_webhook"];

type Resource = {
  path: string;
  table: NotificationsTable;
  required: string[];
  allowed: string[];
  enums?: Record<string, string[]>;
  queryAllowed?: string[];
  queryEnums?: Record<string, string[]>;
};

const RESOURCES: Resource[] = [
  {
    path: "templates", table: "notifications_templates",
    required: ["name", "channel", "body"],
    allowed: ["name", "channel", "subject", "body", "variables_json", "is_active", "created_by", "updated_by"],
    enums: { channel: CHANNELS },
    queryAllowed: ["q", "channel", "status"],
    queryEnums: { channel: CHANNELS },
  },
  {
    path: "providers", table: "notifications_providers",
    required: ["name", "channel", "provider_type"],
    allowed: ["name", "channel", "provider_type", "config_json", "is_active", "created_by", "updated_by"],
    enums: { channel: CHANNELS, provider_type: PROVIDER_TYPES },
    queryAllowed: ["q", "channel", "status"],
    queryEnums: { channel: CHANNELS },
  },
  {
    path: "subscriptions", table: "notifications_subscriptions",
    required: ["event_type", "channel"],
    allowed: ["event_type", "channel", "template_id", "provider_id", "is_active", "conditions_json", "created_by", "updated_by"],
    enums: { channel: CHANNELS },
    queryAllowed: ["q", "channel", "event_type", "status"],
    queryEnums: { channel: CHANNELS },
  },
];

const READ_RESOURCES: Array<{ path: string; table: NotificationsTable; queryAllowed: string[]; queryEnums?: Record<string, string[]> }> = [
  { path: "jobs", table: "notifications_jobs", queryAllowed: ["q", "status", "channel", "event_type"], queryEnums: { channel: CHANNELS } },
  { path: "logs", table: "notifications_logs", queryAllowed: ["status", "channel"], queryEnums: { channel: CHANNELS } },
  { path: "webhook-inbox", table: "notifications_webhook_inbox", queryAllowed: ["status"] },
  { path: "event-inbox", table: "notifications_event_inbox", queryAllowed: ["q", "status", "source", "event_type"] },
];

function paging(url: URL): { limit: number; offset: number } {
  const rawLimit = Number(url.searchParams.get("limit") || "50");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
  const rawCursor = url.searchParams.get("cursor");
  const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  return { limit, offset };
}

function listQuery(url: URL, allowed: string[]): NotificationsListQuery {
  const { limit, offset } = paging(url);
  const q: NotificationsListQuery = { limit, offset };
  for (const key of ["q", "status", "channel", "event_type", "source"]) {
    const v = url.searchParams.get(key);
    if (v && allowed.includes(key)) (q as Record<string, unknown>)[key] = v;
  }
  return q;
}

function startDbAccess(req: IncomingMessage, res: ServerResponse, env: AppContext["env"], rc: RequestContext, actionLabel: string): { token: string; tenantId: string } | null {
  if (!isDbConfigured(env)) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: `Notifications database is not configured for ${actionLabel}.`, trace_id: rc.requestId } });
    return null;
  }
  if (!rc.tenantId) {
    json(res, 400, { error: { code: "TENANT_CONTEXT_REQUIRED", message: `A tenant context is required for ${actionLabel}.`, trace_id: rc.requestId } });
    return null;
  }
  const token = getUserToken(req);
  if (!token) {
    json(res, 401, { error: { code: "UNAUTHORIZED", message: `A Supabase access token is required for ${actionLabel}.`, trace_id: rc.requestId } });
    return null;
  }
  return { token, tenantId: rc.tenantId };
}

function handleDbError(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: "Notifications database is not configured for the core service.", trace_id: requestId } });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, { error: { code: "DB_QUERY_FAILED", message: "Notifications query failed.", details: { status: err.status, detail: err.detail }, trace_id: requestId } });
    return true;
  }
  return false;
}

type ClaimedJob = {
  id: string;
  tenant_id: string;
  channel: NotificationChannel;
  provider_id: string | null;
  recipient: string | null;
  payload_json: { message?: string; subject?: string } & Record<string, unknown>;
};

export function registerNotificationsRoutes(add: AddRoute) {
  add("GET", "/api/v1/notifications/health", async (_req, res) => {
    json(res, 200, { ok: true, module: "notifications", status: "active" });
  }, { public: true });

  for (const resource of RESOURCES) {
    add("GET", `/api/v1/notifications/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canReadNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const allowed = resource.queryAllowed ?? [];
      const v = await validateRequest(req, res, { query: { allowed: [...allowed, "limit", "cursor"], enums: resource.queryEnums, integers: ["limit"] } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "notifications reads"); if (!s) return;
      try {
        const result = await listNotifications(ctx.env, s.token, resource.table, s.tenantId, listQuery(url, allowed));
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
    });

    add("POST", `/api/v1/notifications/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { required: resource.required, allowed: resource.allowed, enums: resource.enums } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "notifications writes"); if (!s) return;
      try {
        const row = await createNotifications(ctx.env, s.token, resource.table, { tenant_id: s.tenantId, ...(v.body ?? {}) });
        json(res, 201, { data: row });
      } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
    });
  }

  for (const resource of READ_RESOURCES) {
    add("GET", `/api/v1/notifications/${resource.path}`, async (req, res, ctx, _p, rc) => {
      if (!canReadNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const url = getRequestUrl(req);
      const v = await validateRequest(req, res, { query: { allowed: [...resource.queryAllowed, "limit", "cursor"], enums: resource.queryEnums, integers: ["limit"] } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, "notifications reads"); if (!s) return;
      try {
        const result = await listNotifications(ctx.env, s.token, resource.table, s.tenantId, listQuery(url, resource.queryAllowed));
        json(res, 200, { data: result.rows, meta: result.meta });
      } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
    });
  }

  add("PATCH", "/api/v1/notifications/templates/:id", async (req, res, ctx, params, rc) => {
    if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowed: ["name", "subject", "body", "variables_json", "is_active", "updated_by"], enums: {} } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "template update"); if (!s) return;
    try {
      const row = await patchNotifications(ctx.env, s.token, "notifications_templates", s.tenantId, params.id, { ...(v.body ?? {}), updated_by: rc.profile?.id });
      json(res, 200, { data: row });
    } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/notifications/ensure-defaults", async (req, res, ctx, _p, rc) => {
    if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "notifications defaults"); if (!s) return;
    try {
      const result = await callNotificationsRpc(ctx.env, s.token, "notifications_ensure_defaults", { tenant_id: s.tenantId });
      json(res, 200, { data: result });
    } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/notifications/test", async (req, res, ctx, _p, rc) => {
    if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true, allowed: ["channel", "recipient", "template_id", "provider_id", "event_id", "idempotency_key", "message"], enums: { channel: CHANNELS } } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "test notification"); if (!s) return;
    try {
      const result = await callNotificationsRpc(ctx.env, s.token, "notifications_enqueue_test", { tenant_id: s.tenantId, ...(v.body ?? {}) });
      json(res, 200, { data: result });
    } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
  });

  const rpcActions: Array<{ path: string; fn: "notifications_enqueue_from_event" | "notifications_pull_event_inboxes" | "notifications_scan_low_stock" | "notifications_capture_webhook"; allowed: string[] }> = [
    { path: "events/enqueue", fn: "notifications_enqueue_from_event", allowed: ["event_id", "event_type", "payload_json"] },
    { path: "events/pull", fn: "notifications_pull_event_inboxes", allowed: ["limit"] },
    { path: "events/scan-low-stock", fn: "notifications_scan_low_stock", allowed: ["limit"] },
    { path: "webhooks", fn: "notifications_capture_webhook", allowed: ["provider_id", "provider_message_id", "event_id", "channel", "status", "payload_json"] },
  ];

  for (const action of rpcActions) {
    add("POST", `/api/v1/notifications/${action.path}`, async (req, res, ctx, _p, rc) => {
      if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
      const v = await validateRequest(req, res, { body: { allowed: action.allowed, enums: { channel: CHANNELS } } }); if (!v) return;
      const s = startDbAccess(req, res, ctx.env, rc, action.path); if (!s) return;
      try {
        const result = await callNotificationsRpc(ctx.env, s.token, action.fn, { tenant_id: s.tenantId, ...(v.body ?? {}) });
        json(res, 200, { data: result });
      } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
    });
  }

  add("POST", "/api/v1/notifications/process", async (req, res, ctx, _p, rc) => {
    if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true, allowed: ["limit"] } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "notification delivery"); if (!s) return;
    try {
      const claim = await callNotificationsRpc<{ jobs?: ClaimedJob[] }>(ctx.env, s.token, "notifications_claim_pending", {
        tenant_id: s.tenantId,
        limit: Number((v.body as Record<string, unknown> | undefined)?.limit ?? 10),
      });
      let sent = 0;
      let failed = 0;
      const providers = await listNotifications<{ id: string; provider_type: ProviderType; is_active: boolean }>(
        ctx.env, s.token, "notifications_providers", s.tenantId, { limit: 100, offset: 0 },
      );
      for (const job of claim?.jobs ?? []) {
        let providerType: ProviderType = "stub";
        if (job.provider_id) {
          const provider = providers.rows.find((p) => p.id === job.provider_id);
          if (!provider || !provider.is_active) {
            await callNotificationsRpc(ctx.env, s.token, "notifications_mark_job_result", {
              tenant_id: s.tenantId, job_id: job.id, status: "failed", error: "Provider missing or inactive",
            });
            failed += 1;
            continue;
          }
          providerType = provider.provider_type;
        } else if (job.channel !== "in_app") {
          await callNotificationsRpc(ctx.env, s.token, "notifications_mark_job_result", {
            tenant_id: s.tenantId, job_id: job.id, status: "failed", error: "No provider configured for channel",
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
        await callNotificationsRpc(ctx.env, s.token, "notifications_mark_job_result", {
          tenant_id: s.tenantId,
          job_id: job.id,
          status: delivery.ok ? "sent" : "failed",
          provider_message_id: delivery.provider_message_id,
          response_json: delivery.response_json,
          error: delivery.error,
        });
        if (delivery.ok) sent += 1; else failed += 1;
      }
      json(res, 200, { data: { status: "ok", claimed: (claim?.jobs ?? []).length, sent, failed } });
    } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
  });

  add("POST", "/api/v1/notifications/jobs/:id/retry", async (req, res, ctx, params, rc) => {
    if (!canManageNotifications(rc)) return forbidden(res, "Insufficient permissions", rc.requestId);
    const v = await validateRequest(req, res, { body: { allowEmpty: true } }); if (!v) return;
    const s = startDbAccess(req, res, ctx.env, rc, "job retry"); if (!s) return;
    try {
      const result = await callNotificationsRpc(ctx.env, s.token, "notifications_retry_job", { tenant_id: s.tenantId, job_id: params.id });
      json(res, 200, { data: result });
    } catch (err) { if (!handleDbError(res, err, rc.requestId)) throw err; }
  });
}
