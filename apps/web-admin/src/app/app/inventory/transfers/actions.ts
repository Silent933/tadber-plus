"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string; details?: string };
function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function n(v: FormDataEntryValue | null) { const s = t(v); return s ? Number(s) : NaN; }

export async function createTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const fromWarehouseId = t(formData.get("from_warehouse_id"));
  const toWarehouseId = t(formData.get("to_warehouse_id"));
  const variantId = t(formData.get("variant_id"));
  const qty = n(formData.get("qty"));
  const referenceNo = t(formData.get("reference_no")) || null;
  const notes = t(formData.get("notes")) || null;
  if (!fromWarehouseId || !toWarehouseId || !variantId) return { error: "المستودعات والمنتج مطلوبة." };
  if (fromWarehouseId === toWarehouseId) return { error: "لا يمكن التحويل إلى نفس المستودع." };
  if (!Number.isFinite(qty) || qty <= 0) return { error: "الكمية يجب أن تكون أكبر من 0." };

  const supabase = createClient();
  // Create header then line (simple MVP; non-atomic but low-risk for draft usage)
  const { data: transfer, error: tErr } = await supabase
    .from("stock_transfers")
    .insert({ tenant_id: ctx.profile.tenant_id, from_warehouse_id: fromWarehouseId, to_warehouse_id: toWarehouseId, reference_no: referenceNo, notes, status: "draft" })
    .select("id,from_warehouse_id,to_warehouse_id,status,reference_no")
    .single();
  if (tErr) return { error: tErr.message };

  const { error: lErr } = await supabase
    .from("stock_transfer_lines")
    .insert({ tenant_id: ctx.profile.tenant_id, transfer_id: transfer.id, variant_id: variantId, qty, qty_in_base: qty });
  if (lErr) return { error: `تم إنشاء التحويل لكن تعذر إنشاء السطر: ${lErr.message}` };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.create",
    entityType: "stock_transfer",
    entityId: transfer.id,
    after: { ...transfer, lines: [{ variant_id: variantId, qty }] },
  });

  revalidatePath("/app/inventory/transfers");
  return { success: "تم إنشاء مسودة التحويل (مسودة).", details: `transfer=${transfer.id}` };
}

export async function completeTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const transferId = t(formData.get("transfer_id"));
  const idempotencyKey = t(formData.get("idempotency_key"));
  const note = t(formData.get("notes")) || null;
  if (!transferId) return { error: "معرّف التحويل مفقود." };
  if (!idempotencyKey) return { error: "مفتاح idempotency مفقود." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("inventory_complete_transfer", {
    p: { tenant_id: ctx.profile.tenant_id, transfer_id: transferId, notes: note, idempotency_key: idempotencyKey }
  });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  if (result?.status === 'duplicate') {
    return { success: "العملية تمت معالجتها مسبقًا (idempotent).", details: `transfer=${transferId}` };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.complete",
    entityType: "stock_transfer",
    entityId: transferId,
    after: result,
  });
  revalidatePath("/app/inventory/transfers");
  revalidatePath("/app/inventory/stock-items");
  revalidatePath("/app/inventory/movements");
  return { success: "تم إكمال التحويل بنجاح.", details: `transfer=${transferId}` };
}

export async function cancelTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const transferId = t(formData.get("transfer_id"));
  const reason = t(formData.get("reason")) || null;
  if (!transferId) return { error: "معرّف التحويل مفقود." };

  const supabase = createClient();
  const { data: before } = await supabase
    .from("stock_transfers")
    .select("id,status,reference_no,notes")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .maybeSingle();
  if (!before) return { error: "التحويل غير موجود." };
  if (before.status === "completed") return { error: "لا يمكن إلغاء تحويل مكتمل." };
  if (before.status === "cancelled") return { success: "التحويل ملغى بالفعل." };

  const { data, error } = await supabase
    .from("stock_transfers")
    .update({ status: "cancelled", notes: reason ? [before.notes, `cancel: ${reason}`].filter(Boolean).join(" | ") : before.notes })
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .select("id,status,reference_no,notes")
    .single();
  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.cancel",
    entityType: "stock_transfer",
    entityId: transferId,
    before,
    after: data,
  });
  revalidatePath("/app/inventory/transfers");
  return { success: "تم إلغاء التحويل." };
}
