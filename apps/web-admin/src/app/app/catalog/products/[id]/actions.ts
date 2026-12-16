"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function num(v: FormDataEntryValue | null) { const s = text(v); return s ? Number(s) : NaN; }

export async function addBarcodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const variantId = text(formData.get("variant_id"));
  const barcode = text(formData.get("barcode"));
  const unitId = text(formData.get("unit_id"));
  const barcodeType = text(formData.get("barcode_type")) || "standard";
  const isPrimary = formData.get("is_primary") === "on";
  if (!productId || !variantId) return { error: "معرّف المنتج/المتغير مفقود." };
  if (!barcode) return { error: "الباركود مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.from("product_barcodes").insert({
    tenant_id: ctx.profile.tenant_id,
    variant_id: variantId,
    barcode,
    unit_id: unitId || null,
    barcode_type: barcodeType,
    is_primary: isPrimary,
  }).select("id,variant_id,barcode,barcode_type,unit_id,is_primary").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_barcode.create", entityType: "product_barcode", entityId: data.id, after: data });
  revalidatePath(`/app/catalog/products/${productId}`);
  return { success: "تمت إضافة الباركود." };
}

export async function deleteBarcodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const barcodeId = text(formData.get("barcode_id"));
  if (!productId || !barcodeId) return { error: "بيانات ناقصة." };
  const supabase = createClient();
  const { data, error } = await supabase.from("product_barcodes").delete().eq("id", barcodeId).eq("tenant_id", ctx.profile.tenant_id).select("id,variant_id,barcode").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_barcode.delete", entityType: "product_barcode", entityId: data.id, before: data });
  revalidatePath(`/app/catalog/products/${productId}`);
  return { success: "تم حذف الباركود." };
}

export async function upsertProductPriceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const variantId = text(formData.get("variant_id"));
  const unitId = text(formData.get("unit_id"));
  const priceListId = text(formData.get("price_list_id"));
  const basePrice = num(formData.get("base_price"));
  const minPriceRaw = text(formData.get("min_price"));
  const costPriceRaw = text(formData.get("cost_price"));
  const currency = (text(formData.get("base_currency_code")) || "SYP").toUpperCase();
  if (!productId || !variantId || !unitId) return { error: "البيانات المطلوبة ناقصة." };
  if (!Number.isFinite(basePrice) || basePrice < 0) return { error: "السعر غير صالح." };
  const payload: any = {
    tenant_id: ctx.profile.tenant_id,
    variant_id: variantId,
    unit_id: unitId,
    price_list_id: priceListId || null,
    base_price: basePrice,
    base_currency_code: currency,
    min_price: minPriceRaw ? Number(minPriceRaw) : null,
    cost_price: costPriceRaw ? Number(costPriceRaw) : null,
    is_active: true,
  };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("product_prices")
    .upsert(payload, { onConflict: "tenant_id,price_list_id,variant_id,unit_id" })
    .select("id,variant_id,unit_id,price_list_id,base_price,base_currency_code,min_price,cost_price")
    .single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_price.upsert", entityType: "product_price", entityId: data.id, after: data });
  revalidatePath(`/app/catalog/products/${productId}`);
  return { success: "تم حفظ السعر." };
}

export async function upsertUnitConversionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const unitId = text(formData.get("unit_id"));
  const factor = num(formData.get("to_base_factor"));
  const isBase = formData.get("is_base") === "on";
  const isSell = formData.get("is_sell_unit") === "on";
  const isPurchase = formData.get("is_purchase_unit") === "on";
  if (!productId || !unitId) return { error: "بيانات ناقصة." };
  if (!Number.isFinite(factor) || factor <= 0) return { error: "معامل التحويل يجب أن يكون أكبر من 0." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("product_unit_conversions")
    .upsert({
      tenant_id: ctx.profile.tenant_id,
      product_id: productId,
      unit_id: unitId,
      to_base_factor: factor,
      is_base: isBase,
      is_sell_unit: isSell,
      is_purchase_unit: isPurchase,
    }, { onConflict: "tenant_id,product_id,unit_id" })
    .select("id,product_id,unit_id,to_base_factor,is_base,is_sell_unit,is_purchase_unit")
    .single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_unit_conversion.upsert", entityType: "product_unit_conversion", entityId: data.id, after: data });
  revalidatePath(`/app/catalog/products/${productId}`);
  return { success: "تم حفظ تحويل الوحدة." };
}

export async function createVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const productId = text(formData.get("product_id"));
  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const sku = text(formData.get("sku"));
  const barcodePrimary = text(formData.get("barcode_primary"));
  const costMethod = text(formData.get("cost_method"));
  if (!productId) return { error: "معرّف المنتج مفقود." };
  if (!nameAr && !sku) return { error: "أدخل اسم المتغير أو SKU على الأقل." };
  if (costMethod && !["average", "last"].includes(costMethod)) return { error: "طريقة التكلفة غير صالحة." };
  const supabase = createClient();
  const { data, error } = await supabase.from("product_variants").insert({
    tenant_id: ctx.profile.tenant_id,
    product_id: productId,
    name_ar: nameAr || null,
    name_en: nameEn || null,
    sku: sku || null,
    barcode_primary: barcodePrimary || null,
    cost_method: (costMethod as "average" | "last" | "") || null,
    attributes_json: {},
    is_active: true,
  }).select("id,product_id,name_ar,name_en,sku,barcode_primary,cost_method,is_active").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "product_variant.create", entityType: "product_variant", entityId: data.id, after: data });
  revalidatePath(`/app/catalog/products/${productId}`);
  return { success: "تم إنشاء المتغير." };
}
