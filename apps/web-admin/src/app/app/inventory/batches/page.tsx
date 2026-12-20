import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { Pager } from "@/components/pager";

export default async function BatchesPage({ searchParams }: { searchParams?: { warehouse_id?: string; q?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const tenantId = ctx.profile.tenant_id;
  const warehouseId = (searchParams?.warehouse_id ?? "").trim();
  const q = (searchParams?.q ?? "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;

  let query = supabase.from("stock_batches")
    .select("id,warehouse_id,variant_id,batch_no,manufactured_at,expiry_date,qty_on_hand,unit_cost,received_at,created_at", { count: "exact" })
    .eq("tenant_id", tenantId)
    .order("expiry_date", { ascending: true })
    .range((page - 1) * size, page * size - 1);
  if (warehouseId) query = query.eq("warehouse_id", warehouseId);
  if (q) query = query.or(`batch_no.ilike.%${q}%`);

  const [{ data: batches, count }, { data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    query,
    supabase.from("warehouses").select("id,name_ar,code").eq("tenant_id", tenantId).order("name_ar", { ascending: true }).limit(500),
    supabase.from("product_variants").select("id,product_id,name_ar,sku").eq("tenant_id", tenantId).limit(3000),
    supabase.from("products").select("id,name_ar").eq("tenant_id", tenantId).limit(3000),
  ]);

  const wh = new Map((warehouses ?? []).map((w: any) => [w.id, w.name_ar]));
  const product = new Map((products ?? []).map((p: any) => [p.id, p.name_ar]));
  const variant = new Map((variants ?? []).map((v: any) => [v.id, v]));
  const variantLabel = (id: string) => {
    const v = variant.get(id) as any;
    if (!v) return id.slice(0, 8);
    const p = v.product_id ? product.get(v.product_id) : "";
    return `${p ?? ""}${v.name_ar ? ` - ${v.name_ar}` : ""}${v.sku ? ` [${v.sku}]` : ""}`.trim() || id.slice(0, 8);
  };
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/inventory/batches?warehouse_id=${encodeURIComponent(warehouseId)}&q=${encodeURIComponent(q)}&page=${p}`;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/alerts" style={{ color: "#1f6f43" }}>التنبيهات</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>دُفعات المخزون والصلاحية</h1>
      <p style={{ marginTop: 0, color: "#666" }}>تتبّع الدُفعات وتواريخ الصلاحية. التاريخ الحالي: {today}</p>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input name="q" defaultValue={q} placeholder="بحث برقم الدُفعة" style={input} />
        <select name="warehouse_id" defaultValue={warehouseId} style={input}>
          <option value="">كل المستودعات</option>
          {(warehouses ?? []).map((w: any) => <option key={w.id} value={w.id}>{w.name_ar}</option>)}
        </select>
        <button style={btn}>تصفية</button>
      </form>

      <section style={card}>
        <h2 style={h2}>الدُفعات ({count ?? 0})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr>{["الصنف", "المستودع", "رقم الدُفعة", "الإنتاج", "الصلاحية", "الكمية", "التكلفة", "الاستلام"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(batches ?? []).map((b: any) => (
                <tr key={b.id}>
                  <td style={td}>{variantLabel(b.variant_id)}</td>
                  <td style={td}>{wh.get(b.warehouse_id) ?? b.warehouse_id}</td>
                  <td style={td}>{b.batch_no ?? "-"}</td>
                  <td style={td}>{b.manufactured_at ?? "-"}</td>
                  <td style={td}>
                    {b.expiry_date ?? "-"}
                    {b.expiry_date && b.expiry_date <= today ? <strong style={{ color: "#b42318", marginInlineStart: 6 }}>منتهية</strong> : null}
                  </td>
                  <td style={td}>{String(b.qty_on_hand)}</td>
                  <td style={td}>{b.unit_cost ?? "-"}</td>
                  <td style={td}>{b.received_at ?? "-"}</td>
                </tr>
              ))}
              {!batches?.length ? <tr><td style={td} colSpan={8}>لا توجد دُفعات مطابقة.</td></tr> : null}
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
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "8px 10px", fontSize: 14, minWidth: 180 };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
