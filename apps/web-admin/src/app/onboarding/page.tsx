import { redirect } from "next/navigation";
import { hasPublicSupabaseEnv } from "@/lib/env";
import { getSessionContext } from "@/lib/auth";
import { OnboardingForm } from "./onboarding-form";

export default async function OnboardingPage() {
  if (!hasPublicSupabaseEnv()) redirect("/login");
  const ctx = await getSessionContext();
  if (!ctx.authUser) redirect("/login");
  if (ctx.profile) redirect("/app");

  const defaultName =
    (ctx.authUser.email?.split("@")[0] ?? "مدير النظام").replace(/[._-]+/g, " ").trim() || "مدير النظام";

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <h1 style={{ marginBottom: 8 }}>تهيئة الشركة (P1 Bootstrap)</h1>
      <p style={{ marginTop: 0, color: "#555" }}>
        هذه الخطوة تنشئ Tenant + فرع رئيسي + مستخدم Admin + دور Owner في قاعدة بيانات Core.
      </p>
      <OnboardingForm defaultEmail={ctx.authUser.email} defaultName={defaultName} />
    </main>
  );
}
