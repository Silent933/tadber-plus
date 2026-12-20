import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { RowActions } from "@/components/row-actions";
import { Pager } from "@/components/pager";
import { UnitCreateForm } from "./unit-form";

export default async function UnitsPage({ searchParams }: { searchParams?: { q?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const q = (searchParams?.q ?? "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;
  let query = supabase.from("units")
    .select("id,name_ar,name_en,code,is_active,created_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("name_ar", { ascending: true })
    .range((page - 1) * size, page * size - 1);
  if (q) query = query.or(`name_ar.ilike.%${q}%,name_en.ilike.%${q}%,code.ilike.%${q}%`);
  const { data: units, count } = await query;
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/catalog/units?q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>الوحدات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تعريف الوحدات الأساسية وتحويلاتها لكل منتج من صفحة المنتج.</p>
      <div style={{ marginBottom: 20 }}><UnitCreateForm /></div>
      <form method="get" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="بحث بالاسم أو الرمز" style={input} />
        <button style={btn}>بحث</button>
      </form>
      <section style={card}>
        <h2 style={h2}>قائمة الوحدات ({count ?? 0})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>الرمز</th><th style={th}>نشط</th><th style={th}>إجراءات</th></tr></thead>
            <tbody>
              {(units ?? []).map((u) => (
                <tr key={u.id}>
                  <td style={td}>{u.name_ar}</td><td style={td}>{u.name_en ?? "-"}</td><td style={td}>{u.code ?? "-"}</td><td style={td}>{u.is_active ? "نعم" : "لا"}</td>
                  <td style={td}><RowActions table="units" id={u.id} row={u} fields={[{ name: "name_ar", label: "عربي" }, { name: "name_en", label: "إنجليزي" }, { name: "code", label: "الرمز" }]} /></td>
                </tr>
              ))}
              {!units?.length ? <tr><td style={td} colSpan={5}>لا توجد وحدات مطابقة.</td></tr> : null}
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
