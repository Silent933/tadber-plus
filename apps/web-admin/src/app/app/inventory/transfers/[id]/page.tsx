import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { CancelTransferButton, CompleteTransferButton, SubmitTransferButton } from "../forms";

export default async function TransferDetailPage({ params }: { params: { id: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const transferId = params.id;

  const { data: transfer } = await supabase.from("stock_transfers")
    .select("id,from_warehouse_id,to_warehouse_id,status,reference_no,notes,created_at,updated_at")
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", transferId).maybeSingle();
  if (!transfer) notFound();

  const [{ data: lines }, { data: warehouses }, { data: variants }, { data: products }, { data: batches }] = await Promise.all([
    supabase.from("stock_transfer_lines").select("id,variant_id,batch_id,unit_id,qty,qty_in_base")
      .eq("tenant_id", ctx.profile.tenant_id).eq("transfer_id", transferId).order("created_at", { ascending: true }),
    supabase.from("warehouses").select("id,name_ar,code").eq("tenant_id", ctx.profile.tenant_id).limit(500),
    supabase.from("product_variants").select("id,product_id,name_ar,sku").eq("tenant_id", ctx.profile.tenant_id).limit(2000),
    supabase.from("products").select("id,name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(2000),
    supabase.from("stock_batches").select("id,batch_no").eq("tenant_id", ctx.profile.tenant_id).limit(1000),
  ]);

  const wh = new Map((warehouses ?? []).map((w: any) => [w.id, `${w.name_ar}${w.code ? ` (${w.code})` : ""}`]));
  const product = new Map((products ?? []).map((p: any) => [p.id, p.name_ar]));
  const variant = new Map((variants ?? []).map((v: any) => [v.id, v]));
  const batch = new Map((batches ?? []).map((b: any) => [b.id, b.batch_no]));
  const labelVariant = (id: string) => {
    const v = variant.get(id) as any;
    if (!v) return id.slice(0, 8);
    const p = v.product_id ? product.get(v.product_id) : null;
    return `${p ?? ""}${v.name_ar ? ` - ${v.name_ar}` : ""}${v.sku ? ` [${v.sku}]` : ""}`.trim() || id.slice(0, 8);
  };

  const editable = transfer.status === "draft" || transfer.status === "in_transit";

  return (
    <main style={{ maxWidth: 1000, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link href="/app/inventory/transfers" style={{ color: "#1f6f43" }}>← التحويلات</Link>
        <Link href="/app/inventory/movements" style={{ color: "#1f6f43" }}>حركات المخزون</Link>
      </div>
      <h1 style={{ marginBottom: 6 }}>تفاصيل التحويل</h1>
      <p style={{ marginTop: 0, color: "#666" }}>المعرّف: <code>{transfer.id}</code></p>

      <section style={card}>
        <h2 style={h2}>البيانات الأساسية</h2>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", fontSize: 14 }}>
          <div>من: <strong>{wh.get(transfer.from_warehouse_id) ?? transfer.from_warehouse_id}</strong></div>
          <div>إلى: <strong>{wh.get(transfer.to_warehouse_id) ?? transfer.to_warehouse_id}</strong></div>
          <div>الحالة: <strong>{transfer.status}</strong></div>
          <div>المرجع: {transfer.reference_no ?? "-"}</div>
          <div>الإنشاء: {new Date(transfer.created_at).toLocaleString("en-GB")}</div>
          <div>آخر تحديث: {new Date(transfer.updated_at).toLocaleString("en-GB")}</div>
          <div style={{ gridColumn: "1 / -1" }}>ملاحظات: {transfer.notes ?? "-"}</div>
        </div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>الأصناف ({(lines ?? []).length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الصنف</th><th style={th}>الدُفعة</th><th style={th}>الوحدة</th><th style={th}>الكمية</th><th style={th}>بالوحدة الأساسية</th></tr></thead>
            <tbody>
              {(lines ?? []).map((l: any) => (
                <tr key={l.id}>
                  <td style={td}>{labelVariant(l.variant_id)}</td>
                  <td style={td}>{l.batch_id ? (batch.get(l.batch_id) ?? l.batch_id.slice(0, 8)) : "-"}</td>
                  <td style={td}>{l.unit_id ?? "-"}</td>
                  <td style={td}>{String(l.qty)}</td>
                  <td style={td}>{String(l.qty_in_base)}</td>
                </tr>
              ))}
              {!lines?.length ? <tr><td style={td} colSpan={5}>لا توجد أصناف في هذا التحويل.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      {editable ? (
        <section style={{ ...card, marginTop: 16 }}>
          <h2 style={h2}>إجراءات التحويل</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {transfer.status === "draft" ? <SubmitTransferButton transferId={transfer.id} /> : null}
            <CompleteTransferButton transferId={transfer.id} idempotencyKey={randomUUID()} />
            <CancelTransferButton transferId={transfer.id} />
          </div>
        </section>
      ) : null}
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
