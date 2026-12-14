"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type PaymentMethodActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createPaymentMethodAction(_prev: PaymentMethodActionState, formData: FormData): Promise<PaymentMethodActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const name = text(formData.get("name"));
  const type = text(formData.get("type"));
  const isActive = formData.get("is_active") === "on";

  if (!name) return { error: "اسم طريقة الدفع مطلوب." };
  if (!type) return { error: "نوع طريقة الدفع مطلوب." };

  const supabase = createClient();
  const { data, error } = await supabase.from("payment_methods").insert({
    tenant_id: ctx.profile.tenant_id,
    name,
    type,
    config_json: {},
    is_active: isActive
  }).select("id, name, type, is_active, config_json").single();

  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "payment_method.create",
    entityType: "payment_method",
    entityId: data.id,
    after: data
  });

  revalidatePath("/app/settings/payment-methods");
  return { success: "تمت إضافة طريقة الدفع." };
}
