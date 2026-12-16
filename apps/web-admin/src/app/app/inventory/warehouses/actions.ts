"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type WarehouseActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createWarehouseAction(_prev: WarehouseActionState, formData: FormData): Promise<WarehouseActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const code = text(formData.get("code"));
  const isDefault = formData.get("is_default") === "on";
  const allowNegative = formData.get("allow_negative_stock") === "on";
  if (!nameAr) return { error: "اسم المستودع (عربي) مطلوب." };

  const supabase = createClient();
  if (isDefault) {
    await supabase.from("warehouses").update({ is_default: false }).eq("tenant_id", ctx.profile.tenant_id).eq("is_default", true);
  }

  const { data, error } = await supabase.from("warehouses").insert({
    tenant_id: ctx.profile.tenant_id,
    branch_id: ctx.profile.default_branch_id ?? null,
    name_ar: nameAr,
    name_en: nameEn || null,
    code: code || null,
    is_default: isDefault,
    allow_negative_stock: allowNegative,
    is_active: true,
  }).select("id, name_ar, name_en, code, is_default, allow_negative_stock, is_active, branch_id").single();

  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "warehouse.create", entityType: "warehouse", entityId: data.id, after: data });
  revalidatePath("/app/inventory/warehouses");
  return { success: "تم إنشاء المستودع." };
}
