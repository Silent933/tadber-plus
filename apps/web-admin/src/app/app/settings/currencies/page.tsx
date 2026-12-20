import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { CurrencyCreateForm, ExchangeRateForm } from "./currency-forms";
import { CurrencyRowActions, ExchangeRateRowActions } from "./currency-row-actions";

export default async function CurrenciesSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: currencies }, { data: rates }] = await Promise.all([
    supabase
      .from("currencies")
      .select("id, code, name, symbol, decimals, is_active, is_base, created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("is_base", { ascending: false })
      .order("code", { ascending: true }),
    supabase
      .from("exchange_rates")
      .select("id, base_currency_code, quote_currency_code, rate, rate_date, source_note, created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("rate_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20)
  ]);

  const codes = (currencies ?? []).map((c) => c.code);
  const base = (currencies ?? []).find((c) => c.is_base)?.code ?? ctx.tenant?.default_currency_code ?? codes[0] ?? "SYP";

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>العملات وأسعار الصرف</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سعر الصرف يُدخل يدويًا (مصدر الحقيقة). يمكن إضافة مساعد سعر سوق لاحقًا.</p>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", marginBottom: 20 }}>
        <CurrencyCreateForm />
        <ExchangeRateForm currencies={codes.length ? codes : [base, "USD"]} defaultBase={base} />
      </div>

      <section style={card}>
        <h2 style={h2}>العملات المفعلة</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الرمز</th><th style={th}>الاسم</th><th style={th}>رمز</th><th style={th}>كسور</th><th style={th}>أساسية</th><th style={th}>نشطة</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(currencies ?? []).map((c) => (
                <tr key={c.id}>
                  <td style={td}>{c.code}</td><td style={td}>{c.name}</td><td style={td}>{c.symbol ?? "-"}</td>
                  <td style={td}>{c.decimals}</td><td style={td}>{c.is_base ? "نعم" : ""}</td><td style={td}>{c.is_active ? "نعم" : "لا"}</td>
                  <td style={td}><CurrencyRowActions currency={{ id: c.id, code: c.code, name: c.name, symbol: c.symbol, decimals: c.decimals, is_active: c.is_active, is_base: c.is_base }} /></td>
                </tr>
              ))}
              {!currencies?.length ? <tr><td style={td} colSpan={7}>لا توجد عملات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>آخر أسعار الصرف اليدوية</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>التاريخ</th><th style={th}>من</th><th style={th}>إلى</th><th style={th}>السعر</th><th style={th}>ملاحظة</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(rates ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td}>{r.rate_date}</td><td style={td}>{r.base_currency_code}</td><td style={td}>{r.quote_currency_code}</td>
                  <td style={td}>{String(r.rate)}</td><td style={td}>{r.source_note ?? "-"}</td>
                  <td style={td}><ExchangeRateRowActions rate={{ id: r.id, rate: r.rate, rate_date: r.rate_date, source_note: r.source_note }} /></td>
                </tr>
              ))}
              {!rates?.length ? <tr><td style={td} colSpan={6}>لا توجد أسعار صرف بعد.</td></tr> : null}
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
