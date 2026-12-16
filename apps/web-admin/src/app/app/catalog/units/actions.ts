"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type UnitActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createUnitAction(_prev: UnitActionState, formData: FormData): Promise<UnitActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const code = text(formData.get("code"));
  if (!nameAr) return { error: "اسم الوحدة (عربي) مطلوب." };

  const supabase = createClient();
  const { data, error } = await supabase.from("units").insert({
    tenant_id: ctx.profile.tenant_id,
    name_ar: nameAr,
    name_en: nameEn || null,
    code: code || null,
    is_active: true,
  }).select("id, name_ar, name_en, code, is_active").single();

  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "unit.create", entityType: "unit", entityId: data.id, after: data });
  revalidatePath("/app/catalog/units");
  return { success: "تم إنشاء الوحدة." };
}
