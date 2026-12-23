"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canUsePos } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { enqueueSystemNotificationEvent } from "@/lib/notifications/system-events";

export type PosActionState = { error?: string; success?: string; details?: string; result?: unknown };
const initialPaths = () => { revalidatePath("/app/pos"); revalidatePath("/app/pos/sync"); };

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function parseJson(v: FormDataEntryValue | null): Record<string, any> | null {
  const raw = text(v);
  if (!raw) return null;
  try { const out = JSON.parse(raw); return out && typeof out === "object" && !Array.isArray(out) ? out : null; }
  catch { return null; }
}

function key(formData: FormData, fallbackPrefix: string) {
  return text(formData.get("idempotency_key")) || `${fallbackPrefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export async function openShiftAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const idempotencyKey = key(formData, "shift_open");
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_open_shift", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      branch_id: text(formData.get("branch_id")),
      terminal_id: text(formData.get("terminal_id")),
      opening_cash: Number(text(formData.get("opening_cash")) || "0"),
      note: text(formData.get("note")) || null,
      idempotency_key: idempotencyKey,
    },
  });
  if (error) return { error: error.message };
  const result = data as any;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "pos.shift.open", entityType: "pos_shift", entityId: result?.shift_id, after: result });
  initialPaths();
  return { success: result?.status === "duplicate" ? "??????? ?????? ?????? (idempotent)." : "?? ??? ???????.", details: result?.shift_id, result };
}

export async function closeShiftAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const idempotencyKey = key(formData, "shift_close");
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_close_shift", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      shift_id: text(formData.get("shift_id")),
      closing_cash: Number(text(formData.get("closing_cash")) || "0"),
      note: text(formData.get("note")) || null,
      idempotency_key: idempotencyKey,
    },
  });
  if (error) return { error: error.message };
  const result = data as any;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "pos.shift.close", entityType: "pos_shift", entityId: result?.shift_id, after: result });
  initialPaths();
  return { success: "?? ????? ???????.", details: result?.shift_id, result };
}

export async function postSaleAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const payload = parseJson(formData.get("sale_json"));
  if (!payload) return { error: "?????? ????? ??? ?????." };
  const idempotencyKey = key(formData, "sale");
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_post_sale", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      branch_id: payload.branch_id,
      warehouse_id: payload.warehouse_id,
      shift_id: payload.shift_id || null,
      customer_id: payload.customer_id || null,
      local_invoice_no: payload.local_invoice_no || null,
      currency_code: payload.currency_code || "USD",
      exchange_rate: payload.exchange_rate ?? 1,
      note: payload.note || null,
      allow_negative: Boolean(payload.allow_negative),
      lines: payload.lines,
      payments: payload.payments,
      idempotency_key: idempotencyKey,
    },
  });
  if (error) return { error: error.message };
  const result = data as any;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "pos.sale.post", entityType: "sales_invoice", entityId: result?.invoice_id, after: result });
  if (result?.status !== "duplicate" && result?.invoice_id) {
    await enqueueSystemNotificationEvent({
      tenantId: ctx.profile.tenant_id,
      eventType: "pos.sale.completed",
      source: "pos_sale",
      sourceId: String(result.invoice_id),
      payload: {
        invoice_id: result.invoice_id,
        invoice_no: result.invoice_no ?? null,
        total: result.total ?? null,
        currency_code: payload.currency_code || "USD",
        branch_id: payload.branch_id ?? null,
        warehouse_id: payload.warehouse_id ?? null,
        shift_id: payload.shift_id ?? null,
      },
    });
  }
  initialPaths();
  return { success: result?.status === "duplicate" ? "?? ????? ??????? ????? ?????? (idempotent)." : "?? ??? ????????.", details: result?.invoice_no, result };
}

export async function createReturnAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const payload = parseJson(formData.get("return_json"));
  if (!payload) return { error: "?????? ??????? ??? ?????." };
  const idempotencyKey = key(formData, "return");
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_create_return", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      original_invoice_id: payload.original_invoice_id,
      shift_id: payload.shift_id || null,
      reason: payload.reason || null,
      refund_method: payload.refund_method || null,
      currency_code: payload.currency_code || "USD",
      lines: payload.lines,
      idempotency_key: idempotencyKey,
    },
  });
  if (error) return { error: error.message };
  const result = data as any;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "pos.return.post", entityType: "sales_return", entityId: result?.return_id, after: result });
  if (result?.status !== "duplicate" && result?.return_id) {
    await enqueueSystemNotificationEvent({
      tenantId: ctx.profile.tenant_id,
      eventType: "pos.return.completed",
      source: "pos_return",
      sourceId: String(result.return_id),
      payload: {
        return_id: result.return_id,
        original_invoice_id: payload.original_invoice_id ?? null,
        total: result.total ?? null,
        currency_code: payload.currency_code || "USD",
        reason: payload.reason ?? null,
      },
    });
  }
  initialPaths();
  return { success: result?.status === "duplicate" ? "?? ????? ??????? ???? ?????? (idempotent)." : "?? ??? ???????.", details: result?.return_id, result };
}

export async function zReportAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_z_report", {
    p: { tenant_id: ctx.profile.tenant_id, shift_id: text(formData.get("shift_id")) },
  });
  if (error) return { error: error.message };
  return { success: "?? ????? ????? Z.", result: data };
}

export async function syncPushAction(_prev: PosActionState, formData: FormData): Promise<PosActionState> {
  const ctx = await requireAuthedContext();
  if (!canUsePos(ctx)) return { error: "??? ???? ???????? ???? ?????." };
  const events = parseJson(formData.get("events_json"))?.events;
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_sync_push", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      events: Array.isArray(events) ? events : [],
      idempotency_key: key(formData, "sync"),
    },
  });
  if (error) return { error: error.message };
  initialPaths();
  return { success: "??? ?????? ????????.", result: data };
}
