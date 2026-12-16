"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ProductActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function bool(v: FormDataEntryValue | null) { return v === "on" || v === "true" || v === "1"; }

export async function createProductAction(_prev: ProductActionState, formData: FormData): Promise<ProductActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const type = text(formData.get("type")) || "product";
  const categoryId = text(formData.get("category_id"));
  const baseUnitId = text(formData.get("base_unit_id"));
  const defaultCostMethod = text(formData.get("default_cost_method")) || "average";
  const hasVariants = bool(formData.get("has_variants"));
  const trackStock = bool(formData.get("track_stock"));
  const trackBatches = bool(formData.get("track_batches"));
  const isExpirable = bool(formData.get("is_expirable"));

  if (!nameAr) return { error: "اسم المنتج (عربي) مطلوب." };
  if (!["product", "service", "bundle"].includes(type)) return { error: "نوع المنتج غير صالح." };
  if (!["average", "last"].includes(defaultCostMethod)) return { error: "طريقة التكلفة غير صالحة." };
  if (trackBatches && !trackStock) return { error: "لا يمكن تفعيل الدُفعات بدون تتبع المخزون." };

  const supabase = createClient();
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    category_id: categoryId || null,
    type,
    name_ar: nameAr,
    name_en: nameEn || null,
    description: null,
    has_variants: hasVariants,
    track_stock: trackStock,
    track_batches: trackBatches,
    is_expirable: isExpirable,
    base_unit_id: baseUnitId || null,
    default_cost_method: defaultCostMethod,
    allow_negative_stock: null,
    is_active: true,
  };

  const { data, error } = await supabase
    .from("products")
    .insert(payload)
    .select("id,name_ar,name_en,type,category_id,default_cost_method,track_stock,track_batches,is_expirable,is_active")
    .single();
  if (error) return { error: error.message };

  // Create a default variant for simple products so it can be priced/stocked later.
  if (!hasVariants) {
    const { error: vErr } = await supabase.from("product_variants").insert({
      tenant_id: ctx.profile.tenant_id,
      product_id: data.id,
      name_ar: data.name_ar,
      name_en: data.name_en,
      attributes_json: {},
      cost_method: data.default_cost_method ?? defaultCostMethod,
      is_active: true,
    });
    if (vErr) return { error: `تم إنشاء المنتج لكن فشل إنشاء المتغير الافتراضي: ${vErr.message}` };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "product.create",
    entityType: "product",
    entityId: data.id,
    after: data,
  });

  revalidatePath("/app/catalog/products");
  return { success: "تم إنشاء المنتج." };
}
