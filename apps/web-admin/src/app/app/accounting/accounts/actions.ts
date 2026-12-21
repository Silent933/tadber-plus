"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageAccounting } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type AccountActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function bool(v: FormDataEntryValue | null) { return v === "on" || v === "true" || v === "1"; }

export async function createAccountAction(_prev: AccountActionState, formData: FormData): Promise<AccountActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };

  const code = text(formData.get("code"));
  const nameAr = text(formData.get("name_ar"));
  const nameEn = text(formData.get("name_en"));
  const type = text(formData.get("type")) || "asset";
  const normalBalance = text(formData.get("normal_balance")) || "debit";
  const notes = text(formData.get("notes"));

  if (!code) return { error: "رمز الحساب مطلوب." };
  if (!nameAr) return { error: "اسم الحساب (عربي) مطلوب." };
  if (!["asset","liability","equity","revenue","expense"].includes(type)) return { error: "نوع الحساب غير صالح." };
  if (!["debit","credit"].includes(normalBalance)) return { error: "طبيعة الحساب غير صالحة." };

  const supabase = createClient();
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    code,
    name_ar: nameAr,
    name_en: nameEn || null,
    type,
    normal_balance: normalBalance,
    notes: notes || null,
    is_active: true,
    is_system: false,
  };
  const { data, error } = await supabase.from("accounts").insert(payload).select("id,code,name_ar,name_en,type,normal_balance,is_active").single();
  if (error) return { error: error.message };

  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "account.create", entityType: "account", entityId: data.id, after: data });
  revalidatePath("/app/accounting/accounts");
  return { success: "تم إنشاء الحساب." };
}
