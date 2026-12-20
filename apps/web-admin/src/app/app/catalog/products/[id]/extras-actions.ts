"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ExtraState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function refresh(productId: string) { revalidatePath(`/app/catalog/products/${productId}`); revalidatePath("/app/catalog/products"); }

export async function updateProductAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  if (!productId || !nameAr) return { error: "الاسم مطلوب." };
  const supabase = createClient();
  const { data: before } = await supabase.from("products").select("*").eq("tenant_id", ctx.profile.tenant_id).eq("id", productId).maybeSingle();
  const { data, error } = await supabase.from("products").update({
    name_ar: nameAr,
    name_en: nameEn || null,
    is_active: formData.get("is_active") === "on",
    updated_by: ctx.profile.id,
  }).eq("tenant_id", ctx.profile.tenant_id).eq("id", productId).select("id,name_ar,name_en,is_active").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product.update", entityType: "product", entityId: productId, before, after: data });
  refresh(productId);
  return { success: "تم حفظ المنتج." };
}

export async function deleteProductAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const productId = text(formData.get("product_id"));
  if (!productId) return;
  const supabase = createClient();
  const { data: before } = await supabase.from("products").select("*").eq("tenant_id", ctx.profile.tenant_id).eq("id", productId).maybeSingle();
  if (!before) return;
  const { error } = await supabase.from("products").delete().eq("tenant_id", ctx.profile.tenant_id).eq("id", productId);
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product.delete", entityType: "product", entityId: productId, before });
  refresh(productId);
}

export async function setVariantActiveAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const productId = text(formData.get("product_id"));
  const variantId = text(formData.get("variant_id"));
  const next = formData.get("next") === "true";
  if (!productId || !variantId) return;
  const supabase = createClient();
  const { data: before } = await supabase.from("product_variants").select("*").eq("tenant_id", ctx.profile.tenant_id).eq("id", variantId).maybeSingle();
  if (!before) return;
  const { error } = await supabase.from("product_variants").update({ is_active: next, updated_by: ctx.profile.id }).eq("tenant_id", ctx.profile.tenant_id).eq("id", variantId);
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: next ? "variant.activate" : "variant.deactivate", entityType: "product_variant", entityId: variantId, before, after: { is_active: next } });
  refresh(productId);
}

export async function addProductTaxAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const variantId = text(formData.get("variant_id"));
  const taxId = text(formData.get("tax_id"));
  if (!productId || !variantId || !taxId) return { error: "البيانات ناقصة." };
  const supabase = createClient();
  const { error } = await supabase.from("product_taxes").upsert({
    tenant_id: ctx.profile.tenant_id, variant_id: variantId, tax_id: taxId,
  }, { onConflict: "tenant_id,variant_id,tax_id" });
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_tax.add", entityType: "product_tax", entityId: variantId, after: { variant_id: variantId, tax_id: taxId } });
  refresh(productId);
  return { success: "تم ربط الضريبة." };
}

export async function removeProductTaxAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const productId = text(formData.get("product_id"));
  const variantId = text(formData.get("variant_id"));
  const taxId = text(formData.get("tax_id"));
  if (!productId || !variantId || !taxId) return;
  const supabase = createClient();
  const { error } = await supabase.from("product_taxes").delete()
    .eq("tenant_id", ctx.profile.tenant_id).eq("variant_id", variantId).eq("tax_id", taxId);
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_tax.remove", entityType: "product_tax", entityId: variantId, before: { variant_id: variantId, tax_id: taxId } });
  refresh(productId);
}

export async function uploadProductImageAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const file = formData.get("file");
  if (!productId || !(file instanceof File) || file.size === 0) return { error: "اختر صورة صالحة." };
  if (!file.type.startsWith("image/")) return { error: "الملف يجب أن يكون صورة." };
  if (file.size > 5 * 1024 * 1024) return { error: "حجم الصورة يجب أن يكون أقل من 5MB." };
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const path = `${ctx.profile.tenant_id}/${productId}/${Date.now()}-${safeName}`;
  const supabase = createClient();
  const { error: uploadError } = await supabase.storage.from("product-images").upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (uploadError) return { error: uploadError.message };
  const publicUrl = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  const { data, error } = await supabase.from("product_images").insert({
    tenant_id: ctx.profile.tenant_id,
    product_id: productId,
    storage_path: path,
    public_url: publicUrl,
    alt_text: text(formData.get("alt_text")) || null,
    sort_order: Number(text(formData.get("sort_order")) || 0),
  }).select("id,public_url,storage_path").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_image.create", entityType: "product_image", entityId: data.id, after: data });
  refresh(productId);
  return { success: "تم رفع الصورة." };
}

export async function deleteProductImageAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const productId = text(formData.get("product_id"));
  const imageId = text(formData.get("image_id"));
  const storagePath = text(formData.get("storage_path"));
  if (!productId || !imageId) return;
  const supabase = createClient();
  const { data: before } = await supabase.from("product_images").select("*").eq("tenant_id", ctx.profile.tenant_id).eq("id", imageId).maybeSingle();
  if (!before) return;
  const { error } = await supabase.from("product_images").delete().eq("tenant_id", ctx.profile.tenant_id).eq("id", imageId);
  if (error) return;
  if (storagePath.startsWith(`${ctx.profile.tenant_id}/`)) await supabase.storage.from("product-images").remove([storagePath]);
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_image.delete", entityType: "product_image", entityId: imageId, before });
  refresh(productId);
}

export async function addBundleItemAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const bundleVariantId = text(formData.get("bundle_variant_id"));
  const componentVariantId = text(formData.get("component_variant_id"));
  const unitId = text(formData.get("unit_id"));
  const quantity = Number(text(formData.get("quantity")) || "0");
  const pricingMode = text(formData.get("pricing_mode")) || "sum_components";
  if (!productId || !bundleVariantId || !componentVariantId) return { error: "البيانات ناقصة." };
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: "الكمية غير صالحة." };
  if (bundleVariantId === componentVariantId) return { error: "لا يمكن إضافة المتغير إلى نفسه." };
  const supabase = createClient();
  const { data: bundle, error: bundleError } = await supabase.from("product_bundles").upsert({
    tenant_id: ctx.profile.tenant_id, bundle_variant_id: bundleVariantId, pricing_mode: pricingMode,
  }, { onConflict: "tenant_id,bundle_variant_id" }).select("id").single();
  if (bundleError) return { error: bundleError.message };
  const { error } = await supabase.from("product_bundle_items").insert({
    tenant_id: ctx.profile.tenant_id,
    bundle_id: bundle.id,
    component_variant_id: componentVariantId,
    unit_id: unitId || null,
    quantity,
  });
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "bundle_item.create", entityType: "product_bundle", entityId: bundle.id, after: { component_variant_id: componentVariantId, quantity } });
  refresh(productId);
  return { success: "تمت إضافة مكوّن الحزمة." };
}

export async function deleteBundleItemAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const productId = text(formData.get("product_id"));
  const itemId = text(formData.get("item_id"));
  if (!productId || !itemId) return;
  const supabase = createClient();
  const { data: before } = await supabase.from("product_bundle_items").select("*").eq("tenant_id", ctx.profile.tenant_id).eq("id", itemId).maybeSingle();
  if (!before) return;
  const { error } = await supabase.from("product_bundle_items").delete().eq("tenant_id", ctx.profile.tenant_id).eq("id", itemId);
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "bundle_item.delete", entityType: "product_bundle_item", entityId: itemId, before });
  refresh(productId);
}
