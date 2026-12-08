import { redirect } from "next/navigation";
import { hasPublicSupabaseEnv } from "@/lib/env";
import { getSessionContext } from "@/lib/auth";
import { LoginForms } from "./login-form";

export default async function LoginPage() {
  if (!hasPublicSupabaseEnv()) {
    return (
      <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 20px" }}>
        <h1>إعداد البيئة مطلوب</h1>
        <p>أضف متغيرات Supabase في <code>.env.local</code> داخل <code>apps/web-admin</code> أولاً.</p>
        <pre style={{ background: "#fff", border: "1px solid #ddd", padding: 12, borderRadius: 8 }}>
{`NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...`}
        </pre>
      </main>
    );
  }

  const ctx = await getSessionContext();
  if (ctx.authUser && ctx.profile) redirect("/app");
  if (ctx.authUser && !ctx.profile) redirect("/onboarding");

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <h1 style={{ marginBottom: 8 }}>تَدبير (tadber)</h1>
      <p style={{ marginTop: 0, color: "#555" }}>تسجيل الدخول / إنشاء حساب المدير لبدء تهيئة الشركة.</p>
      <LoginForms />
      <p style={{ marginTop: 16, color: "#666", fontSize: 13 }}>
        ملاحظة Dev: هذا تدفق P1-B. بعد تفعيل RLS يجب مراجعة السياسات قبل الإنتاج.
      </p>
    </main>
  );
}
