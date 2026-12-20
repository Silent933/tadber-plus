"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type CategoryActionState = { error?: string; success?: string };

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createCategoryAction(_prev: CategoryActionState, formData: FormData): Promise<CategoryActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const parentId = text(formData.get("parent_id"));
  const sortOrderRaw = text(formData.get("sort_order"));
  const sortOrder = sortOrderRaw ? Number(sortOrderRaw) : 0;

  if (!nameAr) return { error: "اسم الفئة (عربي) مطلوب." };
  if (sortOrderRaw && (!Number.isInteger(sortOrder) || sortOrder < 0)) return { error: "ترتيب العرض يجب أن يكون رقمًا صحيحًا >= 0." };

  const supabase = createClient();
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    name_ar: nameAr,
    name_en: nameEn || null,
    parent_id: parentId || null,
    sort_order: sortOrder,
    is_active: true,
  };

  const { data, error } = await supabase.from("categories").insert(payload).select("id, name_ar, name_en, parent_id, sort_order, is_active").single();
  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "category.create",
    entityType: "category",
    entityId: data.id,
    after: data,
  });

  revalidatePath("/app/catalog/categories");
  return { success: "تم إنشاء الفئة." };
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) throw new Error("غير مصرح.");

  const id = text(formData.get("id"));
  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const parentId = text(formData.get("parent_id"));
  const sortOrderRaw = text(formData.get("sort_order"));
  const sortOrder = sortOrderRaw ? Number(sortOrderRaw) : 0;
  if (!id) throw new Error("معرف الفئة مفقود.");
  if (!nameAr) throw new Error("اسم الفئة (عربي) مطلوب.");
  if (sortOrderRaw && (!Number.isInteger(sortOrder) || sortOrder < 0)) throw new Error("ترتيب العرض غير صالح.");
  if (parentId && parentId === id) throw new Error("لا يمكن جعل الفئة أبًا لنفسها.");

  const supabase = createClient();
  const { data: before } = await supabase.from("categories").select("id,name_ar,name_en,parent_id,sort_order,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("id", id).maybeSingle();
  const { data, error } = await supabase
    .from("categories")
    .update({ name_ar: nameAr, name_en: nameEn || null, parent_id: parentId || null, sort_order: sortOrder, updated_at: new Date().toISOString() })
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", id)
    .select("id,name_ar,name_en,parent_id,sort_order,is_active")
    .single();
  if (error) throw new Error(error.message);

  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "category.update", entityType: "category", entityId: id, before, after: data });
  revalidatePath("/app/catalog/categories");
}

export async function toggleCategoryActiveAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) throw new Error("غير مصرح.");
  const id = text(formData.get("id"));
  const next = text(formData.get("next")) === "true";
  if (!id) throw new Error("معرف الفئة مفقود.");
  const supabase = createClient();
  const { data: before } = await supabase.from("categories").select("id,name_ar,is_active").eq("tenant_id", ctx.profile.tenant_id).eq("id", id).maybeSingle();
  const { data, error } = await supabase.from("categories").update({ is_active: next, updated_at: new Date().toISOString() }).eq("tenant_id", ctx.profile.tenant_id).eq("id", id).select("id,name_ar,is_active").single();
  if (error) throw new Error(error.message);
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: next ? "category.activate" : "category.deactivate", entityType: "category", entityId: id, before, after: data });
  revalidatePath("/app/catalog/categories");
}
