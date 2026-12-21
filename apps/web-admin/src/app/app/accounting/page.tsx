import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuthedContext, canViewAccounting } from "@/lib/guards";

export default async function AccountingHomePage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");

  const cards = [
    { href: "/app/accounting/accounts", title: "دليل الحسابات", desc: "أنشئ الحسابات واعرضها مرتبة بالرمز." },
    { href: "/app/accounting/periods", title: "الفترات المالية", desc: "اعرض الفترات وأغلقها أو أعد فتحها عند الحاجة." },
    { href: "/app/accounting/vouchers", title: "السندات", desc: "سندات القبض والصرف مع قيد محاسبي تلقائي." },
    { href: "/app/accounting/journals", title: "القيود اليومية", desc: "قيد يدوي، ترحيله، وإنشاء قيد عكسي عند الحاجة." },
    { href: "/app/accounting/reports", title: "التقارير المالية", desc: "ميزان المراجعة، دفتر الأستاذ، وقائمة الدخل مع تصدير CSV." },
    { href: "/app/accounting/auto-posting", title: "الترحيل التلقائي", desc: "قواعد تحويل الأحداث إلى قيود مرحّلة دون تكرار." },
  ];

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>المحاسبة</h1>
      <p style={{ marginTop: 0, color: "#666" }}>دليل الحسابات والفترات والسندات والقيود في مكان واحد.</p>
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
