"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type TaxActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createTaxAction(_prev: TaxActionState, formData: FormData): Promise<TaxActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const name = text(formData.get("name"));
  const rateType = text(formData.get("rate_type"));
  const rateValue = Number(text(formData.get("rate_value")));
  const appliesTo = text(formData.get("applies_to")) || "invoice";
  const isInclusive = formData.get("is_inclusive") === "on";
  const isActive = formData.get("is_active") === "on";

  if (!name) return { error: "اسم الضريبة مطلوب." };
  if (!["percent", "fixed"].includes(rateType)) return { error: "نوع الضريبة غير صالح." };
  if (!Number.isFinite(rateValue) || rateValue < 0) return { error: "قيمة الضريبة غير صالحة." };
  if (rateType === "percent" && rateValue > 100) return { error: "نسبة الضريبة لا يمكن أن تتجاوز 100%." };

  const supabase = createClient();
  const { data, error } = await supabase.from("taxes").insert({
    tenant_id: ctx.profile.tenant_id,
    name,
    rate_type: rateType,
    rate_value: rateValue,
    is_inclusive: isInclusive,
    is_active: isActive,
    applies_to: appliesTo
  }).select("id, name, rate_type, rate_value, is_inclusive, is_active, applies_to").single();

  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "tax.create",
    entityType: "tax",
    entityId: data.id,
    after: data
  });

  revalidatePath("/app/settings/taxes");
  return { success: "تم حفظ الضريبة." };
}
