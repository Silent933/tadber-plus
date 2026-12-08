"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ActionState = { error?: string; success?: string };

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function signInAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const email = text(formData.get("email")).toLowerCase();
  const password = text(formData.get("password"));

  if (!email || !password) return { error: "أدخل البريد الإلكتروني وكلمة المرور." };

  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "تعذر قراءة جلسة المستخدم بعد تسجيل الدخول." };

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  revalidatePath("/", "layout");
  redirect(profile ? "/app" : "/onboarding");
}

export async function signUpAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const fullName = text(formData.get("fullName"));
  const email = text(formData.get("email")).toLowerCase();
  const password = text(formData.get("password"));

  if (!fullName || !email || !password) return { error: "أكمل الاسم والبريد وكلمة المرور." };
  if (password.length < 8) return { error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل." };

  const supabase = createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName } }
  });

  if (error) return { error: error.message };

  // If email confirmation is disabled, session may exist immediately.
  if (data.session && data.user) {
    const { data: profile } = await supabase
      .from("users")
      .select("id")
      .eq("auth_user_id", data.user.id)
      .maybeSingle();
    revalidatePath("/", "layout");
    redirect(profile ? "/app" : "/onboarding");
  }

  return { success: "تم إنشاء الحساب. إذا كان تأكيد البريد مفعّلًا في Supabase، أكّد بريدك ثم سجّل الدخول." };
}

export async function signOutAction() {
  const supabase = createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
