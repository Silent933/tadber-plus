"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string; details?: string };
function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function n(v: FormDataEntryValue | null) { const s = t(v); return s ? Number(s) : NaN; }

export async function postDamageExpiryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const warehouseId = t(formData.get('warehouse_id'));
  const variantId = t(formData.get('variant_id'));
  const movementType = t(formData.get('movement_type')) === 'expired' ? 'expired' : 'damage';
  const qty = n(formData.get('qty'));
  const reason = t(formData.get('reason'));
  const idempotencyKey = t(formData.get('idempotency_key'));
  if (!warehouseId || !variantId) return { error: 'المستودع والمنتج مطلوبان.' };
  if (!Number.isFinite(qty) || qty <= 0) return { error: 'الكمية يجب أن تكون أكبر من 0.' };
  if (!reason) return { error: 'السبب مطلوب.' };
  if (!idempotencyKey) return { error: 'مفتاح idempotency مفقود.' };

  const supabase = createClient();
  const { data, error } = await supabase.rpc('inventory_post_damage_expiry', {
    p: {
      tenant_id: ctx.profile.tenant_id,
      warehouse_id: warehouseId,
      variant_id: variantId,
      qty,
      reason,
      movement_type: movementType,
      idempotency_key: idempotencyKey,
    }
  });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  if (result?.status === 'duplicate') {
    return { success: 'تم تسجيل العملية مسبقًا (idempotent).', details: `movement=${result?.movement_id ?? ''}` };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: movementType === 'expired' ? 'inventory.expiry.post' : 'inventory.damage.post',
    entityType: 'stock_movement',
    entityId: result?.movement_id ?? null,
    after: { warehouse_id: warehouseId, variant_id: variantId, qty, reason, movement_type: movementType, result },
  });

  revalidatePath('/app/inventory/damage-expiry');
  revalidatePath('/app/inventory/stock-items');
  revalidatePath('/app/inventory/movements');
  return { success: movementType === 'expired' ? 'تم تسجيل انتهاء الصلاحية.' : 'تم تسجيل التلف.', details: `movement=${result?.movement_id ?? ''}` };
}
