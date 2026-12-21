import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { AccountingStatusBadge } from "@/components/accounting-status-badge";
import { AccountCreateForm } from "./account-form";

export default async function AccountingAccountsPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: accounts, error } = await supabase
    .from("accounts")
    .select("id, code, name_ar, name_en, type, normal_balance, is_active, parent_id, created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("code", { ascending: true })
    .limit(500);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>دليل الحسابات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>أنشئ الحسابات واعرضها مرتبة بالرمز. {canManageAccounting(ctx) ? "يمكنك الإضافة." : "وضع قراءة فقط."}</p>

      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><AccountCreateForm /></div> : null}

      <section style={card}>
        <h2 style={h2}>الحسابات ({accounts?.length ?? 0})</h2>
        {error ? <p role="alert" style={{ color: "#a33" }}>تعذّر تحميل الحسابات. تأكد من اكتمال إعداد المحاسبة.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الرمز</th><th style={th}>الاسم</th><th style={th}>النوع</th><th style={th}>الطبيعة</th><th style={th}>الحالة</th></tr></thead>
            <tbody>
              {(accounts ?? []).map((a) => (
                <tr key={a.id}>
                  <td style={td}><bdi dir="ltr">{a.code}</bdi></td>
                  <td style={td}><div style={{ fontWeight: 600 }}>{a.name_ar}</div>{a.name_en ? <div style={{ fontSize: 12, color: "#666" }}>{a.name_en}</div> : null}</td>
                  <td style={td}>{typeLabel(String(a.type))}</td>
                  <td style={td}>{a.normal_balance === "credit" ? "دائن" : "مدين"}</td>
                  <td style={td}><AccountingStatusBadge value={a.is_active ? "active" : "inactive"} /></td>
                </tr>
              ))}
              {!accounts?.length ? <tr><td style={td} colSpan={5}>لا توجد حسابات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function typeLabel(t: string) {
  return ({ asset: "أصل", liability: "التزام", equity: "حقوق ملكية", revenue: "إيراد", expense: "مصروف" } as Record<string, string>)[t] ?? t;
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
