"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type PriceListActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createPriceListAction(_prev: PriceListActionState, formData: FormData): Promise<PriceListActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const isDefault = formData.get("is_default") === "on";
  if (!nameAr) return { error: "اسم قائمة الأسعار (عربي) مطلوب." };

  const supabase = createClient();
  if (isDefault) {
    await supabase.from("price_lists").update({ is_default: false }).eq("tenant_id", ctx.profile.tenant_id).eq("is_default", true);
  }

  const { data, error } = await supabase.from("price_lists").insert({
    tenant_id: ctx.profile.tenant_id,
    name_ar: nameAr,
    name_en: nameEn || null,
    is_default: isDefault,
    is_active: true,
  }).select("id, name_ar, name_en, is_default, is_active").single();
  if (error) return { error: error.message };

  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "price_list.create", entityType: "price_list", entityId: data.id, after: data });
  revalidatePath("/app/catalog/price-lists");
  return { success: "تم إنشاء قائمة الأسعار." };
}
