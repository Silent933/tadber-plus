import type { AppEnv } from "../../config/env.ts";
import { restInsert, restPatch, restRpc, restSelect } from "../../db/supabase-rest.ts";

export type NotificationsTable =
  | "notifications_templates"
  | "notifications_providers"
  | "notifications_subscriptions"
  | "notifications_jobs"
  | "notifications_logs"
  | "notifications_webhook_inbox"
  | "notifications_event_inbox";

const SELECTS: Record<NotificationsTable, string> = {
  notifications_templates: "id,tenant_id,name,channel,subject,body,variables_json,is_active,created_at,updated_at",
  notifications_providers: "id,tenant_id,channel,name,provider_type,config_json,is_active,created_at,updated_at",
  notifications_subscriptions: "id,tenant_id,event_type,channel,template_id,provider_id,is_active,conditions_json,created_at,updated_at",
  notifications_jobs: "id,tenant_id,event_id,subscription_id,channel,provider_id,template_id,recipient,payload_json,status,attempts,max_attempts,last_error,idempotency_key,scheduled_at,next_attempt_at,claimed_at,sent_at,created_at,updated_at",
  notifications_logs: "id,tenant_id,job_id,event_id,channel,status,provider_message_id,response_json,error,created_at",
  notifications_webhook_inbox: "id,tenant_id,provider_id,provider_message_id,event_id,payload_json,status,error,received_at,processed_at,created_at",
  notifications_event_inbox: "id,tenant_id,source,source_id,event_id,event_type,payload_json,status,error,processed_at,created_at",
};

const ORDERS: Partial<Record<NotificationsTable, string>> = {
  notifications_templates: "name.asc",
  notifications_providers: "name.asc",
  notifications_subscriptions: "event_type.asc,channel.asc",
  notifications_jobs: "created_at.desc",
  notifications_logs: "created_at.desc",
  notifications_webhook_inbox: "created_at.desc",
  notifications_event_inbox: "created_at.desc",
};

export type NotificationsListQuery = {
  limit: number;
  offset: number;
  q?: string;
  status?: string;
  channel?: string;
  event_type?: string;
  source?: string;
};

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

export async function listNotifications<T = unknown>(env: AppEnv, token: string, table: NotificationsTable, tenantId: string, q: NotificationsListQuery) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: SELECTS[table],
    tenant_id: "eq." + tenantId,
    order: ORDERS[table] ?? "created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.status) params.status = "eq." + q.status;
  if (q.channel) params.channel = "eq." + q.channel;
  if (q.event_type) params.event_type = "eq." + q.event_type;
  if (q.source) params.source = "eq." + q.source;
  if (q.q) {
    if (table === "notifications_templates" || table === "notifications_providers") params.or = `(name.ilike.*${q.q}*)`;
    else if (table === "notifications_subscriptions" || table === "notifications_event_inbox") params.or = `(event_type.ilike.*${q.q}*)`;
  }
  const result = await restSelect<T>(env, token, table, params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function createNotifications<T = unknown>(env: AppEnv, token: string, table: NotificationsTable, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, table, payload);
  return rows[0] ?? null;
}

export async function patchNotifications<T = unknown>(env: AppEnv, token: string, table: NotificationsTable, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, table, { tenant_id: "eq." + tenantId, id: "eq." + id }, payload);
  return rows[0] ?? null;
}

export type NotificationsRpcName =
  | "notifications_ensure_defaults"
  | "notifications_enqueue_test"
  | "notifications_enqueue_from_event"
  | "notifications_pull_event_inboxes"
  | "notifications_scan_low_stock"
  | "notifications_claim_pending"
  | "notifications_mark_job_result"
  | "notifications_retry_job"
  | "notifications_capture_webhook";

export async function callNotificationsRpc<T = unknown>(env: AppEnv, token: string, fn: NotificationsRpcName, payload: Record<string, unknown>) {
  return restRpc<T>(env, token, fn, { p: payload });
}
