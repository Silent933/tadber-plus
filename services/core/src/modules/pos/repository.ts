import type { AppEnv } from "../../config/env.ts";
import { restInsert, restRpc, restSelect } from "../../db/supabase-rest.ts";

export type PosWriteInput = {
  token: string;
  tenantId: string;
  body: Record<string, unknown>;
  idempotencyKey: string;
};

function withTenant(body: Record<string, unknown>, tenantId: string, key: string) {
  return { ...body, tenant_id: tenantId, idempotency_key: key };
}

export async function openShift(env: AppEnv, input: PosWriteInput) {
  return restRpc<Record<string, unknown>>(env, input.token, "pos_open_shift", withTenant(input.body, input.tenantId, input.idempotencyKey));
}

export async function closeShift(env: AppEnv, input: PosWriteInput) {
  return restRpc<Record<string, unknown>>(env, input.token, "pos_close_shift", withTenant(input.body, input.tenantId, input.idempotencyKey));
}

export async function postSale(env: AppEnv, input: PosWriteInput) {
  return restRpc<Record<string, unknown>>(env, input.token, "pos_post_sale", withTenant(input.body, input.tenantId, input.idempotencyKey));
}

export async function createReturn(env: AppEnv, input: PosWriteInput) {
  return restRpc<Record<string, unknown>>(env, input.token, "pos_create_return", withTenant(input.body, input.tenantId, input.idempotencyKey));
}

export async function syncPush(env: AppEnv, input: PosWriteInput) {
  return restRpc<Record<string, unknown>>(env, input.token, "pos_sync_push", withTenant(input.body, input.tenantId, input.idempotencyKey));
}

export async function zReport(env: AppEnv, token: string, tenantId: string, shiftId: string) {
  return restRpc<Record<string, unknown>>(env, token, "pos_z_report", { tenant_id: tenantId, shift_id: shiftId });
}

export async function listShifts(env: AppEnv, token: string, tenantId: string, limit: number) {
  const res = await restSelect<Record<string, unknown>>(env, token, "pos_shifts", {
    select: "id,branch_id,terminal_id,opened_at,closed_at,opening_cash,closing_cash,expected_cash,cash_difference,status,note",
    tenant_id: `eq.${tenantId}`,
    order: "opened_at.desc",
    limit: String(Math.min(Math.max(limit, 1), 100)),
  });
  return res.rows;
}

export async function listInvoices(env: AppEnv, token: string, tenantId: string, shiftId: string | null, limit: number) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: "id,invoice_no,local_invoice_no,total,paid_total,balance_due,currency_code,status,posted_at,shift_id",
    tenant_id: `eq.${tenantId}`,
    order: "posted_at.desc",
    limit: String(Math.min(Math.max(limit, 1), 100)),
  };
  if (shiftId) params.shift_id = `eq.${shiftId}`;
  return (await restSelect<Record<string, unknown>>(env, token, "sales_invoices", params)).rows;
}

export async function listReturns(env: AppEnv, token: string, tenantId: string, shiftId: string | null, limit: number) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: "id,original_invoice_id,total,reason,currency_code,status,posted_at,shift_id",
    tenant_id: `eq.${tenantId}`,
    order: "posted_at.desc",
    limit: String(Math.min(Math.max(limit, 1), 100)),
  };
  if (shiftId) params.shift_id = `eq.${shiftId}`;
  return (await restSelect<Record<string, unknown>>(env, token, "sales_returns", params)).rows;
}

export async function writeAudit(env: AppEnv, token: string, tenantId: string, action: string, entityType: string, entityId: unknown, after: unknown) {
  try {
    await restInsert(env, token, "audit_logs", {
      tenant_id: tenantId,
      actor_user_id: null,
      action,
      entity_type: entityType,
      entity_id: typeof entityId === "string" ? entityId : null,
      before_json: null,
      after_json: after,
    });
  } catch {
    // Audit is best-effort at API level; the database layer is the source of truth.
  }
}

export async function enqueueNotificationEvent(
  env: AppEnv,
  token: string,
  tenantId: string,
  input: { eventType: string; source: string; sourceId: string; payload: Record<string, unknown> },
) {
  try {
    await restRpc(env, token, "notifications_enqueue_system_event", {
      tenant_id: tenantId,
      event_type: input.eventType,
      source: input.source,
      source_id: input.sourceId,
      payload_json: input.payload,
    });
  } catch {
    // Best-effort: notifications must not block POS.
  }
}
