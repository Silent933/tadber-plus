import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { PrintButton } from "./print-button";

export default async function CountPrintPage({ params }: { params: { id: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const tenantId = ctx.profile.tenant_id;
  const countId = params.id;

  const { data: count } = await supabase.from("inventory_counts")
    .select("id,warehouse_id,status,counted_at,created_at,notes")
    .eq("tenant_id", tenantId).eq("id", countId).maybeSingle();
  if (!count) notFound();

  const [{ data: lines }, { data: warehouse }, { data: variants }, { data: products }, { data: batches }, { data: units }] = await Promise.all([
    supabase.from("inventory_count_lines").select("variant_id,batch_id,expected_qty,counted_qty,difference_qty,unit_id,note")
      .eq("tenant_id", tenantId).eq("count_id", countId).order("created_at", { ascending: true }).limit(2000),
    supabase.from("warehouses").select("name_ar,code").eq("tenant_id", tenantId).eq("id", count.warehouse_id).maybeSingle(),
    supabase.from("product_variants").select("id,product_id,name_ar,sku").eq("tenant_id", tenantId).limit(3000),
    supabase.from("products").select("id,name_ar").eq("tenant_id", tenantId).limit(3000),
    supabase.from("stock_batches").select("id,batch_no").eq("tenant_id", tenantId).limit(1000),
    supabase.from("units").select("id,code,name_ar").eq("tenant_id", tenantId).limit(500),
  ]);

  const product = new Map((products ?? []).map((p: any) => [p.id, p.name_ar]));
  const variant = new Map((variants ?? []).map((v: any) => [v.id, v]));
  const batch = new Map((batches ?? []).map((b: any) => [b.id, b.batch_no]));
  const unit = new Map((units ?? []).map((u: any) => [u.id, u.code || u.name_ar]));
  const labelVariant = (id: string) => {
    const v = variant.get(id) as any;
    if (!v) return id.slice(0, 8);
    const p = v.product_id ? product.get(v.product_id) : "";
    return `${p ?? ""}${v.name_ar ? ` - ${v.name_ar}` : ""}${v.sku ? ` [${v.sku}]` : ""}`.trim() || id.slice(0, 8);
  };

  const variance = (lines ?? []).filter((l: any) => Number(l.difference_qty ?? 0) !== 0);
  const total = variance.reduce((s: number, l: any) => s + Number(l.difference_qty ?? 0), 0);

  return (
    <main style={{ maxWidth: 900, margin: "30px auto", padding: "0 20px", color: "#111" }}>
      <style>{`@media print { .no-print { display: none !important; } }`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 16 }} className="no-print">
        <Link href={`/app/inventory/counts/${countId}`} style={{ color: "#1f6f43" }}>← تفاصيل الجرد</Link>
        <PrintButton />
      </div>
      <h1 style={{ marginBottom: 4 }}>تقرير فروقات الجرد</h1>
      <p style={{ marginTop: 0, color: "#555", fontSize: 13 }}>
        المستودع: {warehouse ? `${warehouse.name_ar}${warehouse.code ? ` (${warehouse.code})` : ""}` : count.warehouse_id}
        {" | "}الحالة: {count.status}
        {" | "}التاريخ: {new Date(count.created_at).toLocaleString("en-GB")}
        {count.counted_at ? ` | الجرد: ${new Date(count.counted_at).toLocaleString("en-GB")}` : ""}
      </p>
      {count.notes ? <p style={{ color: "#555", fontSize: 13 }}>ملاحظات: {count.notes}</p> : null}

      <h2 style={{ fontSize: 16, marginTop: 20 }}>الفروقات ({variance.length} سطر، الإجمالي {total.toFixed(3)})</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["الصنف", "الدُفعة", "الوحدة", "متوقع", "معدود", "الفرق", "ملاحظة"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {variance.map((l: any, i: number) => (
              <tr key={i}>
                <td style={td}>{labelVariant(l.variant_id)}</td>
                <td style={td}>{l.batch_id ? (batch.get(l.batch_id) ?? l.batch_id.slice(0, 8)) : "-"}</td>
                <td style={td}>{l.unit_id ? (unit.get(l.unit_id) ?? "-") : "-"}</td>
                <td style={td}>{String(l.expected_qty)}</td>
                <td style={td}>{l.counted_qty ?? "-"}</td>
                <td style={td}><strong>{String(l.difference_qty ?? "-")}</strong></td>
                <td style={td}>{l.note ?? "-"}</td>
              </tr>
            ))}
            {!variance.length ? <tr><td style={td} colSpan={7}>لا توجد فروقات.</td></tr> : null}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontSize: 16, marginTop: 20 }}>كل السطور</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr>{["الصنف", "متوقع", "معدود", "الفرق"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {(lines ?? []).map((l: any, i: number) => (
              <tr key={i}>
                <td style={td}>{labelVariant(l.variant_id)}</td>
                <td style={td}>{String(l.expected_qty)}</td>
                <td style={td}>{l.counted_qty ?? "-"}</td>
                <td style={td}>{l.difference_qty ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

const th: React.CSSProperties = { textAlign: "right", padding: "6px", borderBottom: "1px solid #ccc", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "6px", borderBottom: "1px solid #eee", verticalAlign: "top" };
