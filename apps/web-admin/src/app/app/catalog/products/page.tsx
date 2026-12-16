import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { ProductCreateForm } from "./product-form";

export default async function ProductsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const [{ data: categories }, { data: units }, { data: products }] = await Promise.all([
    supabase.from("categories").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true }).limit(500),
    supabase.from("units").select("id,name_ar,code").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true }).limit(500),
    supabase
      .from("products")
      .select("id,name_ar,name_en,type,track_stock,track_batches,is_expirable,default_cost_method,is_active,category_id,created_at")
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const catById = new Map((categories ?? []).map((c) => [c.id, c.name_ar]));

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>المنتجات والخدمات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>P2 (شريحة 2): إنشاء منتج أساسي + إنشاء متغير افتراضي تلقائيًا. إدارة المتغيرات/الباركود/الأسعار التفصيلية تأتي لاحقًا.</p>

      <div style={{ marginBottom: 20 }}>
        <ProductCreateForm categories={categories ?? []} units={units ?? []} />
      </div>

      <section style={card}>
        <h2 style={h2}>آخر المنتجات</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>الاسم</th>
                <th style={th}>النوع</th>
                <th style={th}>التصنيف</th>
                <th style={th}>مخزون</th>
                <th style={th}>دفعات</th>
                <th style={th}>صلاحية</th>
                <th style={th}>التكلفة</th>
                <th style={th}>نشط</th>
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
                </tr>
              ))}
              {!products?.length ? <tr><td style={td} colSpan={8}>لا توجد منتجات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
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
