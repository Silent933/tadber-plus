import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { Pager } from "@/components/pager";

export default async function InventoryMovementsPage({ searchParams }: { searchParams?: { warehouse_id?: string; movement_type?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const warehouseId = (searchParams?.warehouse_id || "").trim();
  const movementType = (searchParams?.movement_type || "").trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 50;

  let q = supabase
    .from("stock_movements")
    .select("id,warehouse_id,variant_id,movement_type,qty,qty_in_base,unit_cost,reference_type,reference_id,occurred_at,note,created_at", { count: "exact" })
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("occurred_at", { ascending: false })
    .range((page - 1) * size, page * size - 1);
  if (warehouseId) q = q.eq("warehouse_id", warehouseId);
  if (movementType) q = q.eq("movement_type", movementType);

  const [{ data: movements, count }, { data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    q,
    supabase.from("warehouses").select("id,name_ar,code").eq("tenant_id", ctx.profile.tenant_id),
    supabase.from("product_variants").select("id,product_id,name_ar,sku").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
    supabase.from("products").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);

  const whById = new Map((warehouses ?? []).map((w) => [w.id, w]));
  const prodById = new Map((products ?? []).map((p) => [p.id, p]));
  const variantById = new Map((variants ?? []).map((v) => [v.id, { ...v, product: v.product_id ? prodById.get(v.product_id) ?? null : null }]));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/inventory/movements?warehouse_id=${encodeURIComponent(warehouseId)}&movement_type=${encodeURIComponent(movementType)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1300, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/warehouses" style={{ color: "#1f6f43" }}>المستودعات</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/opening-balance" style={{ color: "#1f6f43" }}>رصيد افتتاحي</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
        <Link href="/app/inventory/adjustments" style={{ color: "#1f6f43" }}>تسوية مخزون</Link>
        <Link href="/app/inventory/transfers" style={{ color: "#1f6f43" }}>التحويلات</Link>
        <Link href="/app/inventory/counts" style={{ color: "#1f6f43" }}>الجرد</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>حركات المخزون</h1>
      <p style={{ marginTop: 0, color: "#666" }}>سجل الحركات (Ledger). الحركات تُنشأ عبر عمليات المخزون (افتتاحي/تسوية/تحويل/جرد/تالف).</p>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16, alignItems: "end" }}>
        <label style={label}>المستودع
          <select name="warehouse_id" defaultValue={warehouseId} style={input}>
            <option value="">كل المستودعات</option>
            {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name_ar}{w.code ? ` (${w.code})` : ""}</option>)}
          </select>
        </label>
        <label style={label}>نوع الحركة
          <select name="movement_type" defaultValue={movementType} style={input}>
            <option value="">الكل</option>
            {['opening','in','out','adjustment','transfer_in','transfer_out','return_in','return_out','damage','expired','bundle_out','bundle_in'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <button style={btn}>تصفية</button>
      </form>

      <section style={card}>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>الوقت</th>
                <th style={th}>النوع</th>
                <th style={th}>المستودع</th>
                <th style={th}>الصنف/المتغير</th>
                <th style={th}>الكمية</th>
                <th style={th}>الكمية (أساسي)</th>
                <th style={th}>تكلفة الوحدة</th>
                <th style={th}>المرجع</th>
                <th style={th}>ملاحظة</th>
              </tr>
            </thead>
            <tbody>
              {(movements ?? []).map((m: any) => {
                const w = whById.get(m.warehouse_id);
                const v: any = variantById.get(m.variant_id);
                const p = v?.product;
                const name = p?.name_ar ? `${p.name_ar}${v?.name_ar ? ` - ${v.name_ar}` : (v?.sku ? ` - ${v.sku}` : "")}` : (v?.sku || m.variant_id);
                return (
                  <tr key={m.id}>
                    <td style={td}>{new Date(m.occurred_at).toLocaleString("en-GB")}</td>
                    <td style={td}>{m.movement_type}</td>
                    <td style={td}>{w?.name_ar ?? m.warehouse_id}</td>
                    <td style={td}>{name}</td>
                    <td style={td}>{String(m.qty)}</td>
                    <td style={td}>{String(m.qty_in_base)}</td>
                    <td style={td}>{m.unit_cost ?? "-"}</td>
                    <td style={td}>{m.reference_type ? `${m.reference_type}${m.reference_id ? `:${String(m.reference_id).slice(0, 8)}` : ""}` : "-"}</td>
                    <td style={td}>{m.note ?? "-"}</td>
                  </tr>
                );
              })}
              {!movements?.length ? <tr><td style={td} colSpan={9}>لا توجد حركات بعد.</td></tr> : null}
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
