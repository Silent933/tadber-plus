"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ScaleRuleState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createScaleRuleAction(_prev: ScaleRuleState, formData: FormData): Promise<ScaleRuleState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const nameAr = text(formData.get("name_ar"));
  const pattern = text(formData.get("regex_pattern"));
  const type = text(formData.get("barcode_type")) || "scale_weight";
  if (!nameAr || !pattern) return { error: "الاسم ونمط الباركود مطلوبان." };
  if (!["scale_weight", "scale_price"].includes(type)) return { error: "نوع الباركود غير صالح." };
  try { new RegExp(pattern); } catch { return { error: "نمط Regex غير صالح." }; }
  const supabase = createClient();
  const { data, error } = await supabase.from("scale_barcode_rules").insert({
    tenant_id: ctx.profile.tenant_id,
    name_ar: nameAr,
    name_en: text(formData.get("name_en")) || null,
    barcode_type: type,
    regex_pattern: pattern,
    weight_group: text(formData.get("weight_group")) ? Number(text(formData.get("weight_group"))) : null,
    price_group: text(formData.get("price_group")) ? Number(text(formData.get("price_group"))) : null,
    priority: Number(text(formData.get("priority")) || 0),
    is_active: formData.get("is_active") === "on",
  }).select("id,name_ar,barcode_type").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "scale_rule.create", entityType: "scale_barcode_rule", entityId: data.id, after: data });
  revalidatePath("/app/catalog/scale-barcode-rules");
  return { success: "تم حفظ القاعدة." };
}
