"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string; details?: string };
function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function n(v: FormDataEntryValue | null) { const s = t(v); return s ? Number(s) : NaN; }

type TransferLineInput = { variant_id: string; qty: number; note?: string | null };

function parseLines(formData: FormData): TransferLineInput[] {
  const raw = t(formData.get("lines_json"));
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((l: any) => ({
          variant_id: String(l?.variant_id ?? "").trim(),
          qty: Number(l?.qty),
          note: typeof l?.note === "string" && l.note.trim() ? l.note.trim() : null,
        }));
      }
    } catch {
      // fall back to single-line fields
    }
  }
  const variantId = t(formData.get("variant_id"));
  const qty = n(formData.get("qty"));
  const note = t(formData.get("line_note")) || null;
  return [{ variant_id: variantId, qty, note }];
}

function revalidate(transferId?: string) {
  revalidatePath("/app/inventory/transfers");
  if (transferId) revalidatePath(`/app/inventory/transfers/${transferId}`);
}

export async function createTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const fromWarehouseId = t(formData.get("from_warehouse_id"));
  const toWarehouseId = t(formData.get("to_warehouse_id"));
  const referenceNo = t(formData.get("reference_no")) || null;
  const notes = t(formData.get("notes")) || null;
  if (!fromWarehouseId || !toWarehouseId) return { error: "بيانات التحويل غير مكتملة." };
  if (fromWarehouseId === toWarehouseId) return { error: "لا يمكن التحويل إلى نفس المستودع." };

  const lines = parseLines(formData).filter((l) => l.variant_id || Number.isFinite(l.qty) || l.note);
  if (lines.length === 0) return { error: "أضف سطرًا واحدًا على الأقل." };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.variant_id) return { error: `سطر ${i + 1}: الصنف مطلوب.` };
    if (!Number.isFinite(line.qty) || line.qty <= 0) return { error: `سطر ${i + 1}: الكمية يجب أن تكون أكبر من 0.` };
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.variant_id)) return { error: "لا يمكن تكرار نفس الصنف في أكثر من سطر. عدّل الكمية أو احذف السطر المكرر." };
    seen.add(line.variant_id);
  }

  const supabase = createClient();
  // Atomic create via RPC: header + lines in one transaction.
  const { data, error } = await supabase.rpc("inventory_create_transfer", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      from_warehouse_id: fromWarehouseId,
      to_warehouse_id: toWarehouseId,
      reference_no: referenceNo,
      notes,
      status: "draft",
      lines: lines.map((line) => ({ variant_id: line.variant_id, qty: line.qty, qty_in_base: line.qty, note: line.note ?? null })),
    },
  });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  const transfer = result.transfer ?? result;

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.create",
    entityType: "stock_transfer",
    entityId: transfer?.id ?? null,
    after: result,
  });

  revalidate();
  return { success: "تم إنشاء تحويل المخزون (مسودة).", details: transfer?.id ? `transfer=${transfer.id}` : undefined };
}

export async function submitTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const transferId = t(formData.get("transfer_id"));
  if (!transferId) return { error: "معرف التحويل مفقود." };

  const supabase = createClient();
  const { data: before } = await supabase
    .from("stock_transfers")
    .select("id,status,reference_no,notes")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .maybeSingle();
  if (!before) return { error: "التحويل غير موجود." };
  if (before.status === "completed" || before.status === "cancelled") return { error: "لا يمكن تسليم تحويل مكتمل أو ملغي." };
  if (before.status === "in_transit") return { success: "التحويل مُسلّم بالفعل." };

  const { data, error } = await supabase
    .from("stock_transfers")
    .update({ status: "in_transit" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .select("id,status,reference_no,notes")
    .single();
  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.submit",
    entityType: "stock_transfer",
    entityId: transferId,
    before,
    after: data,
  });
  revalidate(transferId);
  return { success: "تم تسليم التحويل (قيد النقل)." };
}

export async function completeTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const transferId = t(formData.get("transfer_id"));
  const idempotencyKey = t(formData.get("idempotency_key"));
  if (!transferId) return { error: "معرف التحويل مفقود." };
  if (!idempotencyKey) return { error: "مفتاح idempotency مفقود." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("inventory_complete_transfer", {
    p: { tenant_id: ctx.profile.tenant_id, transfer_id: transferId, idempotency_key: idempotencyKey },
  });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  if (result?.status === "duplicate") return { success: "تم إكمال التحويل سابقًا (idempotent).", details: `transfer=${transferId}` };
  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.transfer.complete",
    entityType: "stock_transfer",
    entityId: transferId,
    after: result,
  });

  revalidate(transferId);
  revalidatePath("/app/inventory/stock-items");
  revalidatePath("/app/inventory/movements");
  return { success: "تم إكمال التحويل وتحديث المخزون.", details: `transfer=${transferId}` };
}

export async function cancelTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const transferId = t(formData.get("transfer_id"));
  const reason = t(formData.get("reason")) || null;
  if (!transferId) return { error: "معرف التحويل مفقود." };

  const supabase = createClient();
  const { data: before } = await supabase
    .from("stock_transfers")
    .select("id,status,notes")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .maybeSingle();
  if (!before) return { error: "التحويل غير موجود." };
  if (before.status === "completed") return { error: "لا يمكن إلغاء تحويل مكتمل." };
  if (before.status === "cancelled") return { success: "التحويل ملغي بالفعل." };

  const { data, error } = await supabase
    .from("stock_transfers")
    .update({ status: "cancelled", notes: reason ? [before.notes, `cancel: ${reason}`].filter(Boolean).join(" | ") : before.notes })
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", transferId)
    .select("id,status,notes")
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
  revalidate(transferId);
  return { success: "تم إلغاء التحويل." };
}
