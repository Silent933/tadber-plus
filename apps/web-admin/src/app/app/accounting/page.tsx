import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuthedContext, canViewAccounting } from "@/lib/guards";

export default async function AccountingHomePage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");

  const cards = [
    { href: "/app/accounting/accounts", title: "دليل الحسابات", desc: "إنشاء وعرض شجرة/قائمة الحسابات." },
    { href: "/app/accounting/vouchers", title: "السندات (قريبًا)", desc: "سند قبض/صرف (واجهة/تدفق لاحق في P4)." },
    { href: "/app/accounting/journals", title: "القيود (قريبًا)", desc: "قيود يومية واعتماد/عكس (لاحق في P4)." },
    { href: "/app/accounting/periods", title: "الفترات المالية (قريبًا)", desc: "فتح/إغلاق الفترات المحاسبية." },
  ];

  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>المحاسبة (P4 - أساس)</h1>
      <p style={{ marginTop: 0, color: "#666" }}>بدء تنفيذ P4 تدريجيًا: الأساس أولًا (دليل الحسابات) ثم السندات/القيود/التقارير.</p>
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

