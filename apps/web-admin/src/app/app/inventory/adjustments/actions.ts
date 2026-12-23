"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { enqueueSystemNotificationEvent } from "@/lib/notifications/system-events";

export type ActionState = { error?: string; success?: string; details?: string };
function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function n(v: FormDataEntryValue | null) { const s = t(v); return s ? Number(s) : NaN; }

export async function postAdjustmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "??? ????." };

  const warehouseId = t(formData.get("warehouse_id"));
  const variantId = t(formData.get("variant_id"));
  const direction = t(formData.get("direction"));
  const qtyAbs = n(formData.get("qty"));
  const reason = t(formData.get("reason"));
  const allowNegativeOverride = t(formData.get("allow_negative_override")) === "on";
  const unitCostRaw = t(formData.get("unit_cost"));
  const currencyCode = t(formData.get("currency_code")).toUpperCase() || null;
  const occurredAtRaw = t(formData.get("occurred_at"));
  const idempotencyKey = t(formData.get("idempotency_key"));

  if (!warehouseId || !variantId) return { error: "???????? ??????/??????? ???????." };
  if (!["increase", "decrease"].includes(direction)) return { error: "??? ??????? ??? ????." };
  if (!Number.isFinite(qtyAbs) || qtyAbs <= 0) return { error: "?????? ??? ?? ???? ???? ?? 0." };
  if (!reason) return { error: "??? ??????? ?????." };
  if (!idempotencyKey) return { error: "????? idempotency ????? (??? ????? ??????)." };

  const delta = direction === "decrease" ? -Math.abs(qtyAbs) : Math.abs(qtyAbs);
  const supabase = createClient();
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    warehouse_id: warehouseId,
    variant_id: variantId,
    qty_delta_in_base: delta,
    reason,
    allow_negative_override: allowNegativeOverride,
    unit_cost: unitCostRaw ? Number(unitCostRaw) : null,
    currency_code: currencyCode,
    occurred_at: occurredAtRaw ? new Date(occurredAtRaw).toISOString() : null,
    idempotency_key: idempotencyKey,
  };

  const { data, error } = await supabase.rpc("inventory_post_adjustment", { p: payload });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  if (result?.status === "duplicate") {
    return { success: "?? ????? ??????? ????? ?????? (idempotent).", details: `movement_id=${result?.movement_id ?? "-"}` };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.adjustment",
    entityType: "stock_movement",
    entityId: result?.movement_id ?? null,
    after: result,
  });

  if (result?.movement_id) {
    await enqueueSystemNotificationEvent({
      tenantId: ctx.profile.tenant_id,
      eventType: "inventory.adjusted",
      source: "inventory_adjustment",
      sourceId: String(result.movement_id),
      payload: {
        movement_id: result.movement_id,
        warehouse_id: warehouseId,
        variant_id: variantId,
        qty_delta: delta,
        reason,
        on_hand_qty: result?.on_hand_qty ?? null,
      },
    });
  }

  revalidatePath("/app/inventory/stock-items");
  revalidatePath("/app/inventory/movements");
  revalidatePath("/app/inventory/adjustments");
  return { success: "?? ????? ????? ??????? ?????.", details: `movement=${result?.movement_id ?? "-"} | on_hand=${result?.on_hand_qty ?? "-"}` };
}
