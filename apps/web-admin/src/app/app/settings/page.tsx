import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuthedContext, canManageSettings, canManageUsersRoles } from "@/lib/guards";

export default async function SettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");

  const cards = [
    { href: "/app/settings/currencies", title: "العملات وأسعار الصرف", desc: "إدارة العملات وتسجيل أسعار الصرف اليدوية." },
    { href: "/app/settings/taxes", title: "الضرائب", desc: "إضافة الضرائب (اسم/نسبة) وتفعيلها. الافتراضي: غير مفعلة." },
    { href: "/app/settings/payment-methods", title: "طرق الدفع", desc: "تهيئة طرق الدفع مثل نقدي، شام كاش، بنك." },
    { href: "/app/settings/pos-terminals", title: "طرفيات نقطة البيع", desc: "تعرّف أجهزة الكاشير التي تفتح الورديات وتصدر الفواتير." },
    { href: "/app/settings/sequences", title: "تسلسل المستندات", desc: "إعداد بادئات وأرقام الفواتير والمستندات." },
    { href: "/app/settings/device-connectors", title: "موصلات الأجهزة", desc: "طابعة، درج نقد، باركود/QR، وبصمة حضور عبر قنوات آمنة (بدون أسرار في الكود)." },
    ...(canManageUsersRoles(ctx)
      ? [{ href: "/app/settings/users-roles", title: "المستخدمون والأدوار", desc: "إنشاء أدوار وربط المستخدمين بالأدوار والفروع." }]
      : []),
    { href: "/app/settings/translations", title: "ترجمات الواجهة", desc: "تعديل نصوص الواجهة العربية/الإنجليزية." },
    { href: "/app/audit", title: "سجل التدقيق", desc: "عرض آخر العمليات الحساسة للمراجعة." }
  ];

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← الرجوع للوحة</Link></div>
      <h1 style={{ marginBottom: 8 }}>إعدادات النظام</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إعدادات الشركة/الفروع/المستخدمين والإعدادات المالية.</p>
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
        {cards.map((c) => (
          <Link key={c.href} href={c.href} style={cardStyle}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{c.title}</h2>
            <p style={{ margin: "8px 0 0", color: "#666", fontSize: 14 }}>{c.desc}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}

const cardStyle: React.CSSProperties = { display: "block", textDecoration: "none", color: "inherit", background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
