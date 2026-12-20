import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { RowActions } from "@/components/row-actions";
import { Pager } from "@/components/pager";
import { ProductCreateForm } from "./product-form";

export default async function ProductsPage({ searchParams }: { searchParams?: { q?: string; type?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const q = (searchParams?.q ?? "").trim();
  const type = (searchParams?.type ?? "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;

  const [{ data: categories }, { data: units }] = await Promise.all([
    supabase.from("categories").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true }).limit(500),
    supabase.from("units").select("id,name_ar,code").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true }).limit(500),
  ]);

  let query = supabase.from("products")
    .select("id,name_ar,name_en,type,track_stock,track_batches,is_expirable,default_cost_method,is_active,category_id,created_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false })
    .range((page - 1) * size, page * size - 1);
  if (q) query = query.or(`name_ar.ilike.%${q}%,name_en.ilike.%${q}%`);
  if (type) query = query.eq("type", type);
  const { data: products, count } = await query;

  const catById = new Map((categories ?? []).map((c) => [c.id, c.name_ar]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/catalog/products?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/catalog/scale-barcode-rules" style={{ color: "#1f6f43" }}>قواعد باركود الميزان</Link>
        <Link href="/app/catalog/import" style={{ color: "#1f6f43" }}>استيراد CSV</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>المنتجات والخدمات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إنشاء منتج + متغير افتراضي، مع بحث وفلاتر وترقيم وتعديل/حذف.</p>

      <div style={{ marginBottom: 20 }}>
        <ProductCreateForm categories={categories ?? []} units={units ?? []} />
      </div>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="بحث بالاسم" style={input} />
        <select name="type" defaultValue={type} style={input}>
          <option value="">كل الأنواع</option>
          <option value="product">منتج</option>
          <option value="service">خدمة</option>
          <option value="bundle">حزمة</option>
        </select>
        <button style={btn}>تصفية</button>
      </form>

      <section style={card}>
        <h2 style={h2}>المنتجات ({count ?? 0})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>الاسم</th><th style={th}>النوع</th><th style={th}>التصنيف</th><th style={th}>مخزون</th>
                <th style={th}>دفعات</th><th style={th}>صلاحية</th><th style={th}>التكلفة</th><th style={th}>نشط</th><th style={th}>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {(products ?? []).map((p) => (
                <tr key={p.id}>
                  <td style={td}>
                    <div style={{ fontWeight: 600 }}><Link href={`/app/catalog/products/${p.id}`} style={{ color: "#1f6f43", textDecoration: "none" }}>{p.name_ar}</Link></div>
                    {p.name_en ? <div style={{ color: "#666", fontSize: 12 }}>{p.name_en}</div> : null}
                  </td>
                  <td style={td}>{labelType(p.type)}</td>
                  <td style={td}>{p.category_id ? (catById.get(p.category_id) ?? p.category_id) : "-"}</td>
                  <td style={td}>{p.track_stock ? "نعم" : "لا"}</td>
                  <td style={td}>{p.track_batches ? "نعم" : "لا"}</td>
                  <td style={td}>{p.is_expirable ? "نعم" : "لا"}</td>
                  <td style={td}>{p.default_cost_method === "last" ? "آخر" : "متوسط"}</td>
                  <td style={td}>{p.is_active ? "نعم" : "لا"}</td>
                  <td style={td}><RowActions table="products" id={p.id} row={p} fields={[{ name: "name_ar", label: "عربي" }, { name: "name_en", label: "إنجليزي" }]} /></td>
                </tr>
              ))}
              {!products?.length ? <tr><td style={td} colSpan={9}>لا توجد منتجات مطابقة.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <Pager page={page} totalPages={totalPages} href={href} />
      </section>
    </main>
  );
}

function labelType(t: string) {
  if (t === "service") return "خدمة";
  if (t === "bundle") return "حزمة";
  return "منتج";
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "8px 10px", fontSize: 14, minWidth: 180 };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
