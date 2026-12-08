"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type BootstrapState = { error?: string };

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function bootstrapTenantAction(
  _prevState: BootstrapState,
  formData: FormData
): Promise<BootstrapState> {
  const companyNameAr = text(formData.get("companyNameAr"));
  const companyNameEn = text(formData.get("companyNameEn"));
  const branchName = text(formData.get("branchName")) || "الفرع الرئيسي";
  const currency = (text(formData.get("currency")) || "SYP").toUpperCase();
  const fullName = text(formData.get("fullName"));

  if (!companyNameAr) return { error: "اسم الشركة (عربي) مطلوب." };
  if (!fullName) return { error: "اسم المدير مطلوب." };
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "رمز العملة يجب أن يكون 3 أحرف (مثال: SYP)." };

  const supabase = createClient();
  const {
    data: { user },
    error: userError
  } = await supabase.auth.getUser();

  if (userError || !user) return { error: "الجلسة غير صالحة. سجّل الدخول مرة أخرى." };

  const { data: existingProfile } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (existingProfile) {
    redirect("/app");
  }

  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .insert({
      name_ar: companyNameAr,
      name_en: companyNameEn || null,
      status: "active",
      default_currency_code: currency,
      timezone: "Asia/Damascus"
    })
    .select("id")
    .single();

  if (tenantError || !tenant) {
    return { error: `فشل إنشاء الشركة: ${tenantError?.message ?? "خطأ غير معروف"}` };
  }

  const { data: branch, error: branchError } = await supabase
    .from("branches")
    .insert({
      tenant_id: tenant.id,
      name: branchName,
      code: "MAIN",
      is_active: true
    })
    .select("id")
    .single();

  if (branchError || !branch) {
    return { error: `فشل إنشاء الفرع: ${branchError?.message ?? "خطأ غير معروف"}` };
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .insert({
      tenant_id: tenant.id,
      auth_user_id: user.id,
      full_name: fullName,
      email: user.email ?? null,
      phone: null,
      status: "active",
      default_branch_id: branch.id
    })
    .select("id")
    .single();

  if (profileError || !profile) {
    return { error: `فشل إنشاء ملف المستخدم: ${profileError?.message ?? "خطأ غير معروف"}` };
  }

  const { data: role, error: roleError } = await supabase
    .from("roles")
    .insert({
      tenant_id: tenant.id,
      name: "Owner",
      description: "Full access (P1 bootstrap role)",
      is_system: true
    })
    .select("id")
    .single();

  if (roleError || !role) {
    return { error: `فشل إنشاء دور Owner: ${roleError?.message ?? "خطأ غير معروف"}` };
  }

  const { error: userRoleError } = await supabase.from("user_roles").insert({
    user_id: profile.id,
    role_id: role.id,
    branch_id: null
  });

  if (userRoleError) {
    return { error: `فشل ربط الدور بالمستخدم: ${userRoleError.message}` };
  }

  // Seed minimal base currency setting for convenience (idempotent by unique constraint).
  await supabase.from("currencies").insert({
    tenant_id: tenant.id,
    code: currency,
    name: currency === "SYP" ? "Syrian Pound" : currency,
    symbol: currency === "SYP" ? "ل.س" : null,
    decimals: 2,
    is_active: true,
    is_base: true
  });

  revalidatePath("/", "layout");
  redirect("/app");
}
