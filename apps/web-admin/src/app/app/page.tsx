import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { hasPublicSupabaseEnv } from "@/lib/env";
import { signOutAction } from "@/app/login/actions";
import { canManageSettings } from "@/lib/guards";

export default async function AppPage() {
  if (!hasPublicSupabaseEnv()) redirect("/login");
  const ctx = await getSessionContext();
  if (!ctx.authUser) redirect("/login");
  if (!ctx.profile) redirect("/onboarding");

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0 }}>لوحة تدبير</h1>
          <p style={{ margin: "6px 0 0", color: "#666" }}>P1: المصادقة + إنشاء المستأجر + إعدادات أساسية (بعد تطبيق RLS على dev).</p>
        </div>
        <form action={signOutAction}>
          <button type="submit" style={btnStyle}>تسجيل الخروج</button>
        </form>
      </header>

      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>ملخص الجلسة</h2>
        <p><strong>المستخدم:</strong> {ctx.profile.full_name} ({ctx.authUser.email})</p>
        <p><strong>الشركة:</strong> {ctx.tenant?.name_ar ?? ctx.profile.tenant_id}</p>
        <p><strong>الأدوار:</strong> {ctx.memberships.map((m) => m.role_name).join("، ") || "لا يوجد"}</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/me" style={linkBtnStyle}>صفحة /me</Link>
          {canManageSettings(ctx) ? <Link href="/app/settings" style={linkBtnStyle}>إعدادات النظام</Link> : null}
          {canManageSettings(ctx) ? <Link href="/app/audit" style={secondaryLinkBtnStyle}>سجل التدقيق</Link> : null}
        </div>
      </section>
    </main>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20 };
const btnStyle: React.CSSProperties = { border: "1px solid #bbb", background: "#fff", borderRadius: 8, padding: "8px 12px", cursor: "pointer" };
const linkBtnStyle: React.CSSProperties = { display: "inline-block", textDecoration: "none", background: "#1f6f43", color: "#fff", padding: "8px 12px", borderRadius: 8 };
const secondaryLinkBtnStyle: React.CSSProperties = { display: "inline-block", textDecoration: "none", border: "1px solid #bbb", color: "#222", padding: "8px 12px", borderRadius: 8, background: "#fff" };
