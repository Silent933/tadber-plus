import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { hasPublicSupabaseEnv } from "@/lib/env";
import { signOutAction } from "@/app/login/actions";
import { canManageSettings, canUsePos, canViewAudit, canViewCrm, canViewHr, canViewNotifications } from "@/lib/guards";

export default async function AppPage() {
  if (!hasPublicSupabaseEnv()) redirect("/login");
  const ctx = await getSessionContext();
  if (!ctx.authUser) redirect("/login");
  if (!ctx.profile) redirect("/onboarding");

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0 }}>لوحة تدبير</h1>
          <p style={{ margin: "6px 0 0", color: "#666" }}>ملخص الجلسة والوصول السريع للوحدات الجاهزة (P1/P2/P3 POS).</p>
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
          {canUsePos(ctx) ? <Link href="/app/pos" style={linkBtnStyle}>نقطة البيع</Link> : null}
          {canViewCrm(ctx) ? <Link href="/app/crm" style={linkBtnStyle}>إدارة العملاء</Link> : null}
          {canViewHr(ctx) ? <Link href="/app/hr" style={linkBtnStyle}>الموارد البشرية</Link> : null}
          {canViewNotifications(ctx) ? <Link href="/app/notifications" style={linkBtnStyle}>التنبيهات والتكاملات</Link> : null}
          {canManageSettings(ctx) ? <Link href="/app/settings" style={linkBtnStyle}>إعدادات النظام</Link> : null}
          {canViewAudit(ctx) ? <Link href="/app/audit" style={secondaryLinkBtnStyle}>سجل التدقيق</Link> : null}
        </div>
      </section>

      {canManageSettings(ctx) ? (
        <section style={{ ...cardStyle, marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>الكتالوج والمخزون</h2>
          <p style={{ marginTop: 0, color: "#666" }}>الوصول السريع لشاشات P2. (تتطلب تطبيق مسودات SQL على البيئة المستهدفة).</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/app/catalog/products" style={secondaryLinkBtnStyle}>المنتجات</Link>
            <Link href="/app/catalog/categories" style={secondaryLinkBtnStyle}>التصنيفات</Link>
            <Link href="/app/catalog/units" style={secondaryLinkBtnStyle}>الوحدات</Link>
            <Link href="/app/catalog/price-lists" style={secondaryLinkBtnStyle}>قوائم الأسعار</Link>
            <Link href="/app/catalog/import" style={secondaryLinkBtnStyle}>استيراد CSV</Link>
            <Link href="/app/catalog/scale-barcode-rules" style={secondaryLinkBtnStyle}>باركود الميزان</Link>
            <Link href="/app/inventory/warehouses" style={secondaryLinkBtnStyle}>المستودعات</Link>
            <Link href="/app/inventory/stock-items" style={secondaryLinkBtnStyle}>أرصدة الأصناف</Link>
            <Link href="/app/inventory/movements" style={secondaryLinkBtnStyle}>حركات المخزون</Link>
            <Link href="/app/inventory/opening-balance" style={secondaryLinkBtnStyle}>الرصيد الافتتاحي</Link>
            <Link href="/app/inventory/opening-stock-import" style={secondaryLinkBtnStyle}>استيراد افتتاحي CSV</Link>
            <Link href="/app/inventory/adjustments" style={secondaryLinkBtnStyle}>تسوية مخزون</Link>
            <Link href="/app/inventory/transfers" style={secondaryLinkBtnStyle}>التحويلات</Link>
            <Link href="/app/inventory/counts" style={secondaryLinkBtnStyle}>الجرد</Link>
            <Link href="/app/inventory/batches" style={secondaryLinkBtnStyle}>الدفعات/الصلاحية</Link>
            <Link href="/app/inventory/alerts" style={secondaryLinkBtnStyle}>تنبيهات المخزون</Link>
          </div>
        </section>
      ) : null}
    </main>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20 };
const btnStyle: React.CSSProperties = { border: "1px solid #bbb", background: "#fff", borderRadius: 8, padding: "8px 12px", cursor: "pointer" };
const linkBtnStyle: React.CSSProperties = { display: "inline-block", textDecoration: "none", background: "#1f6f43", color: "#fff", padding: "8px 12px", borderRadius: 8 };
const secondaryLinkBtnStyle: React.CSSProperties = { display: "inline-block", textDecoration: "none", border: "1px solid #bbb", color: "#222", padding: "8px 12px", borderRadius: 8, background: "#fff" };
