import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { Pager } from "@/components/pager";

export default async function StockItemsPage({ searchParams }: { searchParams?: { warehouse_id?: string; q?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const warehouseId = (searchParams?.warehouse_id || "").trim();
  const q = (searchParams?.q || "").trim().toLowerCase();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;

  let stockQuery = supabase.from("stock_items")
    .select("id,warehouse_id,variant_id,on_hand_qty,reserved_qty,avg_cost,last_cost,min_qty,max_qty,updated_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("updated_at", { ascending: false })
    .range((page - 1) * size, page * size - 1);
  if (warehouseId) stockQuery = stockQuery.eq("warehouse_id", warehouseId);

  const [{ data: warehouses }, { data: stockItems, count }, { data: variants }, { data: products }] = await Promise.all([
    supabase.from("warehouses").select("id,name_ar,code,is_active").eq("tenant_id", ctx.profile.tenant_id).order("is_default", { ascending: false }).order("name_ar", { ascending: true }),
    stockQuery,
    supabase.from("product_variants").select("id,product_id,name_ar,name_en,sku,barcode_primary").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
    supabase.from("products").select("id,name_ar,name_en").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/inventory/stock-items?warehouse_id=${encodeURIComponent(warehouseId)}&q=${encodeURIComponent(q)}&page=${p}`;

  const whById = new Map((warehouses ?? []).map((w) => [w.id, w]));
  const prodById = new Map((products ?? []).map((p) => [p.id, p]));
  const variantById = new Map((variants ?? []).map((v) => [v.id, {
    ...v,
    product: v.product_id ? prodById.get(v.product_id) ?? null : null,
  }]));

  const rows = (stockItems ?? []).filter((r: any) => {
    if (!q) return true;
    const v: any = variantById.get(r.variant_id);
    const p: any = v?.product;
    const hay = [v?.name_ar, v?.name_en, v?.sku, v?.barcode_primary, p?.name_ar, p?.name_en].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(q);
  });

  return (
    <main style={{ maxWidth: 1300, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/warehouses" style={{ color: "#1f6f43" }}>المستودعات</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
        <Link href="/app/inventory/opening-balance" style={{ color: "#1f6f43" }}>رصيد افتتاحي</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
        <Link href="/app/inventory/adjustments" style={{ color: "#1f6f43" }}>تسوية مخزون</Link>
        <Link href="/app/inventory/transfers" style={{ color: "#1f6f43" }}>التحويلات</Link>
        <Link href="/app/inventory/counts" style={{ color: "#1f6f43" }}>الجرد</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>أرصدة الأصناف</h1>
      <p style={{ marginTop: 0, color: "#666" }}>عرض الأرصدة الحالية (قراءة مباشرة من `stock_items`). الفلترة الحالية بسيطة على جانب العميل.</p>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16, alignItems: "end" }}>
        <label style={label}>المستودع
          <select name="warehouse_id" defaultValue={warehouseId} style={input}>
            <option value="">كل المستودعات</option>
            {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name_ar}{w.code ? ` (${w.code})` : ""}</option>)}
          </select>
        </label>
        <label style={label}>بحث (اسم/باركود/SKU)
          <input name="q" defaultValue={searchParams?.q ?? ""} style={input} placeholder="مثال: شامبو / 12345" />
        </label>
        <button style={btn}>تصفية</button>
      </form>

      <section style={card}>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>المستودع</th>
                <th style={th}>الصنف/المتغير</th>
                <th style={th}>SKU</th>
                <th style={th}>المتوفر</th>
                <th style={th}>محجوز</th>
                <th style={th}>متوسط التكلفة</th>
                <th style={th}>آخر تكلفة</th>
                <th style={th}>حد أدنى</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any) => {
                const w = whById.get(r.warehouse_id);
                const v: any = variantById.get(r.variant_id);
                const p = v?.product;
                const name = p?.name_ar ? `${p.name_ar}${v?.name_ar ? ` - ${v.name_ar}` : ""}` : (v?.name_ar || v?.sku || r.variant_id);
                return (
                  <tr key={r.id}>
                    <td style={td}>{w?.name_ar ?? r.warehouse_id}</td>
                    <td style={td}>{name}</td>
                    <td style={td}>{v?.sku ?? "-"}</td>
                    <td style={td}>{String(r.on_hand_qty)}</td>
                    <td style={td}>{String(r.reserved_qty)}</td>
                    <td style={td}>{r.avg_cost ?? "-"}</td>
                    <td style={td}>{r.last_cost ?? "-"}</td>
                    <td style={td}>{r.min_qty ?? "-"}</td>
                  </tr>
                );
              })}
              {!rows.length ? <tr><td style={td} colSpan={8}>لا توجد أرصدة مخزون بعد (أو لم تُنفذ حركة بعد).</td></tr> : null}
            </tbody>
          </table>
        </div>
        <Pager page={page} totalPages={totalPages} href={href} />
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, minWidth: 220, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, height: 42 };
