import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";

export default async function InventoryAlertsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const tenantId = ctx.profile.tenant_id;
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const soon = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);

  const [{ data: stock }, { data: batches }, { data: warehouses }, { data: variants }, { data: products }] = await Promise.all([
    supabase.from("stock_items").select("warehouse_id,variant_id,on_hand_qty,reserved_qty,min_qty,max_qty")
      .eq("tenant_id", tenantId).limit(5000),
    supabase.from("stock_batches").select("warehouse_id,variant_id,batch_no,expiry_date,qty_on_hand")
      .eq("tenant_id", tenantId).gte("expiry_date", todayStr).lte("expiry_date", soon).gt("qty_on_hand", 0).limit(1000),
    supabase.from("warehouses").select("id,name_ar,code").eq("tenant_id", tenantId).limit(500),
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
  const lowStock = (stock ?? []).filter((s: any) => s.min_qty != null && Number(s.on_hand_qty) <= Number(s.min_qty));
  const negative = (stock ?? []).filter((s: any) => Number(s.on_hand_qty) < 0);
  const expiringSoon = (batches ?? []).filter((b: any) => b.expiry_date && b.expiry_date <= soon);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app" style={{ color: "#1f6f43" }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/batches" style={{ color: "#1f6f43" }}>الدُفعات</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>تنبيهات المخزون</h1>
      <p style={{ marginTop: 0, color: "#666" }}>نقص المخزون، أرصدة سالبة، ودُفعات تقترب من انتهاء الصلاحية خلال 30 يومًا ({todayStr}).</p>

      <section style={card}>
        <h2 style={h2}>نقص المخزون ({lowStock.length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr>{["المستودع", "الصنف", "الرصيد", "الحد الأدنى", "محجوز"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {lowStock.map((s: any, i: number) => (
                <tr key={i}>
                  <td style={td}>{wh.get(s.warehouse_id) ?? s.warehouse_id}</td>
                  <td style={td}>{variantLabel(s.variant_id)}</td>
                  <td style={td}><strong style={{ color: "#b42318" }}>{String(s.on_hand_qty)}</strong></td>
                  <td style={td}>{String(s.min_qty)}</td>
                  <td style={td}>{String(s.reserved_qty ?? 0)}</td>
                </tr>
              ))}
              {!lowStock.length ? <tr><td style={td} colSpan={5}>لا توجد تنبيهات نقص.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>أرصدة سالبة ({negative.length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr>{["المستودع", "الصنف", "الرصيد"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {negative.map((s: any, i: number) => (
                <tr key={i}>
                  <td style={td}>{wh.get(s.warehouse_id) ?? s.warehouse_id}</td>
                  <td style={td}>{variantLabel(s.variant_id)}</td>
                  <td style={td}><strong style={{ color: "#b42318" }}>{String(s.on_hand_qty)}</strong></td>
                </tr>
              ))}
              {!negative.length ? <tr><td style={td} colSpan={3}>لا توجد أرصدة سالبة.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>صلاحية خلال 30 يومًا ({expiringSoon.length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr>{["المستودع", "الصنف", "الدُفعة", "الصلاحية", "الكمية"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {expiringSoon.map((b: any, i: number) => (
                <tr key={i}>
                  <td style={td}>{wh.get(b.warehouse_id) ?? b.warehouse_id}</td>
                  <td style={td}>{variantLabel(b.variant_id)}</td>
                  <td style={td}>{b.batch_no ?? "-"}</td>
                  <td style={td}>{b.expiry_date}</td>
                  <td style={td}>{String(b.qty_on_hand)}</td>
                </tr>
              ))}
              {!expiringSoon.length ? <tr><td style={td} colSpan={5}>لا توجد دُفعات قريبة من انتهاء الصلاحية.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
