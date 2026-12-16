import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { CategoryCreateForm } from "./category-form";

export default async function CategoriesPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();

  const { data: categories } = await supabase
    .from("categories")
    .select("id, name_ar, name_en, parent_id, sort_order, is_active, created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("sort_order", { ascending: true })
    .order("name_ar", { ascending: true })
    .limit(200);

  const byId = new Map((categories ?? []).map((c) => [c.id, c.name_ar]));

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link></div>
      <h1 style={{ marginBottom: 8 }}>التصنيفات</h1>
      <p style={{ marginTop: 0, color: "#666" }}>P2 (شريحة 1): إنشاء وعرض التصنيفات. التعديل المتقدم/الشجرة سيأتي لاحقًا.</p>

      <div style={{ marginBottom: 20 }}>
        <CategoryCreateForm categories={(categories ?? []).map((c) => ({ id: c.id, name_ar: c.name_ar }))} />
      </div>

      <section style={card}>
        <h2 style={h2}>قائمة التصنيفات</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr><th style={th}>الاسم (عربي)</th><th style={th}>الاسم (إنجليزي)</th><th style={th}>الأب</th><th style={th}>الترتيب</th><th style={th}>نشط</th></tr>
            </thead>
            <tbody>
              {(categories ?? []).map((c) => (
                <tr key={c.id}>
                  <td style={td}>{c.name_ar}</td>
                  <td style={td}>{c.name_en ?? "-"}</td>
                  <td style={td}>{c.parent_id ? (byId.get(c.parent_id) ?? c.parent_id) : "-"}</td>
                  <td style={td}>{c.sort_order}</td>
                  <td style={td}>{c.is_active ? "نعم" : "لا"}</td>
                </tr>
              ))}
              {!categories?.length ? <tr><td style={td} colSpan={5}>لا توجد تصنيفات بعد.</td></tr> : null}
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
