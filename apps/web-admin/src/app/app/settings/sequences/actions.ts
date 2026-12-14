"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type SequenceActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createSequenceAction(_prev: SequenceActionState, formData: FormData): Promise<SequenceActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const branchId = text(formData.get("branch_id")) || null;
  const docType = text(formData.get("doc_type"));
  const prefix = text(formData.get("prefix"));
  const padding = Number(text(formData.get("padding")) || "6");
  const nextNumber = Number(text(formData.get("next_number")) || "1");
  const resetPolicy = text(formData.get("reset_policy")) || "never";

  if (!docType) return { error: "نوع المستند مطلوب." };
  if (!Number.isInteger(padding) || padding < 1 || padding > 12) return { error: "طول الترقيم غير صالح." };
  if (!Number.isInteger(nextNumber) || nextNumber < 1) return { error: "الرقم التالي غير صالح." };
  if (!["never", "yearly", "monthly"].includes(resetPolicy)) return { error: "سياسة إعادة الترقيم غير صالحة." };

  const supabase = createClient();
  const { data, error } = await supabase.from("sequences").insert({
    tenant_id: ctx.profile.tenant_id,
    branch_id: branchId,
    doc_type: docType,
    prefix: prefix || null,
    padding,
    next_number: nextNumber,
    reset_policy: resetPolicy
  }).select("id, branch_id, doc_type, prefix, padding, next_number, reset_policy").single();

  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "sequence.create",
    entityType: "sequence",
    entityId: data.id,
    after: data
  });

  revalidatePath("/app/settings/sequences");
  return { success: "تم حفظ سلسلة الترقيم." };
}
