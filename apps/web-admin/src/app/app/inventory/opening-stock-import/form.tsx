"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { dryRunOpeningStockImportAction, commitOpeningStockImportAction } from "./actions";

const initial: ActionState = {};
function Btn({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>; }

export function OpeningStockImportForm({ warehouses, idempotencyKey }: { warehouses: Array<{ id: string; label: string }>; idempotencyKey: string }) {
  const [dryState, dryAction] = useFormState(dryRunOpeningStockImportAction, initial);
  const [commitState, commitAction] = useFormState(commitOpeningStockImportAction, initial);
  const dryRun = commitState.dryRun ?? dryState.dryRun;
  const csvText = commitState.csvText ?? dryState.csvText ?? "";
  const warehouseId = commitState.warehouseId ?? dryState.warehouseId ?? warehouses[0]?.id ?? "";

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <form action={dryAction} style={card}>
        <h3 style={h3}>1) فحص الملف (Dry Run)</h3>
        <div style={grid2}>
          <label style={label}>المستودع
            <select name="warehouse_id" style={input} defaultValue={warehouseId} required>
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </label>
          <label style={label}>ملف CSV
            <input type="file" name="file" accept=".csv,text/csv" style={input} required />
          </label>
        </div>
        <p style={hint}>الأعمدة المطلوبة: <code>qty</code> + أحد المعرفات (<code>variant_id</code> أو <code>sku</code> أو <code>barcode</code>). اختيارية: <code>unit_cost,batch_id,note</code></p>
        {dryState.error ? <p style={err}>{dryState.error}</p> : null}
        {dryState.success ? <p style={ok}>{dryState.success}</p> : null}
        <Btn label="فحص الملف (Dry Run)" />
      </form>

      {dryRun ? (
        <form action={commitAction} style={card}>
          <h3 style={h3}>2) تنفيذ الاستيراد (Commit)</h3>
          <input type="hidden" name="warehouse_id" value={warehouseId} />
          <input type="hidden" name="csv_text" value={csvText} />
          <input type="hidden" name="idempotency_key" value={idempotencyKey} />
          <p style={{ margin: 0, color: "#444" }}>الملف: <strong>{dryRun.file_name ?? "CSV"}</strong> • الصفوف: {dryRun.total_rows} • الصالحة: {dryRun.valid_rows} • الأخطاء: {dryRun.error_count}</p>
          {commitState.error ? <p style={err}>{commitState.error}</p> : null}
          {commitState.success ? <p style={ok}>{commitState.success}{commitState.details ? ` (${commitState.details})` : ""}</p> : null}
          {dryRun.error_count > 0 ? <p style={err}>أصلح أخطاء CSV قبل تنفيذ الاستيراد.</p> : <Btn label="تنفيذ الاستيراد" />}
        </form>
      ) : null}

      {dryRun?.errors?.length ? (
        <section style={card}>
          <h3 style={h3}>أخطاء CSV</h3>
          <ul style={{ margin: 0, paddingInlineStart: 18 }}>
            {dryRun.errors.slice(0, 50).map((e, i) => <li key={i} style={err}>صف {e.row}{e.field ? ` (${e.field})` : ""}: {e.message}</li>)}
          </ul>
        </section>
      ) : null}

      {dryRun?.preview?.length ? (
        <section style={card}>
          <h3 style={h3}>معاينة الصفوف (أول 30)</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr><th style={th}>#</th><th style={th}>variant_id (resolved)</th><th style={th}>qty</th><th style={th}>unit_cost</th><th style={th}>batch_id</th><th style={th}>note</th></tr></thead>
              <tbody>
                {dryRun.preview.map((r) => (
                  <tr key={`${r.row}-${r.variant_id}`}>
                    <td style={td}>{r.row}</td><td style={tdMono}>{r.variant_id}</td><td style={td}>{r.qty}</td><td style={td}>{r.unit_cost ?? "-"}</td><td style={tdMono}>{r.batch_id ?? "-"}</td><td style={td}>{r.note ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const hint: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const tdMono: React.CSSProperties = { ...td, fontFamily: "monospace", fontSize: 12 };
