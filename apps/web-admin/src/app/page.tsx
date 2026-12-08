import { redirect } from "next/navigation";
import { hasPublicSupabaseEnv } from "@/lib/env";
import { getSessionContext } from "@/lib/auth";

const checklist = [
  "P1-A: هيكل المشروع والتحقق من البناء (تم)",
  "P1-B: Auth + Tenant bootstrap + /me (تم مبدئيًا)",
  "P1-C: إعدادات النواة (عملات/صرف/ضرائب/دفع) (التالي)",
  "P1-D: RBAC Guards + Audit UI (لاحقًا)",
  "P1-E: RLS policies (مسودة ثم تطبيق بعد موافقة) (لاحقًا)"
];

export default async function HomePage() {
  if (hasPublicSupabaseEnv()) {
    const ctx = await getSessionContext();
    if (ctx.authUser && ctx.profile) redirect("/app");
    if (ctx.authUser && !ctx.profile) redirect("/onboarding");
    redirect("/login");
  }

  return (
    <main style={{ maxWidth: 920, margin: "40px auto", padding: "0 20px" }}>
      <h1 style={{ marginBottom: 8 }}>تَدبير (tadber)</h1>
      <p style={{ marginTop: 0, color: "#555" }}>
        P1 Core Foundation — لوحة إدارة مبدئية (Supabase Auth + bootstrap) جاهزة للنشر على Vercel.
      </p>
      <section style={{ background: "white", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20 }}>
        <h2 style={{ marginTop: 0 }}>الحالة</h2>
        <ul>
          {checklist.map((item) => (
            <li key={item} style={{ marginBottom: 8 }}>{item}</li>
          ))}
        </ul>
        <p style={{ marginBottom: 0, color: "#7a2e00" }}>
          أضف متغيرات Supabase في Vercel/بيئة محلية لتفعيل الدخول والتهيئة.
        </p>
      </section>
    </main>
  );
}
