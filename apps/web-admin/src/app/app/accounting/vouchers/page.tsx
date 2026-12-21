import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAccounting, canManageAccounting } from "@/lib/guards";
import { VoucherCreateForm } from "./voucher-form";

export default async function AccountingVouchersPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAccounting(ctx)) redirect("/app");
  const supabase = createClient();
  const [{ data: accounts }, { data: vouchers, error }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar").eq("tenant_id", ctx.profile.tenant_id).eq("is_active", true).order("code", { ascending: true }).limit(500),
    supabase.from("vouchers").select("id,voucher_type,voucher_date,amount,currency_code,status,reference_no,description,created_at").eq("tenant_id", ctx.profile.tenant_id).order("voucher_date", { ascending: false }).order("created_at", { ascending: false }).limit(100),
  ]);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>العودة للوحة التحكم</Link>
        <Link href="/app/accounting" style={{ color: "#1f6f43" }}>المحاسبة</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>السندات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سند قبض/صرف (MVP P4-A2). السند المرحّل ينشئ قيدًا متوازنًا تلقائيًا عبر RPC.</p>
      {canManageAccounting(ctx) ? <div style={{ marginBottom: 20 }}><VoucherCreateForm accounts={(accounts ?? []) as any} /></div> : null}
      <section style={card}>
        <h2 style={h2}>آخر السندات ({vouchers?.length ?? 0})</h2>
        {error ? <p style={{ color: "#a33" }}>تعذر تحميل السندات. إذا لم تُطبق مسودات SQL بعد فهذا متوقع.</p> : null}
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>النوع</th><th style={th}>التاريخ</th><th style={th}>المبلغ</th><th style={th}>العملة</th><th style={th}>الحالة</th><th style={th}>مرجع/بيان</th></tr></thead>
            <tbody>
              {(vouchers ?? []).map((v) => (
                <tr key={v.id}>
                  <td style={td}>{v.voucher_type === "receipt" ? "قبض" : "صرف"}</td>
                  <td style={td}>{v.voucher_date}</td>
                  <td style={td}>{Number(v.amount).toLocaleString("en-US")}</td>
                  <td style={td}>{v.currency_code}</td>
                  <td style={td}>{v.status === "posted" ? "مرحل" : v.status === "draft" ? "مسودة" : v.status}</td>
                  <td style={td}>{v.reference_no || v.description || "-"}</td>
                </tr>
              ))}
              {!vouchers?.length ? <tr><td style={td} colSpan={6}>لا توجد سندات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
