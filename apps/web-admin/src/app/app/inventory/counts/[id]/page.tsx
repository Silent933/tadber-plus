import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { FillExpectedButton, PrintCountButton, SubmitCountButton, ApproveCountButton, CancelCountButton } from "../forms";
import { CountScanEntry } from "../count-scan-entry";

export default async function InventoryCountDetailPage({ params }: { params: { id: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const countId = params.id;
  const tenantId = ctx.profile.tenant_id;

  const { data: count } = await supabase
    .from("inventory_counts")
    .select("id,warehouse_id,status,counted_at,created_at,notes")
    .eq("tenant_id", tenantId)
    .eq("id", countId)
    .maybeSingle();
  if (!count) notFound();

  const [{ data: warehouse }, { data: lines }, { data: variants }, { data: products }, { data: units }, { data: batches }, { data: barcodes }] = await Promise.all([
    supabase.from("warehouses").select("id,name_ar,code").eq("tenant_id", tenantId).eq("id", count.warehouse_id).maybeSingle(),
    supabase.from("inventory_count_lines").select("id,variant_id,batch_id,expected_qty,counted_qty,difference_qty,unit_id,note,created_at").eq("tenant_id", tenantId).eq("count_id", countId).order("created_at", { ascending: true }).limit(1000),
    supabase.from("product_variants").select("id,product_id,name_ar,name_en,sku,is_active").eq("tenant_id", tenantId).eq("is_active", true).order("created_at", { ascending: false }).limit(1000),
    supabase.from("products").select("id,name_ar,name_en").eq("tenant_id", tenantId).limit(2000),
    supabase.from("units").select("id,name_ar,code").eq("tenant_id", tenantId).limit(300),
    supabase.from("stock_batches").select("id,batch_no,variant_id").eq("tenant_id", tenantId).limit(500),
    supabase.from("product_barcodes").select("barcode,variant_id").eq("tenant_id", tenantId).limit(3000),
  ]);

  const prodMap = new Map((products ?? []).map((p: any) => [p.id, p.name_ar || p.name_en || p.id.slice(0, 8)]));
  const unitMap = new Map((units ?? []).map((u: any) => [u.id, u.code || u.name_ar || u.id.slice(0, 8)]));
  const batchMap = new Map((batches ?? []).map((b: any) => [b.id, b.batch_no || b.id.slice(0, 8)]));
  const variantLabel = (id?: string | null) => {
    if (!id) return "-";
    const v = (variants ?? []).find((x: any) => x.id === id);
    if (!v) return id;
    const productName = v.product_id ? prodMap.get(v.product_id) : "";
    return `${productName || ""}${v.name_ar || v.name_en ? ` - ${v.name_ar || v.name_en}` : ""}${v.sku ? ` [${v.sku}]` : ""}`.trim() || id.slice(0, 8);
  };
  const variantOptions = (variants ?? []).map((v: any) => ({ id: v.id, label: variantLabel(v.id) }));
  const expectedByVariant = new Map<string, number>((lines ?? []).map((l: any) => [l.variant_id, Number(l.expected_qty ?? 0)]));
  const barcodeMap: Record<string, string> = {};
  for (const b of barcodes ?? []) if (b.barcode && b.variant_id) barcodeMap[b.barcode.trim()] = b.variant_id;
  const varianceLines = (lines ?? []).filter((l: any) => Number(l.difference_qty ?? 0) !== 0);
  const varianceTotal = varianceLines.reduce((sum: number, l: any) => sum + Number(l.difference_qty ?? 0), 0);
  const locked = ["approved", "cancelled"].includes(String(count.status));

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app/inventory/counts" style={{ color: "#1f6f43" }}>← العودة إلى الجرد</Link>
        <Link href="/app" style={{ color: "#1f6f43" }}>لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: "#1f6f43" }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
      </div>

      <h1 style={{ marginBottom: 6 }}>جرد #{countId.slice(0, 8)}</h1>
      <p style={{ marginTop: 0, color: "#666" }}>
        المستودع: {warehouse ? `${warehouse.name_ar}${warehouse.code ? ` (${warehouse.code})` : ""}` : count.warehouse_id}
        {" | "}الحالة: {count.status}
        {" | "}التاريخ: {new Date(count.created_at).toLocaleString("en-GB")}
        {count.counted_at ? ` | تاريخ الجرد: ${new Date(count.counted_at).toLocaleString("en-GB")}` : ""}
      </p>
      {count.notes ? <p style={{ color: "#666" }}>{count.notes}</p> : null}

      <section style={card}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!["approved", "cancelled", "submitted"].includes(String(count.status)) ? <SubmitCountButton countId={count.id} /> : null}
          {!locked ? <FillExpectedButton countId={count.id} /> : null}
          {!locked ? <ApproveCountButton countId={count.id} idempotencyKey={randomUUID()} /> : null}
          {!locked ? <CancelCountButton countId={count.id} /> : null}
          <PrintCountButton countId={count.id} />
        </div>
        <p style={{ color: "#666", fontSize: 12, marginBottom: 0 }}>
          سطور بفروقات: {varianceLines.length} | إجمالي الفرق: {varianceTotal.toFixed(3)}
        </p>
        {!locked && variantOptions.length ? (
          <div style={{ marginTop: 12 }}><CountScanEntry countId={count.id} options={variantOptions.map((v) => ({ ...v, expected: expectedByVariant.get(v.id) ?? 0 }))} barcodeMap={barcodeMap} /></div>
        ) : null}
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>سطور الجرد</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>الصنف</th>
                <th style={th}>الدفعة</th>
                <th style={th}>الوحدة</th>
                <th style={th}>الكمية المتوقعة</th>
                <th style={th}>الكمية المعدودة</th>
                <th style={th}>الفرق</th>
                <th style={th}>ملاحظة</th>
              </tr>
            </thead>
            <tbody>
              {(lines ?? []).map((l: any) => (
                <tr key={l.id}>
                  <td style={td}>{variantLabel(l.variant_id)}</td>
                  <td style={td}>{l.batch_id ? (batchMap.get(l.batch_id) ?? l.batch_id.slice(0, 8)) : "-"}</td>
                  <td style={td}>{l.unit_id ? (unitMap.get(l.unit_id) ?? l.unit_id.slice(0, 8)) : "-"}</td>
                  <td style={td}>{String(l.expected_qty)}</td>
                  <td style={td}>{l.counted_qty ?? "-"}</td>
                  <td style={td}>{l.difference_qty ?? "-"}</td>
                  <td style={td}>{l.note ?? "-"}</td>
                </tr>
              ))}
              {!lines?.length ? <tr><td style={td} colSpan={7}>لا توجد سطور بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { margin: "0 0 12px", fontSize: 16 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
