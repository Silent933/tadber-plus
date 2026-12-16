"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string; details?: string };

function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function n(v: FormDataEntryValue | null) { const s = t(v); return s ? Number(s) : NaN; }

export async function postOpeningBalanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const warehouseId = t(formData.get("warehouse_id"));
  const variantId = t(formData.get("variant_id"));
  const qty = n(formData.get("qty"));
  const unitCostRaw = t(formData.get("unit_cost"));
  const currencyCode = t(formData.get("currency_code")).toUpperCase() || null;
  const note = t(formData.get("note")) || null;
  const occurredAtRaw = t(formData.get("occurred_at"));
  const idempotencyKey = t(formData.get("idempotency_key"));

  if (!warehouseId || !variantId) return { error: "اختر المستودع والصنف." };
  if (!Number.isFinite(qty) || qty <= 0) return { error: "الكمية يجب أن تكون أكبر من 0." };
  if (!idempotencyKey) return { error: "مفتاح idempotency مفقود (أعد تحميل الصفحة)." };

  const supabase = createClient();
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    warehouse_id: warehouseId,
    variant_id: variantId,
    qty,
    unit_cost: unitCostRaw ? Number(unitCostRaw) : null,
    currency_code: currencyCode,
    note,
    occurred_at: occurredAtRaw ? new Date(occurredAtRaw).toISOString() : null,
    idempotency_key: idempotencyKey,
  };

  const { data, error } = await supabase.rpc("inventory_post_opening_balance", { p: payload });
  if (error) return { error: error.message };

  const result = (data ?? {}) as any;
  if (result?.status === "duplicate") {
    return { success: "تم تسجيل الرصيد الافتتاحي سابقًا (idempotent).", details: `movement_id=${result?.movement_id ?? "-"}` };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.opening_balance",
    entityType: "stock_movement",
    entityId: result?.movement_id ?? null,
    after: result,
  });

  revalidatePath("/app/inventory/stock-items");
  revalidatePath("/app/inventory/movements");
  revalidatePath("/app/inventory/opening-balance");
  return { success: "تم تسجيل الرصيد الافتتاحي بنجاح.", details: `movement=${result?.movement_id ?? "-"} | on_hand=${result?.on_hand_qty ?? "-"}` };
}
