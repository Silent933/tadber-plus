import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { hasPublicSupabaseEnv } from "@/lib/env";

export default async function MePage() {
  if (!hasPublicSupabaseEnv()) redirect("/login");
  const ctx = await getSessionContext();
  if (!ctx.authUser) redirect("/login");
  if (!ctx.profile) redirect("/onboarding");

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← العودة للوحة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>/me (سياق الجلسة)</h1>
      <p style={{ marginTop: 0, color: "#666" }}>يعرض بيانات المستخدم والـ tenant والأدوار من Core DB.</p>

      <div style={{ display: "grid", gap: 16 }}>
        <section style={cardStyle}>
          <h2 style={h2}>Auth User</h2>
          <pre style={pre}>{JSON.stringify(ctx.authUser, null, 2)}</pre>
        </section>
        <section style={cardStyle}>
          <h2 style={h2}>Profile (public.users)</h2>
          <pre style={pre}>{JSON.stringify(ctx.profile, null, 2)}</pre>
        </section>
        <section style={cardStyle}>
          <h2 style={h2}>Tenant</h2>
          <pre style={pre}>{JSON.stringify(ctx.tenant, null, 2)}</pre>
        </section>
        <section style={cardStyle}>
          <h2 style={h2}>Role Memberships</h2>
          <pre style={pre}>{JSON.stringify(ctx.memberships, null, 2)}</pre>
        </section>
      </div>
    </main>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 10, fontSize: 18 };
const pre: React.CSSProperties = { margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13, lineHeight: 1.5 };
