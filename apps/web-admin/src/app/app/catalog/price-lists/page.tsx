import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { RowActions } from "@/components/row-actions";
import { Pager } from "@/components/pager";
import { PriceListCreateForm } from "./price-list-form";

export default async function PriceListsPage({ searchParams }: { searchParams?: { q?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const q = (searchParams?.q ?? "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;
  let query = supabase.from("price_lists")
    .select("id,name_ar,name_en,is_default,is_active,created_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("is_default", { ascending: false })
    .order("name_ar", { ascending: true })
    .range((page - 1) * size, page * size - 1);
  if (q) query = query.or(`name_ar.ilike.%${q}%,name_en.ilike.%${q}%`);
  const { data: rows, count } = await query;
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/catalog/price-lists?q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>قوائم الأسعار</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إنشاء قوائم الأسعار وربطها بالمنتجات من صفحة المنتج.</p>
      <div style={{ marginBottom: 20 }}><PriceListCreateForm /></div>
      <form method="get" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="بحث بالاسم" style={input} />
        <button style={btn}>بحث</button>
      </form>
      <section style={card}>
        <h2 style={h2}>القوائم ({count ?? 0})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>افتراضية</th><th style={th}>نشطة</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id}>
                  <td style={td}>{r.name_ar}</td><td style={td}>{r.name_en ?? "-"}</td><td style={td}>{r.is_default ? "نعم" : ""}</td><td style={td}>{r.is_active ? "نعم" : "لا"}</td>
                  <td style={td}><RowActions table="price_lists" id={r.id} row={r} fields={[{ name: "name_ar", label: "عربي" }, { name: "name_en", label: "إنجليزي" }, { name: "is_default", label: "افتراضية", type: "checkbox" }]} /></td>
                </tr>
              ))}
              {!rows?.length ? <tr><td style={td} colSpan={5}>لا توجد قوائم مطابقة.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <Pager page={page} totalPages={totalPages} href={href} />
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "8px 10px", fontSize: 14, minWidth: 220 };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
