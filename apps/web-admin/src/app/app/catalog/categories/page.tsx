import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { RowActions } from "@/components/row-actions";
import { Pager } from "@/components/pager";
import { CategoryCreateForm } from "./category-form";

export default async function CategoriesPage({ searchParams }: { searchParams?: { q?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const q = (searchParams?.q ?? "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;
  const range = [(page - 1) * size, page * size - 1] as const;

  let query = supabase.from("categories")
    .select("id, name_ar, name_en, parent_id, sort_order, is_active, created_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("sort_order", { ascending: true })
    .order("name_ar", { ascending: true })
    .range(range[0], range[1]);
  if (q) query = query.or(`name_ar.ilike.%${q}%,name_en.ilike.%${q}%`);
  const { data: categories, count } = await query;
  const { data: all } = await supabase.from("categories").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(500);
  const byId = new Map((all ?? []).map((c) => [c.id, c.name_ar]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/catalog/categories?q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>التصنيفات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إنشاء وتعديل وتفعيل/تعطيل التصنيفات مع بحث وترقيم.</p>

      <div style={{ marginBottom: 20 }}>
        <CategoryCreateForm categories={(all ?? []).map((c) => ({ id: c.id, name_ar: c.name_ar }))} />
      </div>

      <form method="get" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="بحث بالاسم" style={input} />
        <button style={btn}>بحث</button>
      </form>

      <section style={card}>
        <h2 style={h2}>قائمة التصنيفات ({count ?? 0})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>الأب</th><th style={th}>الترتيب</th><th style={th}>نشط</th><th style={th}>إجراءات</th></tr>
            </thead>
            <tbody>
              {(categories ?? []).map((c) => (
                <tr key={c.id}>
                  <td style={td}>{c.name_ar}</td>
                  <td style={td}>{c.name_en ?? "-"}</td>
                  <td style={td}>{c.parent_id ? (byId.get(c.parent_id) ?? c.parent_id) : "-"}</td>
                  <td style={td}>{c.sort_order}</td>
                  <td style={td}>{c.is_active ? "نعم" : "لا"}</td>
                  <td style={td}><RowActions table="categories" id={c.id} row={c} fields={[{ name: "name_ar", label: "عربي" }, { name: "name_en", label: "إنجليزي" }, { name: "sort_order", label: "الترتيب", type: "number" }]} /></td>
                </tr>
              ))}
              {!categories?.length ? <tr><td style={td} colSpan={6}>لا توجد تصنيفات مطابقة.</td></tr> : null}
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
